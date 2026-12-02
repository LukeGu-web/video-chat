/**
 * Phrases that explicitly ask the character to look at something.
 * Used only as a fallback when no visual moment is near the utterance.
 * Order matters: longer phrases come first so the most specific one is returned.
 */
const ZH_PHRASES = [
  '看这个东西',
  '帮我看看这个',
  '帮我看看这',
  '看这个',
  '看看这个',
  '看看这',
  '识别这个',
  '识别这',
  '这是什么东西',
  '这个是什么',
  '这是什么',
  '这什么',
  '这东西',
  '那是什么',
  '那个是什么',
];

const EN_PHRASES = [
  'what is this',
  "what's this",
  'what is that',
  "what's that",
  'identify this',
  'identify that',
  'recognize this',
  'recognize that',
  'look at this',
  'look at that',
];

// Sentence patterns that ask to look, beyond the fixed phrases above
const ZH_HAND = /(手里|手上|手中|拿着|拿的|举着|举的)/;
const ZH_HAND_QUESTION = /(什么|啥|看|猜|知道|认识)/;
const ZH_PATTERNS = [
  /这个?(是|叫)?(什么|啥)/, // 这是啥, 这个是啥, 这叫什么, 这啥
  /(看|瞧)得?(到|见|清)了?(吗|么|没|不)/, // 看得到吗, 看见了没
  /(能|可以)(看|瞧)(到|见|清)/, // 你能看见这个吗
];

const EN_HAND = /\b(holding|in my hands?)\b/;
const EN_HAND_QUESTION = /\b(what|guess|see|look|know)\b/;
const EN_PATTERNS = [/\bcan you see\b/, /\bguess what\b/, /\bwhat do you see\b/];

/** Returns the matched phrase, or null when the text does not ask to look at something */
export function detectObjectPhrase(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  const zh = ZH_PHRASES.find((p) => trimmed.includes(p));
  if (zh) return zh;
  const hand = trimmed.match(ZH_HAND);
  if (hand && ZH_HAND_QUESTION.test(trimmed)) return hand[0];
  for (const pattern of ZH_PATTERNS) {
    const m = trimmed.match(pattern);
    if (m) return m[0];
  }

  const lower = trimmed.toLowerCase();
  const en = EN_PHRASES.find((p) => lower.includes(p));
  if (en) return en;
  const enHand = lower.match(EN_HAND);
  if (enHand && EN_HAND_QUESTION.test(lower)) return enHand[0];
  for (const pattern of EN_PATTERNS) {
    const m = lower.match(pattern);
    if (m) return m[0];
  }
  return null;
}
