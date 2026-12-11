// The four reminder tools. Privacy is enforced here, at execution time. Reminders have no
// attendees or organizers, so there is no edit policy: any reminder can be completed or deleted.
import type { AssistantTool, ToolRunResult } from '../types';
import type { SerializedReminderFields } from '../actionLog';
import { calendarApi, type ReminderFields } from './calendarApi';
import { deviceTimeZone, formatDueTime, parseToolTime } from './times';
import { fail, nullableString, ok, PRIVATE_COUNT_NOTE, recordAction, resolveWriteCalendar, str } from './toolSupport';

const LIST_LIMIT = 20;
const ACCESS_DENIED = '用户没有给提醒事项权限。请用户到 设置 > Yume > 提醒事项 打开"完全访问"。';
const BAD_TIME = '时间格式不对:要带时区的 ISO 8601,比如 2026-12-16T15:00:00+08:00。';
const PRIVATE_DONE = '已经办好了。有别人在场,只说办好了,不要念标题和时间。';

const dueOf = (due: Date | null) => (due ? formatDueTime(due, deviceTimeZone()) : null);
const notFound = (id: string) => fail(`找不到这个提醒(id ${id}),先用 reminder_list 查一下。`);

/** A due time needs an explicit offset; a date alone is not accepted. */
const parseDue = (v: unknown) => (typeof v === 'string' && v.includes('T') ? parseToolTime(v) : null);

function serialize(s: ReminderFields): SerializedReminderFields {
  return { title: s.title, due: s.due ? s.due.toISOString() : null, notes: s.notes, completed: s.completed };
}

export const REMINDER_LIST_TOOL: AssistantTool = {
  definition: {
    name: 'reminder_list',
    description: '查用户手机提醒事项里的提醒。默认只列没完成的。最多返回 20 个。',
    strict: true,
    input_schema: {
      type: 'object',
      properties: {
        include_completed: { type: 'boolean', description: '是否也列已完成的' },
        due_before: nullableString('只列这个时间之前到期的(没有到期时间的不列),ISO 8601 带时区;不过滤填 null'),
      },
      required: ['include_completed', 'due_before'],
      additionalProperties: false,
    },
  },
  category: 'read',
  private: true,
  async run(input, ctx) {
    if (!(await calendarApi.ensureAccess('reminder'))) return fail(ACCESS_DENIED);
    let dueBefore: Date | null = null;
    if (input.due_before != null) {
      dueBefore = parseDue(input.due_before);
      if (!dueBefore) return fail(BAD_TIME);
    }
    const reminders = await calendarApi.listReminders(input.include_completed === true, dueBefore);
    const work = { line: `查了提醒事项(${reminders.length} 个)`, privateLine: `查了提醒事项(${reminders.length} 个)` };

    // Checked at execution time: others may have walked in since the turn started
    if (!ctx.canSharePrivate()) {
      return ok(JSON.stringify({ count: reminders.length, details: PRIVATE_COUNT_NOTE }), work);
    }
    const list = reminders.slice(0, LIST_LIMIT).map((r) => ({
      id: r.id,
      title: r.title,
      due: dueOf(r.due),
      list: r.listTitle,
      completed: r.completed,
    }));
    // Checked again: someone may have walked in while the list was being built
    if (!ctx.canSharePrivate()) {
      return ok(JSON.stringify({ count: reminders.length, details: PRIVATE_COUNT_NOTE }), work);
    }
    const more = reminders.length - list.length;
    const content: ToolRunResult['content'] = [{ type: 'text', text: JSON.stringify(list) }];
    if (more > 0) content.push({ type: 'text', text: `还有 ${more} 个没列出,缩小范围再查。` });
    return { content, work };
  },
};

export const REMINDER_CREATE_TOOL: AssistantTool = {
  definition: {
    name: 'reminder_create',
    description:
      '在用户手机提醒事项里建一个提醒。默认建在用户选的默认列表里;用户明说放哪个列表时才填 list_name。没说什么时候提醒就把 due 填 null。',
    strict: true,
    input_schema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: '标题' },
        due: nullableString('到期时间,ISO 8601 带时区;没有填 null'),
        notes: nullableString('备注;没有填 null'),
        list_name: nullableString('用户明说要放的提醒列表名,比如"购物";没说填 null'),
      },
      required: ['title', 'due', 'notes', 'list_name'],
      additionalProperties: false,
    },
  },
  category: 'write',
  private: true,
  async run(input, ctx) {
    if (!(await calendarApi.ensureAccess('reminder'))) return fail(ACCESS_DENIED);
    const title = str(input.title);
    if (!title) return fail('缺少标题。');
    let due: Date | null = null;
    if (input.due != null) {
      due = parseDue(input.due);
      if (!due) return fail(BAD_TIME);
    }
    const target = await resolveWriteCalendar('reminder', str(input.list_name), ctx);
    if ('error' in target) return fail(target.error);

    const fields: ReminderFields = { title, due, notes: str(input.notes), completed: false };
    const id = await calendarApi.createReminder(target.id, fields);

    const share = ctx.canSharePrivate();
    const when = dueOf(due);
    recordAction({
      at: ctx.now().getTime(),
      kind: 'reminder.create',
      // The summary shows up in the undo toast, so it stays generic while others are present
      summary: share ? `建了提醒「${title}」${when ?? ''}` : '建了 1 个提醒',
      targetId: id,
      undo: { op: 'deleteReminder', id },
    });
    const work = { line: `建了提醒 ${id}「${title}」${when ?? ''}`, privateLine: `建了 1 个提醒 ${id}` };
    if (!share) return ok(`${PRIVATE_DONE}\n提醒 id: ${id}`, work);
    return ok(`已经建好了:提醒 ${id}「${title}」${when ? `,${when}` : ',没有到期时间'}。用户可以撤销。`, work);
  },
};

export const REMINDER_COMPLETE_TOOL: AssistantTool = {
  definition: {
    name: 'reminder_complete',
    description: '把用户提醒事项里的一个提醒标记为已完成。',
    strict: true,
    input_schema: {
      type: 'object',
      properties: { reminder_id: { type: 'string', description: '提醒 id(reminder_list 给的)' } },
      required: ['reminder_id'],
      additionalProperties: false,
    },
  },
  category: 'write',
  private: true,
  async run(input, ctx) {
    if (!(await calendarApi.ensureAccess('reminder'))) return fail(ACCESS_DENIED);
    const id = str(input.reminder_id);
    if (!id) return fail('缺少 reminder_id。');
    const before = await calendarApi.getReminder(id);
    if (!before) return notFound(id);
    // Already done: no write and no undo record (undo would reopen what the user finished)
    if (before.completed) return ok('这个提醒已经是完成的了');

    await calendarApi.setReminderCompleted(id, true);

    const share = ctx.canSharePrivate();
    recordAction({
      at: ctx.now().getTime(),
      kind: 'reminder.complete',
      summary: share ? `完成了提醒「${before.title}」` : '完成了 1 个提醒',
      targetId: id,
      undo: { op: 'uncompleteReminder', id },
    });
    const work = { line: `完成了提醒 ${id}「${before.title}」`, privateLine: `完成了 1 个提醒 ${id}` };
    if (!share) return ok(PRIVATE_DONE, work);
    return ok(`已经标记完成了:提醒「${before.title}」。用户可以撤销。`, work);
  },
};

export const REMINDER_DELETE_TOOL: AssistantTool = {
  definition: {
    name: 'reminder_delete',
    description: '删掉用户提醒事项里的一个提醒。',
    strict: true,
    input_schema: {
      type: 'object',
      properties: { reminder_id: { type: 'string', description: '提醒 id(reminder_list 给的)' } },
      required: ['reminder_id'],
      additionalProperties: false,
    },
  },
  category: 'write',
  private: true,
  async run(input, ctx) {
    if (!(await calendarApi.ensureAccess('reminder'))) return fail(ACCESS_DENIED);
    const id = str(input.reminder_id);
    if (!id) return fail('缺少 reminder_id。');
    const snapshot = await calendarApi.getReminder(id);
    if (!snapshot) return notFound(id);

    await calendarApi.deleteReminder(id);

    const share = ctx.canSharePrivate();
    recordAction({
      at: ctx.now().getTime(),
      kind: 'reminder.delete',
      summary: share ? `删了提醒「${snapshot.title}」` : '删了 1 个提醒',
      targetId: id,
      undo: { op: 'recreateReminder', listId: snapshot.listId, fields: serialize(snapshot) },
    });
    const work = { line: `删了提醒 ${id}「${snapshot.title}」`, privateLine: `删了 1 个提醒 ${id}` };
    if (!share) return ok(PRIVATE_DONE, work);
    return ok(`已经删好了:提醒「${snapshot.title}」。用户可以撤销。`, work);
  },
};

/** In registry order */
export const REMINDER_TOOLS: AssistantTool[] = [
  REMINDER_LIST_TOOL,
  REMINDER_CREATE_TOOL,
  REMINDER_COMPLETE_TOOL,
  REMINDER_DELETE_TOOL,
];
