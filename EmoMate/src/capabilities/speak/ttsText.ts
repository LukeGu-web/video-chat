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
    // Markdown links first, so "(url)" removal does not leave "[text]" as a voice tag
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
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

/** An unclosed "[" followed by more than this many characters (or a newline) is not a tag */
const MAX_OPEN_TAG_LENGTH = 20;

/**
 * Full-width ［］ (alone or mixed with [ ]) count as voice tag brackets; a "[" followed by
 * another "[" before any "]" is a stray character; empty tags are dropped.
 */
function normalizeBrackets(text: string): string {
  return text
    .replace(/［/g, '[')
    .replace(/］/g, ']')
    .replace(/\[(?=[^\]]*\[)/g, '')
    .replace(/\[\s*\]/g, '');
}

/** Index of the last "[" with no "]" after it, or -1 */
function unclosedBracketAt(text: string): number {
  const open = text.lastIndexOf('[');
  return open !== -1 && text.indexOf(']', open) === -1 ? open : -1;
}

/** A fragment after an unclosed "[" short enough to be a tag still being written */
function isShortFragment(fragment: string): boolean {
  return fragment.length <= MAX_OPEN_TAG_LENGTH && !fragment.includes('\n');
}

/**
 * Resolves unclosed "[": a short fragment is a cut-off tag and is dropped; after a long one
 * the model forgot the "]", so only the "[" goes and the words stay.
 */
function cleanUnclosedBrackets(text: string): string {
  let out = text;
  for (let open = unclosedBracketAt(out); open !== -1; open = unclosedBracketAt(out)) {
    const fragment = out.slice(open + 1);
    out = out.slice(0, open) + (isShortFragment(fragment) ? '' : fragment);
  }
  return out;
}

/** Removes every voice tag and unclosed "[" fragments (text the user sees) */
export function stripVoiceTags(text: string): string {
  return cleanUnclosedBrackets(normalizeBrackets(text).replace(VOICE_TAG, ''))
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** True when the text holds at least one complete voice tag */
export function hasVoiceTag(text: string): boolean {
  return /\[[^\[\]]*\]/.test(normalizeBrackets(text));
}

/** True while a tag is still being streamed: the last "[" is unclosed and its fragment is short */
export function hasOpenBracket(text: string): boolean {
  const normalized = normalizeBrackets(text);
  const open = unclosedBracketAt(normalized);
  return open !== -1 && isShortFragment(normalized.slice(open + 1));
}

/** Adds the emotion prefix (e.g. "[excited]") only when the sentence has no tag of her own */
export function applyEmotionPrefix(text: string, prefix: string): string {
  if (!prefix || hasVoiceTag(text)) return text;
  return `${prefix} ${text}`;
}

/** At most this many voice tags of one reply reach the TTS request */
export const VOICE_TAGS_PER_REPLY = 2;

/** One sentence in two forms: with voice tags for TTS, without them for the user */
export interface VoicedSentence {
  speech: string;
  display: string;
}

/**
 * Per-reply voice tag handling (one instance per reply, shared by all its requests):
 * keeps the first `limit` tags of the reply and drops later ones (their words stay),
 * and moves the tags of a sentence without words to the start of the next sentence.
 */
export function createReplyVoiceTags(limit: number = VOICE_TAGS_PER_REPLY): {
  prepare(sentence: string): VoicedSentence | null;
  flush(): void;
} {
  let used = 0;
  let carried = '';
  let carriedCount = 0; // slots used by the carried tags, given back if they are dropped

  return {
    prepare(sentence: string): VoicedSentence | null {
      const cleaned = cleanUnclosedBrackets(normalizeBrackets(sentence));
      const limited = cleaned.replace(VOICE_TAG, (tag) => {
        if (used >= limit) return '';
        used++;
        return tag;
      });
      if (!hasMeaningfulContent(limited)) {
        // Tags without words: keep them for the next sentence
        const tags = limited.match(VOICE_TAG) ?? [];
        carried = carried + tags.join('');
        carriedCount += tags.length;
        return null;
      }
      const speech = (carried ? `${carried} ${limited}` : limited).replace(/\s{2,}/g, ' ').trim();
      carried = '';
      carriedCount = 0;
      return { speech, display: stripVoiceTags(speech) };
    },
    flush(): void {
      used -= carriedCount;
      carried = '';
      carriedCount = 0;
    },
  };
}
