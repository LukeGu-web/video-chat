// Persistent action log (MMKV, 30 days) with undo.
import { create } from 'zustand';
import { createMMKV } from 'react-native-mmkv';
import { pruneActions, canUndo, type ActionRecord } from './actionLog';
import { executeUndo } from './undo';
import { useWorkStore } from './workStore';
import type { WorkEntry } from './workingMemory';

const storage = createMMKV({ id: 'assistant-actions' });
const KEY = 'records';

function load(): ActionRecord[] {
  try {
    const raw = storage.getString(KEY);
    return pruneActions(raw ? (JSON.parse(raw) as ActionRecord[]) : [], Date.now());
  } catch {
    return [];
  }
}

const save = (records: ActionRecord[]) => storage.set(KEY, JSON.stringify(records));

/** Working memory line after an undo, so her next reply does not repeat the stale "done" line */
function undoWorkEntry(record: ActionRecord, newId: string | undefined, at: number): WorkEntry {
  // A draft summary can hold the subject of a received mail: keep it out of the model's working memory
  if (record.kind.startsWith('draft.')) {
    return { at, line: '撤销了 1 份草稿', privateLine: '撤销了 1 份草稿' };
  }
  const what = record.kind.startsWith('event.') ? '日程' : record.kind.startsWith('draft.') ? '草稿' : '提醒';
  const recreated = newId ? `(${what}重新建好了,新 id ${newId})` : '';
  return {
    at,
    line: `撤销了:${record.summary}${recreated}`,
    privateLine: `撤销了 1 个${what}${newId ? `(新 id ${newId})` : ''}`,
  };
}

let counter = 0;
// In-flight undo promises by record id: a second call joins the first instead of running the step again
const inFlight = new Map<string, Promise<'undone' | 'undo-failed'>>();

interface ActionLogState {
  records: ActionRecord[];
  lastAction: ActionRecord | null;
  recordAction: (r: Omit<ActionRecord, 'id' | 'status'>) => string;
  clearLast: () => void;
  undo: (id: string) => Promise<'undone' | 'undo-failed'>;
  prune: (now: number) => void;
  reset: () => void;
}

export const useActionLogStore = create<ActionLogState>()((set, get) => {
  const commit = (records: ActionRecord[]) => {
    save(records);
    set({ records });
  };
  const patch = (id: string, p: Partial<ActionRecord>) =>
    commit(get().records.map((r) => (r.id === id ? { ...r, ...p } : r)));

  return {
    records: load(),
    lastAction: null,
    recordAction: (r) => {
      const record: ActionRecord = { ...r, id: `act-${r.at}-${++counter}`, status: 'done' };
      const records = [...get().records, record];
      save(records);
      set({ records, lastAction: record });
      return record.id;
    },
    clearLast: () => set({ lastAction: null }),
    undo: (id) => {
      const running = inFlight.get(id);
      if (running) return running;
      const record = get().records.find((r) => r.id === id);
      if (!record || !canUndo(record)) {
        return Promise.resolve(record?.status === 'undone' ? 'undone' : 'undo-failed');
      }
      const run = (async (): Promise<'undone' | 'undo-failed'> => {
        try {
          const newId = await executeUndo(record.undo);
          patch(id, { status: 'undone', ...(newId ? { targetId: newId } : {}) });
          useWorkStore.getState().add(undoWorkEntry(record, newId, Date.now()));
          return 'undone';
        } catch (error) {
          console.warn('[actionLog] Undo failed', error);
          patch(id, { status: 'undo-failed' });
          return 'undo-failed';
        } finally {
          inFlight.delete(id);
        }
      })();
      inFlight.set(id, run);
      return run;
    },
    prune: (now) => commit(pruneActions(get().records, now)),
    reset: () => {
      storage.clearAll();
      set({ records: [], lastAction: null });
    },
  };
});

export const recordAction = (...args: Parameters<ActionLogState['recordAction']>) =>
  useActionLogStore.getState().recordAction(...args);
