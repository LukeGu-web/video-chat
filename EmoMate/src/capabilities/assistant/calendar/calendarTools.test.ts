// Fixed device time zone so formatted times and day labels do not depend on the machine
jest.mock('./times', () => ({ ...jest.requireActual('./times'), deviceTimeZone: () => 'Asia/Shanghai' }));
jest.mock('react-native-mmkv', () => ({
  createMMKV: () => {
    // One in-memory map per instance (the stores are reset in beforeEach)
    const data = new Map<string, string>();
    return {
      getString: (k: string) => data.get(k),
      set: (k: string, v: string) => void data.set(k, v),
      remove: (k: string) => void data.delete(k),
      clearAll: () => data.clear(),
    };
  },
}));

import * as Calendar from 'expo-calendar';
import { runToolCall, toolDefinitions } from '../registry';
import { useActionLogStore } from '../actionLogStore';
import { useAssistantSettings } from '../settingsStore';
import { useWorkStore } from '../workStore';
import type { ToolContext, ToolRunResult } from '../types';

const { mockCalendar } = Calendar as unknown as {
  mockCalendar: typeof import('../../../../__mocks__/expo-calendar').mockCalendar;
};

const D0 = '2026-12-16T00:00:00+08:00';
const D1 = '2026-12-17T00:00:00+08:00';
const T = (hhmm: string) => `2026-12-16T${hhmm}:00+08:00`;

function testCtx(over: Partial<ToolContext> = {}): ToolContext {
  return {
    now: () => new Date('2026-12-15T10:00:00+08:00'),
    canSharePrivate: () => true,
    userText: '',
    look: { offered: false, capture: jest.fn() },
    onLookedMoment: jest.fn(),
    pickCalendar: jest.fn().mockResolvedValue('cal-personal'),
    showDraft: jest.fn(),
    ...over,
  };
}

const run = (name: string, input: Record<string, unknown>, ctx: ToolContext = testCtx()) =>
  runToolCall({ id: 'call-1', name, input }, ctx);
const text = (r: ToolRunResult) =>
  r.content.map((c) => (c.type === 'text' ? c.text : '')).join('\n');

const createInput = (over: Record<string, unknown> = {}) => ({
  title: '和老王吃饭',
  start: T('18:00'),
  end: T('19:30'),
  all_day: false,
  location: '海底捞',
  notes: null,
  calendar_name: null,
  ...over,
});
const updateInput = (over: Record<string, unknown>) => ({
  event_id: 'x',
  occurrence_start: null,
  title: null,
  start: null,
  end: null,
  location: null,
  notes: null,
  confirmed_by_user: false,
  ...over,
});

beforeEach(() => {
  mockCalendar.reset();
  mockCalendar.addCalendar({ id: 'cal-personal', title: '个人' });
  mockCalendar.addCalendar({ id: 'cal-work', title: '工作' });
  useAssistantSettings.getState().reset();
  useActionLogStore.getState().reset();
  useWorkStore.getState().reset();
});

test('the four calendar tools follow look in the fixed order, strict, every property required', () => {
  const defs = toolDefinitions().slice(0, 5);
  expect(defs.map((d) => d.name)).toEqual([
    'look_at_camera',
    'calendar_search',
    'calendar_create',
    'calendar_update',
    'calendar_delete',
  ]);
  for (const d of defs.slice(1)) {
    const s = d.input_schema as { properties: object; required: string[]; additionalProperties: boolean };
    expect(d.strict).toBe(true);
    expect(s.additionalProperties).toBe(false);
    expect([...s.required].sort()).toEqual(Object.keys(s.properties).sort());
  }
});

test('calendar_create writes to the default calendar and logs an undoable action', async () => {
  useAssistantSettings.getState().setEventCalendar('cal-personal');
  const ctx = testCtx();
  const r = await run('calendar_create', createInput(), ctx);
  expect(r.isError).toBeUndefined();
  expect(ctx.pickCalendar).not.toHaveBeenCalled();
  expect(mockCalendar.eventCount()).toBe(1);
  const action = useActionLogStore.getState().lastAction!;
  expect(action.kind).toBe('event.create');
  const ev = mockCalendar.getEvent(action.targetId)!;
  expect(ev).toMatchObject({ calendarId: 'cal-personal', title: '和老王吃饭', location: '海底捞' });
  expect(ev.startDate.toISOString()).toBe('2026-12-16T10:00:00.000Z');
  expect(action.undo).toEqual({ op: 'deleteEvent', id: action.targetId });
  expect(text(r)).toContain('和老王吃饭');
  expect(text(r)).toContain(action.targetId);
  const work = useWorkStore.getState().entries[0];
  expect(work.line).toContain(action.targetId);
  expect(work.line).toContain('和老王吃饭');
  expect(work.privateLine).toBe(`建了 1 个日程 ${action.targetId}`);
  expect(useAssistantSettings.getState().isChosenCalendar('cal-personal')).toBe(true);
});

test('first write without a default asks pickCalendar and stores the choice', async () => {
  const ctx = testCtx();
  const r = await run('calendar_create', createInput(), ctx);
  expect(r.isError).toBeUndefined();
  expect(ctx.pickCalendar).toHaveBeenCalledWith('event');
  expect(useAssistantSettings.getState().eventCalendarId).toBe('cal-personal');
  const dismissed = testCtx({ pickCalendar: jest.fn().mockResolvedValue(null) });
  useAssistantSettings.getState().reset();
  const r2 = await run('calendar_create', createInput(), dismissed);
  expect(r2.isError).toBe(true);
  expect(mockCalendar.eventCount()).toBe(1);
});

test('calendar_name "工作" picks the writable calendar titled 工作', async () => {
  useAssistantSettings.getState().setEventCalendar('cal-personal');
  const r = await run('calendar_create', createInput({ calendar_name: '工作' }));
  expect(r.isError).toBeUndefined();
  const id = useActionLogStore.getState().lastAction!.targetId;
  expect(mockCalendar.getEvent(id)!.calendarId).toBe('cal-work');
  expect(useAssistantSettings.getState().writtenCalendarIds).toContain('cal-work');
  // An unknown name is an error and writes nothing
  const bad = await run('calendar_create', createInput({ calendar_name: '旅行' }));
  expect(bad.isError).toBe(true);
  expect(mockCalendar.eventCount()).toBe(1);
});

test('calendar_create with a time without offset is an error and writes nothing', async () => {
  useAssistantSettings.getState().setEventCalendar('cal-personal');
  const r = await run('calendar_create', createInput({ start: '2026-12-16T18:00:00' }));
  expect(r.isError).toBe(true);
  expect(text(r)).toContain('时区');
  const backwards = await run('calendar_create', createInput({ start: T('19:00'), end: T('18:00') }));
  expect(backwards.isError).toBe(true);
  const truncated = await run('calendar_create', {});
  expect(truncated.isError).toBe(true);
  expect(mockCalendar.eventCount()).toBe(0);
  expect(useActionLogStore.getState().records).toHaveLength(0);
});

describe('calendar_search', () => {
  beforeEach(() => {
    mockCalendar.addEvent({ calendarId: 'cal-personal', title: '和老王吃饭', startDate: new Date(T('18:00')), endDate: new Date(T('19:00')) });
    mockCalendar.addEvent({ calendarId: 'cal-work', title: '周会', startDate: new Date(T('10:00')), endDate: new Date(T('11:00')), attendees: [{ name: 'a' }] });
    mockCalendar.addEvent({ calendarId: 'cal-personal', title: '明天的事', startDate: new Date('2026-12-17T10:00:00+08:00') });
    useAssistantSettings.getState().setEventCalendar('cal-personal');
  });

  test('returns events in range with editable from the full update policy', async () => {
    const r = await run('calendar_search', { start: D0, end: D1, query: null });
    expect(r.isError).toBeUndefined();
    const list = JSON.parse(r.content[0].type === 'text' ? r.content[0].text : '');
    expect(list.map((e: { title: string }) => e.title)).toEqual(['周会', '和老王吃饭']);
    expect(list[1]).toMatchObject({ calendar: '个人', recurring: false, editable: true });
    expect(list[1].time).toContain('12月16日');
    expect(list[0].editable).toBe(false);
    // A refused event says why, so she can tell the user
    expect(list[0].not_editable_reason).toContain('不在兰兰管的日历里');
    expect(list[1].not_editable_reason).toBeUndefined();
    // Ids stay in working memory: a later "改到9点" needs no second search
    const ids = list.map((e: { id: string }) => e.id);
    expect(useWorkStore.getState().entries[0].line).toBe(`查了 12/16 的日程(2 个):1. ${ids[0]}; 2. ${ids[1]}`);
    expect(useWorkStore.getState().entries[0].privateLine).toBe(`查了日程(2 个):1. ${ids[0]}; 2. ${ids[1]}`);
  });

  test('query filters by title', async () => {
    const r = await run('calendar_search', { start: D0, end: D1, query: '老王' });
    expect(JSON.parse(text(r)).map((e: { title: string }) => e.title)).toEqual(['和老王吃饭']);
  });

  test('a query with no match lists the whole range, since names are often misheard', async () => {
    const r = await run('calendar_search', { start: D0, end: D1, query: '老张' });
    expect(r.isError).toBeUndefined();
    expect(text(r)).toContain('没有含"老张"的日程');
    // A fuzzy pick may change an event, but never delete one without asking
    expect(text(r)).toContain('要删的话先问用户');
    const list = JSON.parse(r.content[1].type === 'text' ? r.content[1].text : '');
    expect(list.map((e: { title: string }) => e.title)).toEqual(['周会', '和老王吃饭']);
  });

  test('an event in a writable calendar she never wrote to is not editable', async () => {
    useAssistantSettings.getState().reset();
    mockCalendar.addEvent({ calendarId: 'cal-work', title: '自己的', startDate: new Date(T('12:00')) });
    const r = await run('calendar_search', { start: D0, end: D1, query: '自己' });
    expect(JSON.parse(text(r))[0].editable).toBe(false);
  });

  test('calendar_search returns counts when canSharePrivate turns false', async () => {
    let share = true;
    const ctx = testCtx({ canSharePrivate: () => share });
    share = false;
    const r = await run('calendar_search', { start: D0, end: D1, query: null }, ctx);
    expect(JSON.parse(text(r))).toEqual({ count: 2, details: expect.any(String) });
    expect(text(r)).not.toContain('和老王吃饭');
    expect(useWorkStore.getState().entries[0].privateLine).not.toContain('老王');
  });

  test('someone walking in while the events are read still gets counts only', async () => {
    let calls = 0;
    // First check passes; the re-check before building the details fails
    const ctx = testCtx({ canSharePrivate: () => ++calls < 2 });
    const r = await run('calendar_search', { start: D0, end: D1, query: null }, ctx);
    expect(JSON.parse(text(r))).toEqual({ count: 2, details: expect.any(String) });
    expect(text(r)).not.toContain('和老王吃饭');
  });

  test('bad range is an error', async () => {
    expect((await run('calendar_search', { start: D1, end: D0, query: null })).isError).toBe(true);
    expect((await run('calendar_search', { start: 'tomorrow', end: D1, query: null })).isError).toBe(true);
  });
});

test('calendar_create with others present writes but returns no title or time', async () => {
  useAssistantSettings.getState().setEventCalendar('cal-personal');
  const r = await run('calendar_create', createInput(), testCtx({ canSharePrivate: () => false }));
  expect(r.isError).toBeUndefined();
  expect(mockCalendar.eventCount()).toBe(1);
  const t = text(r);
  expect(t).toContain('已经建好了。只说办好了,不要念标题、时间和地点。');
  expect(t).not.toContain('和老王吃饭');
  expect(t).not.toContain('海底捞');
  expect(t).not.toMatch(/18:00|12月16日/);
  expect(useActionLogStore.getState().lastAction!.summary).not.toContain('和老王吃饭');
});

describe('calendar_update', () => {
  beforeEach(() => useAssistantSettings.getState().setEventCalendar('cal-personal'));

  test('moves a plain event and records the before snapshot for undo', async () => {
    const id = mockCalendar.addEvent({
      calendarId: 'cal-personal',
      title: '和老王吃饭',
      startDate: new Date(T('18:00')),
      endDate: new Date(T('19:00')),
      location: '海底捞',
      alarms: [{ relativeOffset: -15 }],
    });
    const r = await run('calendar_update', updateInput({ event_id: id, start: T('16:00') }));
    expect(r.isError).toBeUndefined();
    const ev = mockCalendar.getEvent(id)!;
    expect(new Date(ev.startDate).toISOString()).toBe('2026-12-16T08:00:00.000Z');
    // Duration is kept when only the start moves
    expect(new Date(ev.endDate).toISOString()).toBe('2026-12-16T09:00:00.000Z');
    const action = useActionLogStore.getState().lastAction!;
    expect(action.kind).toBe('event.update');
    expect(action.undo).toEqual({
      op: 'restoreEvent',
      id,
      occurrenceStart: null,
      fields: {
        title: '和老王吃饭',
        start: '2026-12-16T10:00:00.000Z',
        end: '2026-12-16T11:00:00.000Z',
        allDay: false,
        location: '海底捞',
        notes: null,
        alarms: [{ relativeOffset: -15 }],
      },
    });
  });

  test('calendar_update refuses an event with attendees and changes nothing', async () => {
    const id = mockCalendar.addEvent({ calendarId: 'cal-personal', title: '评审', attendees: [{ name: 'b' }] });
    const r = await run('calendar_update', updateInput({ event_id: id, title: '改名' }));
    expect(r.isError).toBe(true);
    expect(text(r)).toBe('这个日程有别人参加,不能改。请用户自己在日历里改。');
    expect(mockCalendar.getEvent(id)!.title).toBe('评审');
    expect(useActionLogStore.getState().records).toHaveLength(0);
  });

  test('update of an event in a non-chosen writable calendar is refused and changes nothing', async () => {
    const id = mockCalendar.addEvent({ calendarId: 'cal-work', title: '工作的事' });
    const r = await run('calendar_update', updateInput({ event_id: id, title: '改名' }));
    expect(r.isError).toBe(true);
    expect(text(r)).toBe('这个日程不在兰兰管的日历里,不能改。请用户自己在日历里改;也可以在「助手记录」里选默认日历。');
    expect(mockCalendar.getEvent(id)!.title).toBe('工作的事');
  });

  test('creating into a named calendar makes later updates there allowed', async () => {
    await run('calendar_create', createInput({ calendar_name: '工作' }));
    const other = mockCalendar.addEvent({ calendarId: 'cal-work', title: '旧的' });
    const r = await run('calendar_update', updateInput({ event_id: other, title: '新的' }));
    expect(r.isError).toBeUndefined();
    expect(mockCalendar.getEvent(other)!.title).toBe('新的');
  });

  test('calendar_update of a recurring event needs confirmed_by_user and changes one occurrence', async () => {
    const id = mockCalendar.addEvent({
      calendarId: 'cal-personal',
      title: '周会',
      startDate: new Date('2026-12-09T10:00:00+08:00'),
      endDate: new Date('2026-12-09T11:00:00+08:00'),
      recurrenceRule: { frequency: 'weekly' },
    });
    const occ = T('10:00');
    const unconfirmed = await run('calendar_update', updateInput({ event_id: id, occurrence_start: occ, start: T('15:00') }));
    expect(unconfirmed.isError).toBe(true);
    expect(text(unconfirmed)).toBe(
      '这是重复日程,只能改其中一次。用户说的就是这一次,就带 confirmed_by_user: true 再调用;说不清是哪一次,先问用户。'
    );
    expect(mockCalendar.occurrenceUpdates()).toHaveLength(0);

    const noOcc = await run('calendar_update', updateInput({ event_id: id, start: T('15:00'), confirmed_by_user: true }));
    expect(noOcc.isError).toBe(true);
    expect(mockCalendar.occurrenceUpdates()).toHaveLength(0);

    const ok = await run(
      'calendar_update',
      updateInput({ event_id: id, occurrence_start: occ, start: T('15:00'), confirmed_by_user: true })
    );
    expect(ok.isError).toBeUndefined();
    const updates = mockCalendar.occurrenceUpdates();
    expect(updates).toHaveLength(1);
    expect(updates[0].instanceStartDate.toISOString()).toBe('2026-12-16T02:00:00.000Z');
    expect(mockCalendar.getEvent(id)!.startDate.toISOString()).toBe('2026-12-09T02:00:00.000Z');
    const undo = useActionLogStore.getState().lastAction!.undo;
    // The occurrence's start after the move: iOS looks occurrences up by their current start
    expect(undo).toMatchObject({ op: 'restoreEvent', id, occurrenceStart: '2026-12-16T07:00:00.000Z' });
  });

  test('moving one occurrence and undoing it puts it back', async () => {
    const id = mockCalendar.addEvent({
      calendarId: 'cal-personal',
      title: '周会',
      startDate: new Date('2026-12-09T10:00:00+08:00'),
      endDate: new Date('2026-12-09T11:00:00+08:00'),
      recurrenceRule: { frequency: 'weekly' },
    });
    const moved = await run(
      'calendar_update',
      updateInput({ event_id: id, occurrence_start: T('10:00'), start: T('15:00'), title: '周会(改)', confirmed_by_user: true })
    );
    expect(moved.isError).toBeUndefined();
    const day = async () =>
      (await Calendar.listEvents(['cal-personal'], new Date(D0), new Date(D1))).map((e) => [
        new Date(e.startDate).toISOString(),
        e.title,
      ]);
    expect(await day()).toEqual([['2026-12-16T07:00:00.000Z', '周会(改)']]);

    const action = useActionLogStore.getState().lastAction!;
    expect(await useActionLogStore.getState().undo(action.id)).toBe('undone');
    expect(await day()).toEqual([['2026-12-16T02:00:00.000Z', '周会']]);
  });

  test('an occurrence_start that matches another event is not found and changes nothing', async () => {
    const series = mockCalendar.addEvent({
      calendarId: 'cal-personal',
      title: '周会',
      startDate: new Date('2026-12-09T10:00:00+08:00'),
      endDate: new Date('2026-12-09T11:00:00+08:00'),
      recurrenceRule: { frequency: 'weekly' },
    });
    const other = mockCalendar.addEvent({
      calendarId: 'cal-personal',
      title: '别的事',
      startDate: new Date(T('12:00')),
      endDate: new Date(T('13:00')),
      attendees: [{ name: 'c' }],
    });
    const r = await run(
      'calendar_update',
      updateInput({ event_id: series, occurrence_start: T('12:00'), title: '改名', confirmed_by_user: true })
    );
    expect(r.isError).toBe(true);
    expect(mockCalendar.getEvent(other)!.title).toBe('别的事');
    expect(mockCalendar.getEvent(series)!.title).toBe('周会');
    expect(mockCalendar.occurrenceUpdates()).toHaveLength(0);
    expect(useActionLogStore.getState().records).toHaveLength(0);
  });

  test('a missing event is an error', async () => {
    const r = await run('calendar_update', updateInput({ event_id: 'nope', title: 'x' }));
    expect(r.isError).toBe(true);
  });
});

describe('calendar_delete', () => {
  beforeEach(() => useAssistantSettings.getState().setEventCalendar('cal-personal'));

  test('deletes a plain event and records a recreate undo', async () => {
    const id = mockCalendar.addEvent({
      calendarId: 'cal-personal',
      title: '和老王吃饭',
      startDate: new Date(T('18:00')),
      endDate: new Date(T('19:00')),
    });
    const r = await run('calendar_delete', { event_id: id });
    expect(r.isError).toBeUndefined();
    expect(mockCalendar.eventCount()).toBe(0);
    const action = useActionLogStore.getState().lastAction!;
    expect(action.kind).toBe('event.delete');
    expect(action.undo).toEqual({
      op: 'recreateEvent',
      calendarId: 'cal-personal',
      fields: {
        title: '和老王吃饭',
        start: '2026-12-16T10:00:00.000Z',
        end: '2026-12-16T11:00:00.000Z',
        allDay: false,
        location: null,
        notes: null,
        alarms: [],
      },
    });
  });

  test('calendar_delete refuses a recurring event', async () => {
    const id = mockCalendar.addEvent({ calendarId: 'cal-personal', title: '周会', recurrenceRule: { frequency: 'weekly' } });
    const r = await run('calendar_delete', { event_id: id });
    expect(r.isError).toBe(true);
    expect(mockCalendar.eventCount()).toBe(1);
    expect(mockCalendar.occurrenceDeletes()).toHaveLength(0);
  });
});

test('permission denied → is_error with the settings hint', async () => {
  mockCalendar.setPermissions({ event: false });
  for (const [name, input] of [
    ['calendar_search', { start: D0, end: D1, query: null }],
    ['calendar_create', createInput()],
    ['calendar_update', updateInput({ title: 'x' })],
    ['calendar_delete', { event_id: 'x' }],
  ] as const) {
    const r = await run(name, input as Record<string, unknown>);
    expect(r.isError).toBe(true);
    expect(text(r)).toBe('用户没有给日历权限。请用户到 设置 > Yume > 日历 打开"完全访问"。');
  }
});
