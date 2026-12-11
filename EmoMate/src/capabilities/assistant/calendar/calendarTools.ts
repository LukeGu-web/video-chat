// The four calendar tools. Privacy and the edit policy are enforced here, at execution time.
import type { AssistantTool, ToolRunResult } from '../types';
import type { SerializedEventFields } from '../actionLog';
import { calendarApi, type EventFields, type EventSnapshot } from './calendarApi';
import { checkEditable, type EditRefusal, type EventFacts } from './editPolicy';
import { deviceTimeZone, formatEventTime, parseToolTime } from './times';

// The MMKV-backed stores are required lazily: the registry (and so the assistant barrel) imports
// this file, and loading MMKV at import time breaks every Jest suite that touches the barrel.
const settings = () =>
  (require('../settingsStore') as typeof import('../settingsStore')).useAssistantSettings.getState();
const resolveWriteCalendar = (...a: Parameters<typeof import('../settingsStore').resolveWriteCalendar>) =>
  (require('../settingsStore') as typeof import('../settingsStore')).resolveWriteCalendar(...a);
const recordAction = (...a: Parameters<typeof import('../actionLogStore').recordAction>) =>
  (require('../actionLogStore') as typeof import('../actionLogStore')).recordAction(...a);

const SEARCH_LIMIT = 20;
const ACCESS_DENIED = '用户没有给日历权限。请用户到 设置 > Yume > 日历 打开"完全访问"。';
const BAD_TIME =
  '时间格式不对:要带时区的 ISO 8601,比如 2026-12-16T15:00:00+08:00;全天日程可以只写日期 2026-12-16。';
const PRIVATE_COUNT_NOTE = '有别人在场,具体内容不给你,只能说数量';
const privateDone = (verb: '建' | '改' | '删') =>
  `已经${verb}好了。有别人在场,只说办好了,不要念标题、时间和地点。`;

const REFUSALS: Record<EditRefusal, (op: '改' | '删') => string> = {
  'read-only': (op) => `这个日程所在的日历是只读的,不能${op}。请用户自己在日历里${op}。`,
  'other-calendar': (op) => `这个日程不在兰兰管的日历里,不能${op}。请用户自己在日历里${op}。`,
  attendees: (op) => `这个日程有别人参加,不能${op}。请用户自己在日历里${op}。`,
  'from-others': (op) => `这个日程是别人发来的邀请,不能${op}。请用户自己在日历里${op}。`,
  'recurring-delete': () => '这是重复日程,不能删。请用户自己在日历里删。',
  'needs-confirm': () =>
    '这是重复日程,只能改这一次。先问用户"只改这一次可以吗",用户说好再带 confirmed_by_user: true 调用。',
};

const timeOf = (s: Pick<EventSnapshot, 'start' | 'end' | 'allDay'>) =>
  formatEventTime(s.start, s.end, s.allDay, deviceTimeZone());

const ok = (text: string, work?: ToolRunResult['work']): ToolRunResult => ({
  content: [{ type: 'text', text }],
  ...(work ? { work } : {}),
});
const fail = (text: string): ToolRunResult => ({ isError: true, content: [{ type: 'text', text }] });

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);

function serialize(s: EventFields): SerializedEventFields {
  return {
    title: s.title,
    start: s.start.toISOString(),
    end: s.end.toISOString(),
    allDay: s.allDay,
    location: s.location,
    notes: s.notes,
    alarms: s.alarms.map((a) => ({ ...a })),
  };
}

/** "12/16" or "12/16–12/18" in the device time zone; the end of the range is exclusive. */
function dayRange(start: Date, end: Date): string {
  const fmt = (d: Date) => {
    const p = new Intl.DateTimeFormat('en-US', { timeZone: deviceTimeZone(), month: 'numeric', day: 'numeric' }).formatToParts(d);
    const get = (t: string) => p.find((x) => x.type === t)?.value ?? '';
    return `${get('month')}/${get('day')}`;
  };
  const a = fmt(start);
  const b = fmt(new Date(Math.max(start.getTime(), end.getTime() - 1)));
  return a === b ? a : `${a}–${b}`;
}

async function factsFor(id: string, occurrence: Date | null) {
  const found = await calendarApi.getEvent(id, occurrence);
  if (!found) return null;
  const facts: EventFacts = { ...found.facts, calendarChosen: settings().isChosenCalendar(found.snapshot.calendarId) };
  return { snapshot: found.snapshot, facts };
}

const notFound = (id: string) => fail(`找不到这个日程(id ${id}),先用 calendar_search 查一下。`);

const nullableString = (description: string) => ({ type: ['string', 'null'], description });

export const CALENDAR_SEARCH_TOOL: AssistantTool = {
  definition: {
    name: 'calendar_search',
    description:
      '查用户手机日历里某段时间的日程。时间都用带时区的 ISO 8601。最多返回 20 个。重复日程每次出现单独列出,带 occurrence_start。',
    strict: true,
    input_schema: {
      type: 'object',
      properties: {
        start: { type: 'string', description: '开始时间,ISO 8601 带时区' },
        end: { type: 'string', description: '结束时间(不含),ISO 8601 带时区' },
        query: nullableString('按标题、地点或备注里的关键词过滤;不过滤填 null'),
      },
      required: ['start', 'end', 'query'],
      additionalProperties: false,
    },
  },
  category: 'read',
  private: true,
  async run(input, ctx) {
    if (!(await calendarApi.ensureAccess('event'))) return fail(ACCESS_DENIED);
    const start = parseToolTime(input.start);
    const end = parseToolTime(input.end);
    if (!start || !end) return fail(BAD_TIME);
    if (end <= start) return fail('结束时间要晚于开始时间。');
    const q = str(input.query)?.toLowerCase() ?? null;

    const events = (await calendarApi.findEvents(start, end)).filter(
      (e) => !q || [e.title, e.location ?? '', e.notes ?? ''].some((s) => s.toLowerCase().includes(q))
    );
    const days = dayRange(start, end);
    const work = { line: `查了 ${days} 的日程(${events.length} 个)`, privateLine: `查了日程(${events.length} 个)` };

    // Checked at execution time: others may have walked in since the turn started
    if (!ctx.canSharePrivate()) {
      return ok(JSON.stringify({ count: events.length, details: PRIVATE_COUNT_NOTE }), work);
    }

    const factsCache = new Map<string, EventFacts | null>();
    const list = [];
    for (const e of events.slice(0, SEARCH_LIMIT)) {
      if (!factsCache.has(e.id)) factsCache.set(e.id, (await factsFor(e.id, null))?.facts ?? null);
      const facts = factsCache.get(e.id);
      list.push({
        id: e.id,
        title: e.title,
        time: timeOf(e),
        location: e.location,
        calendar: e.calendarTitle,
        recurring: e.isRecurring,
        // A recurring event is changed one occurrence at a time; the model needs its start for that
        ...(e.isRecurring ? { occurrence_start: e.start.toISOString() } : {}),
        // Full update policy; recurring counts as editable because one occurrence can be changed after confirmation
        editable: facts ? checkEditable(facts, 'update', true).ok : false,
      });
    }
    // Checked again: someone may have walked in while the facts were being read
    if (!ctx.canSharePrivate()) {
      return ok(JSON.stringify({ count: events.length, details: PRIVATE_COUNT_NOTE }), work);
    }
    const more = events.length - list.length;
    const content: ToolRunResult['content'] = [{ type: 'text', text: JSON.stringify(list) }];
    if (more > 0) content.push({ type: 'text', text: `还有 ${more} 个没列出,缩小时间范围再查。` });
    return { content, work };
  },
};

export const CALENDAR_CREATE_TOOL: AssistantTool = {
  definition: {
    name: 'calendar_create',
    description:
      '在用户手机日历里建一个日程。默认建在用户选的默认日历里;用户明说放哪个日历时才填 calendar_name。全天日程 start/end 用日期,end 是第二天。',
    strict: true,
    input_schema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: '标题' },
        start: { type: 'string', description: '开始时间,ISO 8601 带时区;全天日程用 YYYY-MM-DD' },
        end: { type: 'string', description: '结束时间,ISO 8601 带时区;全天日程用第二天的 YYYY-MM-DD' },
        all_day: { type: 'boolean', description: '是否全天' },
        location: nullableString('地点;没有填 null'),
        notes: nullableString('备注;没有填 null'),
        calendar_name: nullableString('用户明说要放的日历名,比如"工作";没说填 null'),
      },
      required: ['title', 'start', 'end', 'all_day', 'location', 'notes', 'calendar_name'],
      additionalProperties: false,
    },
  },
  category: 'write',
  private: true,
  async run(input, ctx) {
    if (!(await calendarApi.ensureAccess('event'))) return fail(ACCESS_DENIED);
    const title = str(input.title);
    if (!title) return fail('缺少标题。');
    const start = parseToolTime(input.start);
    const end = parseToolTime(input.end);
    if (!start || !end) return fail(BAD_TIME);
    if (end <= start) return fail('结束时间要晚于开始时间(全天日程 end 用第二天的日期)。');

    const target = await resolveWriteCalendar('event', str(input.calendar_name), ctx);
    if ('error' in target) return fail(target.error);

    const fields: EventFields = {
      title,
      start,
      end,
      allDay: input.all_day === true,
      location: str(input.location),
      notes: str(input.notes),
      alarms: [],
    };
    const id = await calendarApi.createEvent(target.id, fields);
    settings().addWrittenCalendar(target.id);

    const share = ctx.canSharePrivate();
    const time = timeOf(fields);
    recordAction({
      at: ctx.now().getTime(),
      kind: 'event.create',
      // The summary shows up in the undo toast, so it stays generic while others are present
      summary: share ? `建了日程「${title}」${time}` : '建了 1 个日程',
      targetId: id,
      undo: { op: 'deleteEvent', id },
    });
    const work = { line: `建了日程 ${id}「${title}」${time}`, privateLine: `建了 1 个日程 ${id}` };
    if (!share) return ok(`${privateDone('建')}\n日程 id: ${id}`, work);
    const where = fields.location ? `,地点 ${fields.location}` : '';
    return ok(`已经建好了:日程 ${id}「${title}」${time}${where}。用户可以撤销。`, work);
  },
};

export const CALENDAR_UPDATE_TOOL: AssistantTool = {
  definition: {
    name: 'calendar_update',
    description:
      '改用户日历里的一个日程。只填要改的字段,其余填 null。重复日程只能改其中一次:要填 occurrence_start(calendar_search 给的),并且先问过用户、用户同意后 confirmed_by_user 才填 true。有别人参加、别人发来、或不在兰兰管的日历里的日程会被拒绝。',
    strict: true,
    input_schema: {
      type: 'object',
      properties: {
        event_id: { type: 'string', description: '日程 id' },
        occurrence_start: nullableString('重复日程这一次的开始时间(calendar_search 的 occurrence_start);不重复填 null'),
        title: nullableString('新标题;不改填 null'),
        start: nullableString('新开始时间,ISO 8601 带时区;只改开始时会保持原来的时长;不改填 null'),
        end: nullableString('新结束时间,ISO 8601 带时区;不改填 null'),
        location: nullableString('新地点;不改填 null'),
        notes: nullableString('新备注;不改填 null'),
        confirmed_by_user: { type: 'boolean', description: '重复日程:用户已经同意"只改这一次"才填 true' },
      },
      required: ['event_id', 'occurrence_start', 'title', 'start', 'end', 'location', 'notes', 'confirmed_by_user'],
      additionalProperties: false,
    },
  },
  category: 'write',
  private: true,
  async run(input, ctx) {
    if (!(await calendarApi.ensureAccess('event'))) return fail(ACCESS_DENIED);
    const eventId = str(input.event_id);
    if (!eventId) return fail('缺少 event_id。');
    let occurrence: Date | null = null;
    if (input.occurrence_start != null) {
      occurrence = parseToolTime(input.occurrence_start);
      if (!occurrence) return fail(BAD_TIME);
    }
    const newStart = input.start != null ? parseToolTime(input.start) : null;
    const newEnd = input.end != null ? parseToolTime(input.end) : null;
    if ((input.start != null && !newStart) || (input.end != null && !newEnd)) return fail(BAD_TIME);

    const found = await factsFor(eventId, occurrence);
    if (!found) return notFound(eventId);
    const { snapshot: before, facts } = found;
    const check = checkEditable(facts, 'update', input.confirmed_by_user === true);
    if (!check.ok) return fail(REFUSALS[check.reason]('改'));
    if (facts.isRecurring && !occurrence) {
      return fail('这是重复日程,要说清改哪一次:先用 calendar_search 查到这一次,带上它的 occurrence_start 再调用。');
    }

    const changes: Partial<EventFields> = {};
    const title = str(input.title);
    if (title) changes.title = title;
    if (newStart) {
      changes.start = newStart;
      // Moving only the start keeps the duration
      changes.end = newEnd ?? new Date(newStart.getTime() + (before.end.getTime() - before.start.getTime()));
    } else if (newEnd) {
      changes.end = newEnd;
    }
    const location = str(input.location);
    if (location) changes.location = location;
    const notes = str(input.notes);
    if (notes) changes.notes = notes;
    if (Object.keys(changes).length === 0) return fail('没有要改的内容。');
    const after = { ...before, ...changes };
    if (after.end <= after.start) return fail('结束时间要晚于开始时间。');

    const occurrenceForApi = facts.isRecurring ? occurrence : null;
    await calendarApi.updateEvent(eventId, occurrenceForApi, changes);

    const share = ctx.canSharePrivate();
    const time = timeOf(after);
    recordAction({
      at: ctx.now().getTime(),
      kind: 'event.update',
      summary: share ? `改了日程「${after.title}」${time}` : '改了 1 个日程',
      targetId: eventId,
      undo: {
        op: 'restoreEvent',
        id: eventId,
        // iOS finds an occurrence by its CURRENT start, so undo must use where it is after this change
        occurrenceStart: occurrenceForApi ? after.start.toISOString() : null,
        fields: serialize(before),
      },
    });
    const work = { line: `改了日程 ${eventId}「${after.title}」${time}`, privateLine: `改了 1 个日程 ${eventId}` };
    if (!share) return ok(privateDone('改'), work);
    const once = facts.isRecurring ? '(只改了这一次)' : '';
    return ok(`已经改好了${once}:日程 ${eventId}「${after.title}」${time}。用户可以撤销。`, work);
  },
};

export const CALENDAR_DELETE_TOOL: AssistantTool = {
  definition: {
    name: 'calendar_delete',
    description: '删掉用户日历里的一个日程。重复日程、有别人参加、别人发来、或不在兰兰管的日历里的日程会被拒绝。',
    strict: true,
    input_schema: {
      type: 'object',
      properties: { event_id: { type: 'string', description: '日程 id' } },
      required: ['event_id'],
      additionalProperties: false,
    },
  },
  category: 'write',
  private: true,
  async run(input, ctx) {
    if (!(await calendarApi.ensureAccess('event'))) return fail(ACCESS_DENIED);
    const eventId = str(input.event_id);
    if (!eventId) return fail('缺少 event_id。');
    const found = await factsFor(eventId, null);
    if (!found) return notFound(eventId);
    const { snapshot, facts } = found;
    const check = checkEditable(facts, 'delete', false);
    if (!check.ok) return fail(REFUSALS[check.reason]('删'));

    await calendarApi.deleteEvent(eventId);

    const share = ctx.canSharePrivate();
    const time = timeOf(snapshot);
    recordAction({
      at: ctx.now().getTime(),
      kind: 'event.delete',
      summary: share ? `删了日程「${snapshot.title}」${time}` : '删了 1 个日程',
      targetId: eventId,
      undo: { op: 'recreateEvent', calendarId: snapshot.calendarId, fields: serialize(snapshot) },
    });
    const work = { line: `删了日程 ${eventId}「${snapshot.title}」${time}`, privateLine: `删了 1 个日程 ${eventId}` };
    if (!share) return ok(privateDone('删'), work);
    return ok(`已经删好了:日程「${snapshot.title}」${time}。用户可以撤销。`, work);
  },
};

/** In registry order */
export const CALENDAR_TOOLS: AssistantTool[] = [
  CALENDAR_SEARCH_TOOL,
  CALENDAR_CREATE_TOOL,
  CALENDAR_UPDATE_TOOL,
  CALENDAR_DELETE_TOOL,
];

