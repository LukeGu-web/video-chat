import { addWorkEntry, formatWorkSection, selectWorkEntries, WORK_MAX, WORK_MS, type WorkEntry } from './workingMemory';

const T = new Date(2026, 11, 11, 15, 2).getTime();
const mk = (at: number, n = 0): WorkEntry => ({ at, line: `做了第 ${n} 件事`, privateLine: `私 ${n}` });

test('keeps the newest 10 within 30 minutes', () => {
  let entries: WorkEntry[] = [];
  for (let i = 0; i < 12; i++) entries = addWorkEntry(entries, mk(T + i * 1000, i), T + i * 1000);
  expect(entries).toHaveLength(WORK_MAX);
  expect(entries[0].line).toBe('做了第 2 件事');
  expect(entries[entries.length - 1].line).toBe('做了第 11 件事');
});

test('drops entries older than 30 minutes', () => {
  const old = mk(T - WORK_MS - 1, 1);
  const fresh = mk(T - 1000, 2);
  expect(selectWorkEntries([old, fresh], T)).toEqual([fresh]);
  expect(addWorkEntry([old], fresh, T)).toEqual([fresh]);
});

test('formatWorkSection is undefined when empty', () => {
  expect(formatWorkSection([], true)).toBeUndefined();
});

test('formatWorkSection shows time and line', () => {
  const e = { at: T, line: '建了日程 E1「和老王吃饭」12/16 15:00', privateLine: '建了 1 个日程 E1' };
  const s = formatWorkSection([e], true)!;
  expect(s).toContain('## 刚才帮用户做过的事');
  expect(s).toContain('- 15:02 建了日程 E1「和老王吃饭」');
});

test('formatWorkSection uses privateLine when others are present', () => {
  const e = { at: T, line: '建了日程 E1「和老王吃饭」12/16 15:00', privateLine: '建了 1 个日程 E1' };
  expect(formatWorkSection([e], false)).toContain('建了 1 个日程 E1');
  expect(formatWorkSection([e], false)).not.toContain('老王');
});

test('a repeated line replaces the older entry', () => {
  const a = { at: T, line: '查了邮件「bank」(3 封)', privateLine: '查了邮件(3 封)' };
  const b = { at: T + 1000, line: '建了日程 E1', privateLine: '建了 1 个日程 E1' };
  const again = { ...a, at: T + 2000 };
  const entries = addWorkEntry(addWorkEntry(addWorkEntry([], a, T), b, T + 1000), again, T + 2000);
  expect(entries.map((e) => e.at)).toEqual([T + 1000, T + 2000]);
});

test('formatWorkSection says it is the record of what tools really did', () => {
  const e = { at: T, line: '删了日程 E1「和若男吃饭」', privateLine: '删了 1 个日程 E1' };
  const s = formatWorkSection([e], true)!;
  expect(s).toContain('工具真正做成的');
  expect(s).toContain('工具调用只留了一行结果');
  // The chat history now carries the calls: the old "看不到工具调用" would contradict it
  expect(s).not.toContain('看不到工具调用');
});
