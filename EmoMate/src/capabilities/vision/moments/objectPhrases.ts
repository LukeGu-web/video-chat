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

/** Returns the matched phrase, or null when the text does not ask to look at something */
export function detectObjectPhrase(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const zh = ZH_PHRASES.find((p) => trimmed.includes(p));
  if (zh) return zh;
  const lower = trimmed.toLowerCase();
  return EN_PHRASES.find((p) => lower.includes(p)) ?? null;
}
