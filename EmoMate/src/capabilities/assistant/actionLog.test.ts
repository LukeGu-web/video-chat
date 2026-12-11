import { ACTION_KEEP_MS, canUndo, pruneActions, type ActionRecord } from './actionLog';

const rec = (over: Partial<ActionRecord>): ActionRecord => ({
  id: 'a',
  at: 0,
  kind: 'event.create',
  summary: 's',
  targetId: 't',
  undo: { op: 'deleteEvent', id: 't' },
  status: 'done',
  ...over,
});

describe('actionLog', () => {
  const now = 100 * 24 * 3600_000;
  test('pruneActions drops records older than 30 days', () => {
    const old = rec({ id: 'old', at: now - ACTION_KEEP_MS - 1 });
    const edge = rec({ id: 'edge', at: now - ACTION_KEEP_MS });
    const fresh = rec({ id: 'fresh', at: now - 1000 });
    expect(pruneActions([old, edge, fresh], now).map((r) => r.id)).toEqual(['edge', 'fresh']);
  });

  test('canUndo only for done records', () => {
    expect(canUndo(rec({ status: 'done' }))).toBe(true);
    expect(canUndo(rec({ status: 'undone' }))).toBe(false);
    expect(canUndo(rec({ status: 'undo-failed' }))).toBe(false);
  });
});
