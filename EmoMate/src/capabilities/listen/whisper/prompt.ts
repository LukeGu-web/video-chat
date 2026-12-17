/**
 * Whisper prompt: a short natural sentence naming the people and brands the user talks about,
 * which steers recognition of mixed Chinese/English names (device-tested wording).
 */
import type { Person } from '../../people/types';
import { detectLanguage, type SupportedLanguage } from '../../../utils/languageDetection';
import { MAX_PROMPT_BRANDS, MAX_PROMPT_NAMES } from './whisperConfig';

function personName(p: Person): string | null {
  const field = p.fields.name;
  if (!field || field.state === 'declined' || typeof field.value !== 'string') return null;
  const name = field.value.trim();
  return name.length > 0 ? name : null;
}

/** Main user first, then others by most recent mention/update; primary names only */
export function promptNames(people: Person[], max: number): string[] {
  const recency = (p: Person) => Math.max(p.lastMentionedAt ?? 0, p.updatedAt);
  const ordered = [...people].sort((a, b) => {
    if (a.isMe !== b.isMe) return a.isMe ? -1 : 1;
    return recency(b) - recency(a);
  });
  const names: string[] = [];
  for (const p of ordered) {
    const name = personName(p);
    if (name && !names.includes(name)) names.push(name);
    if (names.length >= max) break;
  }
  return names;
}

/** "a、b 和 c" (zh) / "a, b and c" (en) */
function joinWithAnd(items: string[], sep: string, and: string): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(sep)}${and}${items[items.length - 1]}`;
}

export function buildWhisperPrompt(
  people: Person[],
  brands: readonly string[],
  lang: SupportedLanguage,
): string {
  const names = promptNames(people, MAX_PROMPT_NAMES);
  const used = brands.slice(0, MAX_PROMPT_BRANDS);
  if (lang === 'en') {
    const b = joinWithAnd(used, ', ', ' and ');
    return names.length > 0 ? `I often talk with ${names.join(', ')} about ${b}.` : `I often talk about ${b}.`;
  }
  const b = joinWithAnd(used, '、', ' 和 ');
  return names.length > 0 ? `我和 ${names.join('、')} 聊天时常说到 ${b}。` : `聊天时常说到 ${b}。`;
}

/** Whisper's language follows the conversation; never 'auto' (mixed zh/en may read as English) */
export function whisperLanguage(lastUserText: string | null): SupportedLanguage {
  if (!lastUserText) return 'zh';
  return detectLanguage(lastUserText);
}
