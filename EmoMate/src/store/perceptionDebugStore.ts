/**
 * Perception debug store: the latest tracked faces and object boxes, written by
 * usePerception in debug mode only (throttled), read by the debug overlay.
 */
import { create } from 'zustand';
import type { CameraPosition, NormBox, ObjectDetection } from '../capabilities/perception/types';
import type { EmotionType } from '../types/emotion';

export interface DebugTrack {
  trackingId: number;
  box: NormBox;
  isMe: boolean;
  faceLabel: string | null;
  /** Person name, '一个陌生人', or null while not recognized */
  name: string | null;
  emotion: EmotionType;
  recognizing: boolean;
}

export interface PerceptionDebugSnapshot {
  position: CameraPosition;
  tracks: DebugTrack[];
  /** Detections of the last detector run (raw, before debouncing) */
  objects: ObjectDetection[];
  at: number;
}

interface PerceptionDebugStore {
  snapshot: PerceptionDebugSnapshot | null;
  set: (snapshot: PerceptionDebugSnapshot | null) => void;
}

export const usePerceptionDebugStore = create<PerceptionDebugStore>()((set) => ({
  snapshot: null,
  set: (snapshot) => set({ snapshot }),
}));
