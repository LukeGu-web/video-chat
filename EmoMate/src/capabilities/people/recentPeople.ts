import { RECENT_PEOPLE_MS } from './peopleConfig';
import type { Person } from './types';

/** Other people mentioned or updated recently, most recent first */
export function recentPeople(people: Person[], now: number): Person[] {
  const lastSeen = (p: Person) => Math.max(p.lastMentionedAt ?? 0, p.updatedAt);
  return people
    .filter((p) => !p.isMe && now - lastSeen(p) <= RECENT_PEOPLE_MS)
    .sort((a, b) => lastSeen(b) - lastSeen(a));
}
