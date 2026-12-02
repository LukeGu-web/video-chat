import { detectLanguage } from '../../utils/languageDetection';
import {
  FILLER_WORDS,
  MIN_MEANINGFUL_CHARS,
  SHORT_REPLIES,
  SHORT_REPLY_WINDOW_MS,
} from './listeningConfig';

export type FilterReason = 'empty' | 'filler' | 'too-short';

export interface FilterResult {
  accepted: boolean;
  reason?: FilterReason;
}

/**
 * Decide whether a finished speech-recognition transcript is worth sending to the AI.
 *
 * @param transcript - Final transcript of one STT session
 * @param msSinceTurnEnd - Milliseconds since the AI last finished a turn, or null if it never has
 */
export function filterUtterance(
  transcript: string,
  msSinceTurnEnd: number | null
): FilterResult {
  // Keep only Chinese characters, letters and digits; everything else is punctuation or noise
  const core = transcript.replace(/[^一-龥a-zA-Z0-9]/g, '');
  if (core.length === 0) return { accepted: false, reason: 'empty' };

  const lang = detectLanguage(transcript);
  const inReplyWindow =
    msSinceTurnEnd !== null && msSinceTurnEnd <= SHORT_REPLY_WINDOW_MS;

  // English is compared word by word, Chinese character by character
  const words = transcript.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  const normalized = lang === 'en' ? words.join(' ') : core;

  if (inReplyWindow && SHORT_REPLIES[lang].includes(normalized)) {
    return { accepted: true };
  }

  let meaningfulCount: number;
  if (lang === 'en') {
    meaningfulCount = words.filter((w) => !FILLER_WORDS.en.includes(w)).length;
  } else {
    meaningfulCount = [...core].filter((c) => !FILLER_WORDS.zh.includes(c)).length;
  }

  if (meaningfulCount === 0) return { accepted: false, reason: 'filler' };
  if (meaningfulCount < MIN_MEANINGFUL_CHARS) {
    return { accepted: false, reason: 'too-short' };
  }
  return { accepted: true };
}
