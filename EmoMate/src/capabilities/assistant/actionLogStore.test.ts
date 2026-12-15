const mockData = new Map<string, string>();
jest.mock('react-native-mmkv', () => ({
  createMMKV: () => ({
    getString: (k: string) => mockData.get(k),
    set: (k: string, v: string) => void mockData.set(k, v),
    clearAll: () => mockData.clear(),
  }),
}));
const mockExecuteUndo = jest.fn();
jest.mock('./calendar/undoExecutor', () => ({
  executeUndo: (...a: unknown[]) => mockExecuteUndo(...a),
}));

import { ACTION_KEEP_MS } from './actionLog';

function loadStore() {
  let m: typeof import('./actionLogStore');
  jest.isolateModules(() => {
    m = require('./actionLogStore');
  });
  return m!;
}

// The action log store and the working memory store from the same module registry
function loadWithWork() {
  let m: typeof import('./actionLogStore');
  let w: typeof import('./workStore');
  jest.isolateModules(() => {
    m = require('./actionLogStore');
    w = require('./workStore');
  });
  return { ...m!, useWorkStore: w!.useWorkStore };
}

const input = (over = {}) => ({
  at: Date.now(),
  kind: 'event.create' as const,
  summary: 'x',
  targetId: 'ev1',
  undo: { op: 'deleteEvent' as const, id: 'ev1' },
  ...over,
});

describe('actionLogStore', () => {
  beforeAll(() => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });
  beforeEach(() => {
    mockData.clear();
    mockExecuteUndo.mockReset();
  });

  test('recordAction returns the id of the created record', () => {
    const { useActionLogStore, recordAction } = loadStore();
    const id = recordAction(input());
    expect(useActionLogStore.getState().records[0].id).toBe(id);
  });

  test('recordAction stores a done record and sets lastAction; clearLast clears', () => {
    const { useActionLogStore, recordAction } = loadStore();
    recordAction(input());
    const s = useActionLogStore.getState();
    expect(s.records).toHaveLength(1);
    expect(s.records[0].status).toBe('done');
    expect(s.lastAction?.id).toBe(s.records[0].id);
    s.clearLast();
    expect(useActionLogStore.getState().lastAction).toBeNull();
  });

  test('undo runs the step and marks the record undone', async () => {
    const { useActionLogStore, recordAction } = loadStore();
    recordAction(input());
    const id = useActionLogStore.getState().records[0].id;
    mockExecuteUndo.mockResolvedValueOnce(undefined);
    expect(await useActionLogStore.getState().undo(id)).toBe('undone');
    expect(mockExecuteUndo).toHaveBeenCalledWith({ op: 'deleteEvent', id: 'ev1' });
    expect(useActionLogStore.getState().records[0].status).toBe('undone');
  });

  test('undo of a deleted target marks undo-failed', async () => {
    const { useActionLogStore, recordAction } = loadStore();
    recordAction(input());
    const id = useActionLogStore.getState().records[0].id;
    mockExecuteUndo.mockRejectedValueOnce(new Error('not found'));
    expect(await useActionLogStore.getState().undo(id)).toBe('undo-failed');
    expect(useActionLogStore.getState().records[0].status).toBe('undo-failed');
  });

  test('an undone record cannot be undone twice', async () => {
    const { useActionLogStore, recordAction } = loadStore();
    recordAction(input());
    const id = useActionLogStore.getState().records[0].id;
    mockExecuteUndo.mockResolvedValue(undefined);
    await useActionLogStore.getState().undo(id);
    await useActionLogStore.getState().undo(id);
    expect(mockExecuteUndo).toHaveBeenCalledTimes(1);
  });

  test('two concurrent undo calls run the step once', async () => {
    const { useActionLogStore, recordAction } = loadStore();
    recordAction(input());
    const id = useActionLogStore.getState().records[0].id;
    mockExecuteUndo.mockResolvedValue(undefined);
    const [a, b] = await Promise.all([
      useActionLogStore.getState().undo(id),
      useActionLogStore.getState().undo(id),
    ]);
    expect([a, b]).toEqual(['undone', 'undone']);
    expect(mockExecuteUndo).toHaveBeenCalledTimes(1);
    expect(useActionLogStore.getState().records[0].status).toBe('undone');
  });

  test('recreate undo updates targetId to the new id', async () => {
    const { useActionLogStore, recordAction } = loadStore();
    const fields = { title: 't', start: 'a', end: 'b', allDay: false, location: null, notes: null, alarms: [] };
    recordAction(
      input({ kind: 'event.delete', undo: { op: 'recreateEvent', calendarId: 'c', fields } })
    );
    const id = useActionLogStore.getState().records[0].id;
    mockExecuteUndo.mockResolvedValueOnce('newId');
    await useActionLogStore.getState().undo(id);
    expect(useActionLogStore.getState().records[0].targetId).toBe('newId');
  });

  test('records persist to MMKV and reload; prune runs on load', () => {
    const first = loadStore();
    first.recordAction(input({ summary: 'keep' }));
    first.recordAction(input({ summary: 'old', at: Date.now() - ACTION_KEEP_MS - 5000 }));
    const second = loadStore();
    const recs = second.useActionLogStore.getState().records;
    expect(recs.map((r) => r.summary)).toEqual(['keep']);
  });

  test('reset clears records, lastAction and storage', () => {
    const { useActionLogStore, recordAction } = loadStore();
    recordAction(input());
    useActionLogStore.getState().reset();
    expect(useActionLogStore.getState().records).toEqual([]);
    expect(useActionLogStore.getState().lastAction).toBeNull();
    expect(mockData.size).toBe(0);
  });

  test('a successful undo adds a working memory line', async () => {
    const { useActionLogStore, recordAction, useWorkStore } = loadWithWork();
    recordAction(input({ summary: '建了日程「开会」' }));
    const id = useActionLogStore.getState().records[0].id;
    mockExecuteUndo.mockResolvedValueOnce(undefined);
    await useActionLogStore.getState().undo(id);
    const entries = useWorkStore.getState().entries;
    expect(entries).toHaveLength(1);
    expect(entries[0].line).toBe('撤销了:建了日程「开会」');
    expect(entries[0].privateLine).toBe('撤销了 1 个日程');
  });

  test('undo of a deleted reminder names the recreated id', async () => {
    const { useActionLogStore, recordAction, useWorkStore } = loadWithWork();
    const fields = { title: 't', due: null, notes: null, completed: false };
    recordAction(
      input({ kind: 'reminder.delete', summary: '删了提醒「交电费」', undo: { op: 'recreateReminder', listId: 'l', fields } })
    );
    const id = useActionLogStore.getState().records[0].id;
    mockExecuteUndo.mockResolvedValueOnce('rem-new');
    await useActionLogStore.getState().undo(id);
    const [entry] = useWorkStore.getState().entries;
    expect(entry.line).toBe('撤销了:删了提醒「交电费」(提醒重新建好了,新 id rem-new)');
    expect(entry.privateLine).toBe('撤销了 1 个提醒(新 id rem-new)');
  });

  test('a failed undo adds no working memory line', async () => {
    const { useActionLogStore, recordAction, useWorkStore } = loadWithWork();
    recordAction(input());
    const id = useActionLogStore.getState().records[0].id;
    mockExecuteUndo.mockRejectedValueOnce(new Error('gone'));
    await useActionLogStore.getState().undo(id);
    expect(useWorkStore.getState().entries).toEqual([]);
  });
});
