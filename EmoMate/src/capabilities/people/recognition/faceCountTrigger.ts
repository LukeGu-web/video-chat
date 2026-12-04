/**
 * When to take a recognition photo on the front camera: the live face count rose
 * above the baseline (at least two faces), stayed there for a second, and the last
 * recognition was at least a minute ago.
 */
import { FACE_COUNT_STABLE_MS, RECOGNIZE_MIN_INTERVAL_MS } from './recognitionConfig';

export interface TriggerState {
  /** Face count at the last recognition; drops with the count */
  baseline: number;
  pendingCount: number;
  pendingSince: number | null;
  lastFiredAt: number | null;
}

export const initialTriggerState: TriggerState = { baseline: 1, pendingCount: 0, pendingSince: null, lastFiredAt: null };

export function onFaceCount(state: TriggerState, count: number, now: number): { state: TriggerState; fire: boolean } {
  if (count <= state.baseline || count < 2) {
    return { state: { ...state, baseline: Math.max(1, Math.min(state.baseline, count)), pendingCount: 0, pendingSince: null }, fire: false };
  }
  if (state.pendingSince === null || state.pendingCount !== count) {
    return { state: { ...state, pendingCount: count, pendingSince: now }, fire: false };
  }
  const stable = now - state.pendingSince >= FACE_COUNT_STABLE_MS;
  const rested = state.lastFiredAt === null || now - state.lastFiredAt >= RECOGNIZE_MIN_INTERVAL_MS;
  if (!stable || !rested) return { state, fire: false };
  return { state: { baseline: count, pendingCount: 0, pendingSince: null, lastFiredAt: now }, fire: true };
}
