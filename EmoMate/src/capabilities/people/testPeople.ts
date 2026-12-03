// Test helpers for building people (test-only)
import type { FieldEntry, FieldValue, Person } from './types';

export function entry(value: FieldValue | null, extra: Partial<FieldEntry> = {}): FieldEntry {
  return { value, source: 'ai', state: 'normal', updatedAt: 1, ...extra };
}

export function person(
  id: string,
  fields: Person['fields'] = {},
  aliases: string[] = [],
  extra: Partial<Person> = {}
): Person {
  return { id, isMe: id === 'me', aliases, fields, createdAt: 1, updatedAt: 1, lastMentionedAt: null, ...extra };
}
