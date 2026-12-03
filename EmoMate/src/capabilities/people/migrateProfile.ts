import type { UserProfile } from '../../types/memory';
import { ME_ID, type FieldEntry, type Person } from './types';

/** Turns the old MMKV profile into the "me" person: name and occupation become fields, tags become notes */
export function migrateProfile(profile: UserProfile, now: number): { me: Person; notes: string[] } {
  const entry = (value: string): FieldEntry => ({ value, source: 'ai', state: 'normal', updatedAt: now });
  const fields: Person['fields'] = {};
  if (profile.name?.trim()) fields.name = entry(profile.name.trim());
  if (profile.occupation?.trim()) fields.occupation = entry(profile.occupation.trim());
  return {
    me: { id: ME_ID, isMe: true, aliases: [], fields, createdAt: now, updatedAt: now, lastMentionedAt: null },
    notes: profile.tags.map((t) => t.trim()).filter(Boolean),
  };
}
