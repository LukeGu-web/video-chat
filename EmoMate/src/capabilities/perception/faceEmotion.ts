/**
 * Facial emotion from the expression model (HSEmotion mobilenet_7, see
 * assets/models/FACE_EMOTION_MODEL.md). Only the emotions the model reads reliably on device
 * are used: joy, sadness, surprise; anything else is neutral.
 */
import {
  EMOTION_JOY_MIN,
  EMOTION_MAX_YAW,
  EMOTION_SAD_MIN,
  EMOTION_SAD_MIN_EYES_CLOSED,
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
 * turned beyond EMOTION_MAX_YAW). With (nearly) closed eyes sadness needs
 * EMOTION_SAD_MIN_EYES_CLOSED: a frowning sad face reads as closed eyes and scores high, while
 * squinting / sleepy faces score lower; those count as neutral, so they vote against sadness.
 * anger / disgust / fear never win.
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

  if (best === 'sadness' && avgEyeOpen < EMOTION_SAD_MIN_EYE_OPEN && bestScore < EMOTION_SAD_MIN_EYES_CLOSED) {
    return 'neutral';
  }
  return best;
}
