/**
 * Debug panel store: what the test panel shows about the last conversation turn.
 * Written in debug mode only (callers check isDebugMode), kept in memory, never persisted.
 */
import { create } from 'zustand';

export interface LastTurnInfo {
  /** Turn start (Date.now()) */
  at: number;
  /** A photo was sent to Claude with this turn */
  withPhoto: boolean;
  /** The look_at_camera tool was used */
  lookCalled: boolean;
  /** VisionTiming text of this turn, without the tag */
  timing: string | null;
  /** cache_read_input_tokens of the latest request */
  cacheRead: number | null;
  /** cache_creation_input_tokens of the latest request */
  cacheCreation: number | null;
}

interface DebugPanelState {
  lastTurn: LastTurnInfo | null;
  /** Starts a new turn, dropping everything about the previous one */
  beginTurn: (withPhoto: boolean) => void;
  markLook: () => void;
  setTiming: (text: string) => void;
  /** Overwrites the cache numbers (a look turn makes two requests; the last one wins) */
  recordCache: (read: number, creation: number) => void;
  reset: () => void;
}

const freshTurn = (withPhoto: boolean): LastTurnInfo => ({
  at: Date.now(),
  withPhoto,
  lookCalled: false,
  timing: null,
  cacheRead: null,
  cacheCreation: null,
});

export const useDebugPanelStore = create<DebugPanelState>()((set) => ({
  lastTurn: null,
  beginTurn: (withPhoto) => set({ lastTurn: freshTurn(withPhoto) }),
  markLook: () =>
    set((s) => (s.lastTurn ? { lastTurn: { ...s.lastTurn, lookCalled: true } } : s)),
  setTiming: (text) =>
    set((s) => (s.lastTurn ? { lastTurn: { ...s.lastTurn, timing: text } } : s)),
  recordCache: (read, creation) =>
    set((s) => ({
      // Requests outside a turn (e.g. proactive talk) start one of their own
      lastTurn: { ...(s.lastTurn ?? freshTurn(false)), cacheRead: read, cacheCreation: creation },
    })),
  reset: () => set({ lastTurn: null }),
}));
