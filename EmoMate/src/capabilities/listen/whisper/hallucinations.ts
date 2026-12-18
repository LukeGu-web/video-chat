/**
 * Second-line guard against Whisper inventing video-outro text from silence or noise
 * or echoing its prompt (VAD trimming is the first line). Rule: drop text containing a phrase that only ever
 * appears as outro boilerplate, or two or more different outro words together; a sentence
 * that mentions subscribing or likes once in passing is kept.
 */

/** Phrases ordinary speech practically never contains */
const OUTRO_PHRASES: readonly string[] = [
  '明镜',
  '点点栏目',
  '字幕by',
  '字幕由',
  '字幕提供',
  '字幕组',
  '感谢观看',
  '谢谢观看',
  '谢谢收看',
  '感谢收看',
  '欢迎订阅',
  '订阅我们的频道',
  '订阅频道',
  '请不吝',
  'amara.org',
  'thanks for watching',
  'thank you for watching',
  'please subscribe',
  'like and subscribe',
  // Whisper echoing its own prompt (prompt.ts wording) when it hears nothing clear
  '聊天时常说到',
  'i often talk about',
  'i often talk with',
];

/** Words that each may appear in speech, but rarely two of them together */
const OUTRO_WORDS: readonly string[] = ['订阅', '点赞', '转发', '打赏', '一键三连', 'subscribe'];

export function isLikelyHallucination(text: string): boolean {
  const t = text.toLowerCase().replace(/\s+/g, ' ');
  if (!t.trim()) return false;
  if (OUTRO_PHRASES.some((p) => t.includes(p))) return true;
  return OUTRO_WORDS.filter((w) => t.includes(w)).length >= 2;
}
