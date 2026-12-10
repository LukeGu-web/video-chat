/**
 * The <profile> hidden tag: field updates the character noticed in the user's
 * sentence, written into the people tables right after the reply.
 */
import type { MemoryOp } from './applyMemoryOps';
import { FIELD_LABELS, LIST_FIELDS } from './fields';
import { ME_ID, type FieldKey, type Person } from './types';

const ENTRY_PATTERN = /^([^.\s=+]+)\.([A-Za-z]+)\s*(\+?=)\s*(.*)$/;
/** Temp ids for people introduced in this sentence: new, new2, ... */
const NEW_PERSON = /^new\d*$/;

const splitList = (text: string) =>
  text
    .split(/[、,，]/)
    .map((t) => t.trim())
    .filter(Boolean);

/**
 * Drops the main user's entries (me.*) when the speaker is someone else in view: a claim like
 * "I am Luke" from Tracy must not rename or change the main user (user decision 2026-12-10)
 */
export function withoutMainUserEntries(entries: string[], speakerIsOther: boolean): string[] {
  if (!speakerIsOther) return entries;
  return entries.filter((e) => !e.trim().startsWith(`${ME_ID}.`));
}

/**
 * Turns <profile> entries into ops. `new.*` creates a person (add_person first), and
 * `X.photo=1` marks who is in this turn's photo: attached only when exactly one person
 * other than the user is marked and the turn has a photo.
 */
export function profileEntriesToOps(entries: string[], people: Person[], momentId?: string): MemoryOp[] {
  const ops: MemoryOp[] = [];
  const newPeople = new Map<string, { name?: string; relation?: string }>();
  const photoMarked = new Set<string>();
  // Appends to the same list field are combined into one op
  const lists = new Map<string, MemoryOp & { op: 'set_field' }>();

  for (const raw of entries) {
    const match = raw.trim().match(ENTRY_PATTERN);
    if (!match) continue;
    const [, personId, fieldName, operator, rawValue] = match;
    const value = rawValue.trim();
    if (!value) continue;
    const isNew = NEW_PERSON.test(personId);
    if (isNew && !newPeople.has(personId)) newPeople.set(personId, {});
    if (fieldName === 'photo') {
      photoMarked.add(personId);
      continue;
    }
    if (!(fieldName in FIELD_LABELS)) continue;
    const field = fieldName as FieldKey;
    if (isNew && operator === '=' && (field === 'name' || field === 'relation')) {
      newPeople.get(personId)![field] = value;
      continue;
    }
    const isList = LIST_FIELDS.includes(field);

    if (operator === '+=') {
      if (!isList) continue;
      const key = `${personId}.${field}`;
      let op = lists.get(key);
      if (!op) {
        const current = people.find((p) => p.id === personId)?.fields[field]?.value;
        op = { op: 'set_field', personId, field, value: Array.isArray(current) ? [...current] : [] };
        lists.set(key, op);
        ops.push(op);
      }
      const list = op.value as string[];
      splitList(value).forEach((item) => {
        if (!list.includes(item)) list.push(item);
      });
    } else {
      ops.push({ op: 'set_field', personId, field, value: isList ? splitList(value) : value });
    }
  }

  const created: MemoryOp[] = [];
  for (const [tempId, { name, relation }] of newPeople) {
    const finalName = name ?? relation;
    if (!finalName) continue;
    created.push({ op: 'add_person', tempId, name: finalName, ...(relation ? { relation } : {}) });
  }
  const photoFor = [...photoMarked].filter((id) => id !== ME_ID);
  const photo: MemoryOp[] =
    momentId && photoFor.length === 1 && photoMarked.size === 1
      ? [{ op: 'attach_photo', personId: photoFor[0], momentId }]
      : [];
  // New people first so their fields and photo resolve to the created id
  return [...created, ...ops, ...photo];
}
