import { fieldText } from './fields';
import type { FieldEntry, FieldKey, Person } from './types';

function isEmpty(entry: FieldEntry | undefined): boolean {
  return !entry || (entry.value === null && entry.source === 'ai' && entry.state === 'normal');
}

/** Merges source into target: target fields win, empty target fields are filled, names become aliases */
export function mergePeople(target: Person, source: Person, now: number): Person {
  const fields = { ...target.fields };
  (Object.keys(source.fields) as FieldKey[]).forEach((key) => {
    const incoming = source.fields[key];
    if (isEmpty(incoming)) return;
    if (isEmpty(fields[key])) fields[key] = incoming;
  });

  const targetName = fieldText(fields.name?.value).trim();
  const aliases: string[] = [];
  [...target.aliases, fieldText(source.fields.name?.value), ...source.aliases].forEach((a) => {
    const alias = a.trim();
    if (alias && alias !== targetName && !aliases.includes(alias)) aliases.push(alias);
  });

  return {
    ...target,
    fields,
    aliases,
    createdAt: Math.min(target.createdAt, source.createdAt),
    updatedAt: now,
    lastMentionedAt: Math.max(target.lastMentionedAt ?? 0, source.lastMentionedAt ?? 0) || null,
  };
}
