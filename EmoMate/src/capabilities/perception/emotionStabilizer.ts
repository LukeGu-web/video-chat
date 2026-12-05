import type { EmotionType } from '../../types/emotion';
import {
  EMOTION_MIN_CONFIDENCE,
  EMOTION_SAMPLE_MS,
  EMOTION_STABILITY_COUNT,
} from './perceptionConfig';

export interface EmotionStabilizer {
  current: EmotionType;
  candidate: EmotionType;
  count: number;
  lastSampleAt: number;
}

export const initialEmotionStabilizer: EmotionStabilizer = {
  current: 'neutral',
  candidate: 'neutral',
  count: 0,
  lastSampleAt: -Infinity,
};

/**
 * Feed one facial emotion sample. The current emotion only changes after
 * EMOTION_STABILITY_COUNT consecutive equal samples taken at least
 * EMOTION_SAMPLE_MS apart. Neutral ignores the confidence gate.
 */
export function sampleEmotion(
  s: EmotionStabilizer,
  sample: { emotion: EmotionType; confidence: number },
  now: number
): { state: EmotionStabilizer; changed: boolean } {
  if (now - s.lastSampleAt < EMOTION_SAMPLE_MS) {
    return { state: s, changed: false };
  }
  if (sample.emotion !== 'neutral' && sample.confidence < EMOTION_MIN_CONFIDENCE) {
    return { state: s, changed: false };
  }

  const count = sample.emotion === s.candidate ? s.count + 1 : 1;
  const stable = count >= EMOTION_STABILITY_COUNT && sample.emotion !== s.current;
  return {
    state: {
      current: stable ? sample.emotion : s.current,
      candidate: sample.emotion,
      count,
      lastSampleAt: now,
    },
    changed: stable,
  };
}
