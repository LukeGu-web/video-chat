import { displayName } from './fields';
import type { Person } from './types';

const MIN_NAME_LENGTH = 2;

/** Ids of the people (not the user) whose name or alias, at least two characters, appears in the text */
export function mentionedPeopleIn(text: string, people: Person[]): string[] {
  return people
    .filter((p) => !p.isMe)
    .filter((p) => [displayName(p), ...p.aliases].some((n) => n.length >= MIN_NAME_LENGTH && text.includes(n)))
    .map((p) => p.id);
}
