import { detectObjectPhrase } from './objectPhrases';
import { detectIntroducePhrase } from '../../people/introducePhrases';
import type { MomentTrigger } from './types';

/**
 * Decides whether an utterance asks for a photo. Photos are taken only when the user
 * asks her to look ("这是什么") or introduces someone; the camera position does not matter.
 */
export function freshCaptureTrigger(args: {
  text: string;
  /** Names of known people without a clear avatar; "小雨来了" then counts as an introduction */
  namesNeedingPhoto?: string[];
}): MomentTrigger | null {
  if (detectIntroducePhrase(args.text, args.namesNeedingPhoto ?? [])) return 'introduce';
  return detectObjectPhrase(args.text) ? 'keyword' : null;
}
