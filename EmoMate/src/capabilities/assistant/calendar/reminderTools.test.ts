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
import { executeUndo } from './undoExecutor';
import type { ToolContext, ToolRunResult } from '../types';

const { mockCalendar } = Calendar as unknown as {
  mockCalendar: typeof import('../../../../__mocks__/expo-calendar').mockCalendar;
};

const T = (hhmm: string) => `2026-12-16T${hhmm}:00+08:00`;

function testCtx(over: Partial<ToolContext> = {}): ToolContext {
  return {
    now: () => new Date('2026-12-15T10:00:00+08:00'),
    canSharePrivate: () => true,
    userText: '',
    look: { offered: false, capture: jest.fn() },
    onLookedMoment: jest.fn(),
    pickCalendar: jest.fn().mockResolvedValue('list-a'),
    showDraft: jest.fn(),
    ...over,
  };
}

const run = (name: string, input: Record<string, unknown>, ctx: ToolContext = testCtx()) =>
  runToolCall({ id: 'call-1', name, input }, ctx);
const text = (r: ToolRunResult) =>
  r.content.map((c) => (c.type === 'text' ? c.text : '')).join('\n');

const createInput = (over: Record<string, unknown> = {}) => ({
  title: '交电费',
  due: T('18:00'),
  notes: null,
  list_name: null,
  ...over,
});

beforeEach(() => {
  mockCalendar.reset();
  mockCalendar.addCalendar({ id: 'list-a', title: '提醒', entityType: 'reminder' as never });
  mockCalendar.addCalendar({ id: 'list-b', title: '购物', entityType: 'reminder' as never });
  useAssistantSettings.getState().reset();
  useActionLogStore.getState().reset();
  useWorkStore.getState().reset();
});

test('the four reminder tools come after the calendar tools, strict, every property required', () => {
  const defs = toolDefinitions();
  expect(defs.map((d) => d.name).slice(5)).toEqual([
    'reminder_list',
    'reminder_create',
    'reminder_complete',
    'reminder_delete',
  ]);
  for (const d of defs.slice(5)) {
    const s = d.input_schema as { properties: object; required: string[]; additionalProperties: boolean };
    expect(d.strict).toBe(true);
    expect(s.additionalProperties).toBe(false);
    expect([...s.required].sort()).toEqual(Object.keys(s.properties).sort());
  }
});

test('reminder_create with a due time writes to the default list and logs deleteReminder undo', async () => {
  useAssistantSettings.getState().setReminderList('list-a');
  const r = await run('reminder_create', createInput({ notes: '带上户号' }));
  expect(r.isError).toBeUndefined();
  const action = useActionLogStore.getState().lastAction!;
  expect(action.kind).toBe('reminder.create');
  expect(mockCalendar.getReminder(action.targetId)).toMatchObject({
    calendarId: 'list-a',
    title: '交电费',
    notes: '带上户号',
    completed: false,
  });
  expect(mockCalendar.getReminder(action.targetId)!.dueDate!.toISOString()).toBe('2026-12-16T10:00:00.000Z');
  expect(action.undo).toEqual({ op: 'deleteReminder', id: action.targetId });
  expect(text(r)).toContain('交电费');
  expect(text(r)).toContain(action.targetId);
  const work = useWorkStore.getState().entries[0];
  expect(work.line).toContain('交电费');
  expect(work.privateLine).toBe(`建了 1 个提醒 ${action.targetId}`);
});

test('reminder_create without due, list_name picks a list, bad due writes nothing', async () => {
  useAssistantSettings.getState().setReminderList('list-a');
  const r = await run('reminder_create', createInput({ due: null, list_name: '购物' }));
  expect(r.isError).toBeUndefined();
  const id = useActionLogStore.getState().lastAction!.targetId;
  expect(mockCalendar.getReminder(id)).toMatchObject({ calendarId: 'list-b', title: '交电费' });
  expect(mockCalendar.getReminder(id)!.dueDate).toBeUndefined();
  const bad = await run('reminder_create', createInput({ due: '2026-12-16T18:00:00' }));
  expect(bad.isError).toBe(true);
  expect(text(bad)).toContain('时区');
  const unknown = await run('reminder_create', createInput({ list_name: '旅行' }));
  expect(unknown.isError).toBe(true);
  expect((await run('reminder_create', createInput({ title: ' ' }))).isError).toBe(true);
  expect(mockCalendar.reminderCount()).toBe(1);
});

test('reminder_create hides title and due while others are present but still writes', async () => {
  useAssistantSettings.getState().setReminderList('list-a');
  const r = await run('reminder_create', createInput(), testCtx({ canSharePrivate: () => false }));
  expect(r.isError).toBeUndefined();
  expect(mockCalendar.reminderCount()).toBe(1);
  expect(text(r)).not.toContain('交电费');
  expect(text(r)).not.toContain('18:00');
  expect(useActionLogStore.getState().lastAction!.summary).toBe('建了 1 个提醒');
});

test('reminder_list returns details when shareable and counts only when not, rechecked on return', async () => {
  mockCalendar.addReminder({ calendarId: 'list-a', title: '交电费', dueDate: new Date(T('18:00')) });
  mockCalendar.addReminder({ calendarId: 'list-b', title: '买牛奶', completed: true });
  const open = await run('reminder_list', { include_completed: false, due_before: null });
  const items = JSON.parse(text(open));
  expect(items).toHaveLength(1);
  expect(items[0]).toMatchObject({ title: '交电费', list: '提醒', completed: false });
  expect(items[0].id).toEqual(expect.any(String));
  expect(items[0].due).toContain('18:00');
  const all = await run('reminder_list', { include_completed: true, due_before: null });
  expect(JSON.parse(text(all))).toHaveLength(2);
  const before = await run('reminder_list', { include_completed: true, due_before: T('12:00') });
  expect(JSON.parse(text(before))).toHaveLength(0);

  const priv = await run('reminder_list', { include_completed: true, due_before: null }, testCtx({ canSharePrivate: () => false }));
  expect(JSON.parse(text(priv)).count).toBe(2);
  expect(text(priv)).not.toContain('交电费');
  // Someone walks in between the first check and the return
  const answers = [true, false];
  const late = await run('reminder_list', { include_completed: true, due_before: null }, testCtx({ canSharePrivate: () => answers.shift() ?? false }));
  expect(text(late)).not.toContain('交电费');
  expect(JSON.parse(text(late)).count).toBe(2);
  expect((await run('reminder_list', { include_completed: false, due_before: 'tomorrow' })).isError).toBe(true);
});

test('reminder_complete marks it done and undo restores completed: false', async () => {
  const id = mockCalendar.addReminder({ calendarId: 'list-a', title: '交电费' });
  const r = await run('reminder_complete', { reminder_id: id });
  expect(r.isError).toBeUndefined();
  expect(mockCalendar.getReminder(id)!.completed).toBe(true);
  const action = useActionLogStore.getState().lastAction!;
  expect(action).toMatchObject({ kind: 'reminder.complete', targetId: id });
  expect(action.undo).toEqual({ op: 'uncompleteReminder', id });
  expect(text(r)).toContain('交电费');
  await executeUndo(action.undo);
  expect(mockCalendar.getReminder(id)!.completed).toBe(false);
  const missing = await run('reminder_complete', { reminder_id: 'nope' });
  expect(missing.isError).toBe(true);
  const priv = mockCalendar.addReminder({ calendarId: 'list-a', title: '秘密事项' });
  const pr = await run('reminder_complete', { reminder_id: priv }, testCtx({ canSharePrivate: () => false }));
  expect(text(pr)).not.toContain('秘密事项');
  expect(useActionLogStore.getState().lastAction!.summary).toBe('完成了 1 个提醒');
});

test('reminder_complete on an already completed reminder writes nothing and logs nothing', async () => {
  const id = mockCalendar.addReminder({ calendarId: 'list-a', title: '交电费', completed: true });
  const r = await run('reminder_complete', { reminder_id: id });
  expect(r.isError).toBeUndefined();
  expect(text(r)).toBe('这个提醒已经是完成的了');
  expect(mockCalendar.getReminder(id)!.completed).toBe(true);
  expect(useActionLogStore.getState().records).toHaveLength(0);
  expect(useActionLogStore.getState().lastAction).toBeNull();
});

test('reminder_delete removes it and undo recreates it in the same list with the same fields', async () => {
  const id = mockCalendar.addReminder({ calendarId: 'list-b', title: '交电费', dueDate: new Date(T('18:00')), notes: '户号' });
  const r = await run('reminder_delete', { reminder_id: id });
  expect(r.isError).toBeUndefined();
  expect(mockCalendar.reminderCount()).toBe(0);
  const action = useActionLogStore.getState().lastAction!;
  expect(action.kind).toBe('reminder.delete');
  const newId = await executeUndo(action.undo);
  expect(mockCalendar.reminderCount()).toBe(1);
  const back = mockCalendar.getReminder(newId as string)!;
  expect(back).toMatchObject({ calendarId: 'list-b', title: '交电费', notes: '户号', completed: false });
  expect(back.dueDate!.toISOString()).toBe('2026-12-16T10:00:00.000Z');
  expect((await run('reminder_delete', { reminder_id: 'nope' })).isError).toBe(true);
});

test('permission denied gives the reminders hint and touches nothing', async () => {
  mockCalendar.setPermissions({ reminder: false });
  const msg = '用户没有给提醒事项权限。请用户到 设置 > Yume > 提醒事项 打开"完全访问"。';
  const calls: Array<[string, Record<string, unknown>]> = [
    ['reminder_list', { include_completed: false, due_before: null }],
    ['reminder_create', createInput()],
    ['reminder_complete', { reminder_id: 'x' }],
    ['reminder_delete', { reminder_id: 'x' }],
  ];
  for (const [name, input] of calls) {
    const r = await run(name, input);
    expect(r.isError).toBe(true);
    expect(text(r)).toBe(msg);
  }
  expect(mockCalendar.reminderCount()).toBe(0);
});
