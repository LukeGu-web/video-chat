/**
 * Facial emotion from the expression model (HSEmotion mobilenet_7, see
 * assets/models/FACE_EMOTION_MODEL.md). Only the emotions the model reads reliably on device
 * are used: joy, sadness, surprise; anything else is neutral.
 */
import {
  EMOTION_JOY_MIN,
  EMOTION_MAX_YAW,
  EMOTION_SAD_MIN,
  EMOTION_SAD_MIN_EYE_OPEN,
  EMOTION_SURPRISE_MIN,
} from './perceptionConfig';

export type FaceEmotion = 'joy' | 'sadness' | 'surprise' | 'neutral';

/** Model output order */
export const EMOTION_MODEL_CLASSES = [
  'anger',
  'disgust',
  'fear',
  'happiness',
  'neutral',
  'sadness',
  'surprise',
] as const;

const HAPPINESS = 3;
const SADNESS = 5;
const SURPRISE = 6;

/**
 * Turns the 7 model scores into one emotion, or null when the frame should not count (head
 * turned beyond EMOTION_MAX_YAW). Sadness with (nearly) closed eyes, which the model confuses
 * with sadness, counts as neutral, so sleepy / squinting frames vote against sadness instead
 * of leaving only the drooping-lid frames in the vote. anger / disgust / fear never win.
 */
export function classifyFaceEmotion(scores: ArrayLike<number>, avgEyeOpen: number, yaw: number): FaceEmotion | null {
  'worklet';
  if (Math.abs(yaw) > EMOTION_MAX_YAW) return null;

  const candidates: [FaceEmotion, number, number][] = [
    ['joy', scores[HAPPINESS], EMOTION_JOY_MIN],
    ['sadness', scores[SADNESS], EMOTION_SAD_MIN],
    ['surprise', scores[SURPRISE], EMOTION_SURPRISE_MIN],
  ];
  let best: FaceEmotion = 'neutral';
  let bestScore = -1;
  for (let i = 0; i < candidates.length; i++) {
    const [emotion, score, min] = candidates[i];
    if (score >= min && score > bestScore) {
      best = emotion;
      bestScore = score;
    }
  }

  if (best === 'sadness' && avgEyeOpen < EMOTION_SAD_MIN_EYE_OPEN) return 'neutral';
  return best;
}
