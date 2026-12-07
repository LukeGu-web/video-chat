/**
 * Observation store: what the character has seen, per chat session.
 * Entries (with photo file paths) persist for the timeline screen; the prompt
 * only ever uses entries of the current session.
 */

import { create } from 'zustand';
import { createMMKV } from 'react-native-mmkv';
import {
  addEventDecision,
  nextLabel,
  selectExpired,
  touchSession,
  type ObservationEntry,
  type SessionState,
} from '../capabilities/vision/moments/observationLog';
import type { PerceptionEventType } from '../capabilities/perception/types';
import { deletePhoto as deletePhotoFile } from '../capabilities/vision/moments/photoStorage';
import type { MomentTrigger } from '../capabilities/vision/moments/types';
import { useMemoryStore } from './memoryStore';
import { toCurrentDocumentUri } from '../utils/fileSystemHelpers';

const deletePhoto = (uri: string) => {
  if (uri) deletePhotoFile(uri);
};

const storage = createMMKV({ id: 'observation-storage' });
const ENTRIES_KEY = 'entries';

function loadEntries(): ObservationEntry[] {
  try {
    const raw = storage.getString(ENTRIES_KEY);
    const entries = raw ? (JSON.parse(raw) as ObservationEntry[]) : [];
    return entries.map((e) => ({ ...e, photoUri: toCurrentDocumentUri(e.photoUri) }));
  } catch {
    return [];
  }
}

function saveEntries(entries: ObservationEntry[]): void {
  storage.set(ENTRIES_KEY, JSON.stringify(entries));
}

// The counter keeps ids distinct when a session ends in the same millisecond it began
let sessionCounter = 0;
let eventCounter = 0;
const newSession = (now: number): SessionState => ({
  sessionId: `s${now}-${++sessionCounter}`,
  lastActivityAt: now,
});

export interface ObservationStore {
  entries: ObservationEntry[];
  session: SessionState;
  touch: (now: number) => void;
  /** Ends the current session (app went to the background) */
  endSession: () => void;
  addEntry: (input: {
    id: string;
    trigger: MomentTrigger;
    photoUri: string;
    createdAt: number;
  }) => ObservationEntry;
  addEvent: (input: {
    type: PerceptionEventType;
    subjectKey: string;
    text: string;
    at: number;
  }) => ObservationEntry | null;
  setObservation: (id: string, text: string | null, by: 'reply' | 'background') => void;
  recordReply: (
    id: string,
    reply: { userText: string; replyText: string; observation: string | null }
  ) => void;
  markMentioned: (labels: string[]) => void;
  deleteEntry: (id: string) => void;
  deleteAll: () => void;
  /** Account reset: drops the persisted log (photo files are removed separately) */
  resetAll: () => void;
  pruneExpired: (now: number) => void;
}

export const useObservationStore = create<ObservationStore>()((set, get) => {
  const update = (entries: ObservationEntry[]) => {
    saveEntries(entries);
    set({ entries });
  };
  const patch = (id: string, change: Partial<ObservationEntry>) =>
    update(get().entries.map((e) => (e.id === id ? { ...e, ...change } : e)));

  return {
    entries: loadEntries(),
    session: newSession(Date.now()),

    resetAll: () => {
      storage.clearAll();
      set({ entries: [], session: newSession(Date.now()) });
    },

    touch: (now) => set({ session: touchSession(get().session, now) }),

    endSession: () => set({ session: newSession(Date.now()) }),

    addEntry: ({ id, trigger, photoUri, createdAt }) => {
      const session = touchSession(get().session, createdAt);
      const entry: ObservationEntry = {
        id,
        sessionId: session.sessionId,
        label: nextLabel(get().entries, session.sessionId),
        trigger,
        photoUri,
        createdAt,
        observation: null,
        observedBy: null,
        mentioned: false,
      };
      set({ session });
      update([...get().entries, entry]);
      return entry;
    },

    addEvent: (input) => {
      const session = touchSession(get().session, input.at);
      const decision = addEventDecision(
        get().entries,
        session.sessionId,
        input,
        useMemoryStore.getState().analyzedObservationsAt
      );
      if (!decision.add) return null;
      if (decision.evictId) update(get().entries.filter((e) => e.id !== decision.evictId));
      const entry: ObservationEntry = {
        id: `ev${input.at}-${++eventCounter}`,
        sessionId: session.sessionId,
        label: nextLabel(get().entries, session.sessionId),
        photoUri: '',
        createdAt: input.at,
        observation: null,
        observedBy: null,
        mentioned: false,
        kind: 'event',
        eventType: input.type,
        subjectKey: input.subjectKey,
        text: input.text,
      };
      set({ session });
      update([...get().entries, entry]);
      return entry;
    },

    setObservation: (id, text, by) => patch(id, { observation: text, observedBy: by }),

    recordReply: (id, { userText, replyText, observation }) =>
      patch(id, { userText, replyText, observation, observedBy: 'reply', mentioned: true }),

    markMentioned: (labels) => {
      if (labels.length === 0) return;
      const { sessionId } = get().session;
      update(
        get().entries.map((e) =>
          e.sessionId === sessionId && labels.includes(e.label) ? { ...e, mentioned: true } : e
        )
      );
    },

    deleteEntry: (id) => {
      const target = get().entries.find((e) => e.id === id);
      if (target) deletePhoto(target.photoUri);
      update(get().entries.filter((e) => e.id !== id));
    },

    deleteAll: () => {
      get().entries.forEach((e) => deletePhoto(e.photoUri));
      update([]);
    },

    pruneExpired: (now) => {
      const expired = selectExpired(get().entries, now, useMemoryStore.getState().analyzedObservationsAt);
      if (expired.length === 0) return;
      expired.forEach((e) => deletePhoto(e.photoUri));
      const ids = new Set(expired.map((e) => e.id));
      update(get().entries.filter((e) => !ids.has(e.id)));
    },
  };
});

// Drop photos older than the retention period whenever the app starts
useObservationStore.getState().pruneExpired(Date.now());

// Passive events expire 30 minutes after extraction read them: check once a minute
const pruneTimer = setInterval(() => useObservationStore.getState().pruneExpired(Date.now()), 60_000);
// Do not keep a Node process (tests) alive for this timer
(pruneTimer as { unref?: () => void }).unref?.();
