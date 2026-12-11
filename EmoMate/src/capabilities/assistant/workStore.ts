/**
 * Working memory store: in memory only, never persisted.
 * Deliberately never read by useMemoryExtraction: these lines must not reach long-term memory.
 */
import { create } from 'zustand';
import { addWorkEntry, type WorkEntry } from './workingMemory';

interface WorkState {
  entries: WorkEntry[];
  add: (e: WorkEntry) => void;
  reset: () => void;
}

export const useWorkStore = create<WorkState>()((set) => ({
  entries: [],
  add: (e) => set((s) => ({ entries: addWorkEntry(s.entries, e, e.at) })),
  reset: () => set({ entries: [] }),
}));
