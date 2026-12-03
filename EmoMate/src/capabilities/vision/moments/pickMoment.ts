import { UTTERANCE_LOOKBACK_MS } from './momentsConfig';
import { detectObjectPhrase } from './objectPhrases';
import { detectIntroducePhrase } from '../../people/introducePhrases';
import type { CameraPosition, CapturedMoment, MomentTrigger } from './types';

/**
 * Picks the photo that belongs to an utterance: the newest unused moment
 * captured between shortly before the user started talking and the end of the utterance.
 */
export function pickMomentForUtterance(
  moments: CapturedMoment[],
  startedAt: number,
  endedAt: number
): CapturedMoment | null {
  let best: CapturedMoment | null = null;
  for (const moment of moments) {
    if (moment.used) continue;
    if (moment.capturedAt < startedAt - UTTERANCE_LOOKBACK_MS) continue;
    if (moment.capturedAt > endedAt) continue;
    if (!best || moment.capturedAt > best.capturedAt) best = moment;
  }
  return best;
}

/**
 * Decides whether a photo must be taken right now for an utterance that has no moment.
 * The back camera means "I am showing you something"; on the front camera only an
 * explicit phrase asks for a look.
 */
export function freshCaptureTrigger(args: {
  position: CameraPosition;
  text: string;
  picked: CapturedMoment | null;
  /** Names of known people without a clear avatar; "小雨来了" then counts as an introduction */
  namesNeedingPhoto?: string[];
}): MomentTrigger | null {
  if (args.picked) return null;
  if (args.position === 'back') return 'back-camera-utterance';
  if (detectIntroducePhrase(args.text, args.namesNeedingPhoto ?? [])) return 'introduce';
  return detectObjectPhrase(args.text) ? 'keyword' : null;
}
