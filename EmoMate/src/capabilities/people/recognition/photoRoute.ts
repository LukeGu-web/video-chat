/**
 * Decides whether a photo has to be seen by Claude.
 *
 * Simple recognition stays on the phone: a photo of other people is described by the
 * on-device recognition result (as text), never by sending the picture, so the two can
 * not disagree. Things, scenes and explicit "look at this" requests still need Claude.
 */
import { detectObjectPhrase } from '../../vision/moments/objectPhrases';
import type { MomentTrigger } from '../../vision/moments/types';

export function photoNeedsVision(args: {
  trigger: MomentTrigger;
  /** The utterance the photo belongs to */
  text: string;
  /** Faces in the photo other than the user; null when recognition did not finish */
  otherFaces: number | null;
}): boolean {
  if (!args.otherFaces) return true;
  return detectObjectPhrase(args.text) !== null;
}
