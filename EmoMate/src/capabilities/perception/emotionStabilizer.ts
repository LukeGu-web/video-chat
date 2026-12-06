import type { FaceEmotion } from './faceEmotion';
import {
  EMOTION_AGREE_RATIO,
  EMOTION_MAX_WINDOW_MS,
  EMOTION_MIN_SAMPLES,
  EMOTION_WINDOW_MS,
} from './perceptionConfig';

export interface EmotionStabilizer {
  current: FaceEmotion;
  /** Trusted samples of the last EMOTION_MAX_WINDOW_MS, oldest first */
  samples: { at: number; emotion: FaceEmotion }[];
}

export const initialEmotionStabilizer: EmotionStabilizer = {
  current: 'neutral',
  samples: [],
};

/**
 * Feed one trusted facial emotion sample (callers skip untrusted frames). The current emotion
 * changes when, among the samples of the last EMOTION_WINDOW_MS (or of the last
 * EMOTION_MAX_WINDOW_MS when the short window has fewer than EMOTION_MIN_SAMPLES), there are at
 * least EMOTION_MIN_SAMPLES and one emotion has a share of at least EMOTION_AGREE_RATIO.
 * Returning to neutral follows the same rule.
 */
export function sampleEmotion(
  s: EmotionStabilizer,
  emotion: FaceEmotion,
  now: number
): { state: EmotionStabilizer; changed: boolean } {
  const samples = [...s.samples.filter((x) => now - x.at <= EMOTION_MAX_WINDOW_MS), { at: now, emotion }];
  let window = samples.filter((x) => now - x.at <= EMOTION_WINDOW_MS);
  if (window.length < EMOTION_MIN_SAMPLES) window = samples;

  let current = s.current;
  if (window.length >= EMOTION_MIN_SAMPLES) {
    const counts = new Map<FaceEmotion, number>();
    for (const x of window) counts.set(x.emotion, (counts.get(x.emotion) ?? 0) + 1);
    for (const [e, n] of counts) {
      if (n / window.length >= EMOTION_AGREE_RATIO) current = e;
    }
  }
  return { state: { current, samples }, changed: current !== s.current };
}
