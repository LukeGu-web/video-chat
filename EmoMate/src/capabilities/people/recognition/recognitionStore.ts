/**
 * In-memory state of the faces seen in the current chat session (never persisted:
 * strangers' faces are dropped when the app or the session ends).
 */
import { create } from 'zustand';
import { useObservationStore } from '../../../store/observationStore';
import { newSession, type SessionState } from './sessionFaces';

interface RecognitionStore {
  state: SessionState;
  set: (state: SessionState) => void;
}

export const useRecognitionStore = create<RecognitionStore>()((set) => ({
  state: newSession(''),
  set: (state) => set({ state }),
}));

/** The session state, reset when the chat session (observation log session) changed */
export function currentSessionState(): SessionState {
  const sessionId = useObservationStore.getState().session.sessionId;
  const { state, set } = useRecognitionStore.getState();
  if (state.sessionId === sessionId) return state;
  const fresh = newSession(sessionId);
  set(fresh);
  return fresh;
}

export function updateSessionState(update: (state: SessionState) => SessionState): SessionState {
  const next = update(currentSessionState());
  useRecognitionStore.getState().set(next);
  return next;
}
