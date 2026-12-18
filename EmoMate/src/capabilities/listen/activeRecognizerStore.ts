/**
 * The recognizer the home screen is actually using (set by useRecognizer), so the settings page
 * shows the real one: right after the model loads or is deleted, the open session keeps the old one.
 */
import { create } from 'zustand';
import type { RecognizerKind } from './recognizerSelection';

interface ActiveRecognizerState {
  /** null while no screen listens */
  kind: RecognizerKind | null;
  setKind(kind: RecognizerKind | null): void;
}

export const useActiveRecognizerStore = create<ActiveRecognizerState>()((set) => ({
  kind: null,
  setKind: (kind) => set({ kind }),
}));
