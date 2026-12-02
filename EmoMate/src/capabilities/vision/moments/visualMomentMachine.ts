/**
 * Visual moment state machine.
 *
 * Pure reducer: decides when a photo is worth taking (camera flipped to the back,
 * something covering the face on the front camera) and when an unused photo should be
 * observed in the background. The caller (useVisualMoments) executes the effects.
 */

import {
  BACKGROUND_OBSERVE_DELAY_MS,
  FACE_PRESENT_BEFORE_OCCLUSION_MS,
  MAX_KEPT_MOMENTS,
  MOMENT_COOLDOWN_MS,
  SETTLE_MS,
} from './momentsConfig';
import type { CameraPosition, CapturedMoment, MomentTrigger } from './types';

export type MomentTimer = 'settle' | `observe:${string}`;

export interface VisualMomentState {
  position: CameraPosition;
  /** When the current uninterrupted face presence began (front camera only) */
  facePresentSince: number | null;
  /** A moment waiting for the picture to settle */
  pending: { trigger: 'flip' | 'occlusion'; since: number } | null;
  lastMomentAt: Partial<Record<MomentTrigger, number>>;
  /** Newest last */
  moments: CapturedMoment[];
}

export type VisualMomentEvent =
  | { type: 'CAMERA_FLIPPED'; position: CameraPosition; now: number }
  | { type: 'FACE_PRESENCE'; present: boolean; now: number }
  | {
      type: 'PHOTO_CAPTURED';
      momentId: string;
      trigger: MomentTrigger;
      photoUri: string;
      now: number;
    }
  | { type: 'PHOTO_FAILED'; momentId: string }
  | { type: 'MOMENT_USED'; momentId: string }
  | { type: 'TIMER_FIRED'; timer: MomentTimer; now: number };

export type VisualMomentEffect =
  | { type: 'capture'; momentId: string; trigger: MomentTrigger }
  | { type: 'scheduleTimer'; timer: MomentTimer; delayMs: number }
  | { type: 'clearTimer'; timer: MomentTimer }
  | { type: 'observeInBackground'; momentId: string };

export interface VisualMomentResult {
  state: VisualMomentState;
  effects: VisualMomentEffect[];
}

export const initialVisualMomentState: VisualMomentState = {
  position: 'front',
  facePresentSince: null,
  pending: null,
  lastMomentAt: {},
  moments: [],
};

const settleTimer: VisualMomentEffect = { type: 'scheduleTimer', timer: 'settle', delayMs: SETTLE_MS };
const clearSettle: VisualMomentEffect = { type: 'clearTimer', timer: 'settle' };

function markUsed(moments: CapturedMoment[], id: string): CapturedMoment[] {
  return moments.map((m) => (m.id === id ? { ...m, used: true } : m));
}

export function visualMomentReducer(
  state: VisualMomentState,
  event: VisualMomentEvent
): VisualMomentResult {
  switch (event.type) {
    case 'CAMERA_FLIPPED': {
      const base = { ...state, position: event.position, facePresentSince: null };
      if (event.position === 'back') {
        return {
          state: { ...base, pending: { trigger: 'flip', since: event.now } },
          effects: [settleTimer],
        };
      }
      return { state: { ...base, pending: null }, effects: [clearSettle] };
    }

    case 'FACE_PRESENCE': {
      // The back camera shows what the user points it at; faces there mean nothing
      if (state.position === 'back') return { state, effects: [] };
      if (event.present) {
        const since = state.facePresentSince ?? event.now;
        if (state.pending?.trigger === 'occlusion') {
          return {
            state: { ...state, facePresentSince: since, pending: null },
            effects: [clearSettle],
          };
        }
        return { state: { ...state, facePresentSince: since }, effects: [] };
      }
      const wasVisibleLongEnough =
        state.facePresentSince !== null &&
        event.now - state.facePresentSince >= FACE_PRESENT_BEFORE_OCCLUSION_MS;
      if (!wasVisibleLongEnough) {
        return { state: { ...state, facePresentSince: null }, effects: [] };
      }
      return {
        state: {
          ...state,
          facePresentSince: null,
          pending: { trigger: 'occlusion', since: event.now },
        },
        effects: [settleTimer],
      };
    }

    case 'PHOTO_CAPTURED': {
      const moment: CapturedMoment = {
        id: event.momentId,
        trigger: event.trigger,
        capturedAt: event.now,
        photoUri: event.photoUri,
        used: false,
      };
      return {
        state: { ...state, moments: [...state.moments, moment].slice(-MAX_KEPT_MOMENTS) },
        effects: [
          {
            type: 'scheduleTimer',
            timer: `observe:${event.momentId}`,
            delayMs: BACKGROUND_OBSERVE_DELAY_MS,
          },
        ],
      };
    }

    case 'PHOTO_FAILED':
      return { state, effects: [] };

    case 'MOMENT_USED':
      return {
        state: { ...state, moments: markUsed(state.moments, event.momentId) },
        effects: [{ type: 'clearTimer', timer: `observe:${event.momentId}` }],
      };

    case 'TIMER_FIRED': {
      if (event.timer === 'settle') {
        const pending = state.pending;
        if (!pending) return { state, effects: [] };
        const last = state.lastMomentAt[pending.trigger];
        if (last !== undefined && event.now - last < MOMENT_COOLDOWN_MS) {
          return { state: { ...state, pending: null }, effects: [] };
        }
        return {
          state: {
            ...state,
            pending: null,
            lastMomentAt: { ...state.lastMomentAt, [pending.trigger]: event.now },
          },
          effects: [{ type: 'capture', momentId: `m${event.now}`, trigger: pending.trigger }],
        };
      }
      const momentId = event.timer.slice('observe:'.length);
      const moment = state.moments.find((m) => m.id === momentId);
      if (!moment || moment.used) return { state, effects: [] };
      return {
        state: { ...state, moments: markUsed(state.moments, momentId) },
        effects: [{ type: 'observeInBackground', momentId }],
      };
    }
  }
}
