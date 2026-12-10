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
});
