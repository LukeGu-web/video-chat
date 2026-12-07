import { getRecentEpisodes, getActiveFacts } from '../../store/memoryDatabase';
import { UserProfile, UserPreferences, Episode, Fact } from '../../types/memory';
import { debugLog } from '../../utils/debug';

const MAX_EPISODES = 5;
const MAX_FACTS = 20;

function formatActivity(profile: UserProfile): string {
  return profile.typicalActiveHour !== undefined
    ? `usually active around ${profile.typicalActiveHour}:00`
    : '';
}

function formatPreferences(prefs: UserPreferences): string[] {
  const lines: string[] = [];
  if (!prefs.wantsAdvice) lines.push('prefers to be heard, not given advice');
  if (prefs.prefersHumor) lines.push('enjoys light humor');
  if (prefs.replyLength !== 'medium') lines.push(`prefers ${prefs.replyLength} replies`);
  if (prefs.sensitiveTopics.length > 0) {
    lines.push(`avoid topics: ${prefs.sensitiveTopics.join(', ')}`);
  }
  return lines;
}

function formatEpisode(episode: Episode): string {
  // Local calendar days, not 24-hour spans
  const startOfDay = (t: number) => new Date(t).setHours(0, 0, 0, 0);
  const days = Math.round((startOfDay(Date.now()) - startOfDay(episode.timestamp)) / 86_400_000);
  const age = days <= 0 ? '今天' : days === 1 ? '昨天' : `${days}天前`;
  return `[${age}] ${episode.summary}`;
}

function formatFact(fact: Fact): string {
  const label = fact.entity ? `[${fact.entity}]` : `[${fact.category}]`;
  return `- ${fact.content} ${label}`;
}

export interface MemoryContext {
  memoryBlock: string;
  lastWords: string | null;
  hasMemory: boolean;
}

/**
 * @param peopleBlock - formatted people memory (formatPeopleBlock); the main user and people around them
 */
export function buildMemoryContext(
  profile: UserProfile,
  preferences: UserPreferences,
  peopleBlock: string = ''
): MemoryContext {
  const episodes = getRecentEpisodes(MAX_EPISODES);
  // Pass MAX_FACTS as a SQL LIMIT so the database returns only what is needed,
  // avoiding a full table scan followed by a JS-side slice.
  const factsToShow = getActiveFacts(undefined, MAX_FACTS);

  const hasMemory = episodes.length > 0 || factsToShow.length > 0;
  const lastWords = episodes.length > 0 ? episodes[0].lastWords || null : null;

  if (!hasMemory && !peopleBlock) {
    debugLog('buildMemoryContext', 'No memory yet, skipping memory block');
    return { memoryBlock: '', lastWords: null, hasMemory: false };
  }

  const sections: string[] = [];

  if (peopleBlock) sections.push(peopleBlock);
  const activity = formatActivity(profile);
  if (activity) sections.push(`## 习惯\n${activity}`);

  const prefLines = formatPreferences(preferences);
  if (prefLines.length > 0) {
    sections.push(`## 用户偏好\n${prefLines.map((l) => `- ${l}`).join('\n')}`);
  }

  if (episodes.length > 0) {
    const episodeLines = episodes.map(formatEpisode).join('\n');
    sections.push(`## 以前的对话\n${episodeLines}`);
  }

  if (factsToShow.length > 0) {
    const factLines = factsToShow.map(formatFact).join('\n');
    sections.push(`## 重要事实\n${factLines}`);
  }

  const memoryBlock = sections.join('\n\n');

  debugLog('buildMemoryContext', 'Memory block built', {
    episodes: episodes.length,
    facts: factsToShow.length,
    blockLength: memoryBlock.length,
  });

  return { memoryBlock, lastWords, hasMemory };
}
