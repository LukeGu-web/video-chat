// src/capabilities/speak/ttsText.ts
// Pure text cleaning for TTS, subtitles and voice tags (no native imports, unit-tested)

/**
 * Strip action / stage descriptions in round brackets and 【】.
 *
 * The model sometimes writes stage directions like "(表现害羞)", "（轻声）" or "【挥手】";
 * these are neither spoken nor shown. Square brackets are NOT removed here: they are
 * Fish Audio voice tags ("[小声]", "[laughing]", "[break]") and reach the TTS request.
 * Use stripVoiceTags for text the user sees.
 */
export function stripActionDescriptions(text: string): string {
  return text
    .replace(/\([^)）]*[)）]/g, '')   // ( ... ) and （...）
    .replace(/（[^）)]*[）)]/g, '')   // full-width open with either close
    .replace(/【[^】]*】/g, '')        // 【 ... 】
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Sanitize text before sending to TTS.
 *
 * Non-standard symbols (~ ... * #) are either read out literally by TTS or cause
 * unexpected behavior. We map them to standard Chinese punctuation that Fish Audio's
 * neural model already knows how to vocalize with the correct prosody:
 *
 *   ~  / ～  →  ——   (Chinese em-dash: produces a drawn-out, expressive sound)
 *   .../ …   →  ……   (Chinese ellipsis: produces natural hesitation / trailing pause)
 *   ** bold **        → keep inner text, drop asterisks
 *   # heading         → drop hash
 *
 * Leading punctuation is stripped so symbols can never appear at sentence start.
 */
export function sanitizeTextForTTS(text: string): string {
  // First remove action descriptions (safety net in case they reach this layer)
  return stripActionDescriptions(text)
    // ~ / ～ → —— (drawn-out / cute trailing sound, e.g. "好的～" → "好的——")
    .replace(/[~～]+/g, '——')
    // ... (2+ dots) → …… (standard Chinese ellipsis for hesitation)
    .replace(/\.{2,}/g, '……')
    // Normalize multiple ellipsis chars to a single ……
    .replace(/…+/g, '……')
    // Remove markdown formatting — keep the text inside
    .replace(/\*{1,3}([^*]*)\*{1,3}/g, '$1')
    .replace(/_{1,2}([^_]*)_{1,2}/g, '$1')
    .replace(/#+\s*/g, '')
    // Markdown links — keep link text
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    // Collapse repeated dashes or ellipses from multiple replacements
    .replace(/(——){2,}/g, '——')
    .replace(/(……){2,}/g, '……')
    .replace(/\s{2,}/g, ' ')
    // Strip punctuation from the start — symbols must follow text, not lead it
    .replace(/^[，。！？……——\s]+/, '')
    .trim();
}

/**
 * Returns true only if text contains at least one real character
 * (CJK, kana, letter, or digit) after sanitization.
 * Use this to skip punctuation-only TTS segments.
 */
export function hasMeaningfulContent(text: string): boolean {
  const sanitized = sanitizeTextForTTS(text);
  return /[\u4e00-\u9fff\u3040-\u30ff\w]/.test(stripVoiceTags(sanitized));
}

/** A complete square-bracket voice tag, e.g. "[小声]" or "[break]" */
const VOICE_TAG = /\[[^\[\]]*\]/g;

/** Removes every voice tag and a trailing unclosed "[..." fragment (text the user sees) */
export function stripVoiceTags(text: string): string {
  return text
    .replace(VOICE_TAG, '')
    .replace(/\[[^\]]*$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** True when the text holds at least one complete voice tag */
export function hasVoiceTag(text: string): boolean {
  return /\[[^\[\]]*\]/.test(text);
}

/** True when the last "[" has no "]" after it (a tag still being streamed) */
export function hasOpenBracket(text: string): boolean {
  const open = text.lastIndexOf('[');
  return open !== -1 && text.indexOf(']', open) === -1;
}

/** Adds the emotion prefix (e.g. "[excited]") only when the sentence has no tag of her own */
export function applyEmotionPrefix(text: string, prefix: string): string {
  if (!prefix || hasVoiceTag(text)) return text;
  return `${prefix} ${text}`;
}
