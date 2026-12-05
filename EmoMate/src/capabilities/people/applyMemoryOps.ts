/**
 * Merges the change list returned by memory extraction into the people tables.
 * Pure: returns what to write, the caller does the IO.
 */
import { displayName, fieldsFor, fieldText } from './fields';
import { ME_ID, type FieldEntry, type FieldKey, type FieldValue, type Person, type PersonNote } from './types';

export type MemoryOp =
  | { op: 'set_field'; personId: string; field: FieldKey; value: FieldValue }
  | { op: 'add_person'; tempId: string; name: string; relation?: string; aliases?: string[] }
  | { op: 'add_alias'; personId: string; alias: string }
  | { op: 'add_note'; personId: string; text: string }
  | { op: 'attach_photo'; personId: string; momentId: string };

export interface AppliedChanges {
  /** New or changed people, full records */
  people: Person[];
  /** New notes, source 'ai' */
  notes: Omit<PersonNote, 'id'>[];
  photos: { personId: string; momentId: string }[];
  /** Temp id of each add_person -> the person it became (new or merged into) */
  createdIds: Record<string, string>;
}

const norm = (s: string) => s.trim();

/** An AI change is allowed only for an untouched field */
export function isAiWritable(entry: FieldEntry | undefined): boolean {
  return !entry || (entry.source === 'ai' && entry.state === 'normal');
}

function sameValue(a: FieldValue | null | undefined, b: FieldValue): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b);
}

function cleanValue(value: FieldValue): FieldValue | null {
  if (Array.isArray(value)) {
    const items = value.map(norm).filter(Boolean);
    return items.length > 0 ? items : null;
  }
  return norm(value) || null;
}

export function applyMemoryOps(
  people: Person[],
  notes: PersonNote[],
  ops: MemoryOp[],
  now: number,
  newId: () => string
): AppliedChanges {
  const byId = new Map(people.map((p) => [p.id, p]));
  const changed = new Set<string>();
  const ids = new Map<string, string>(); // temp id -> real id
  const out: AppliedChanges = { people: [], notes: [], photos: [], createdIds: {} };

  const resolve = (id: string): Person | undefined => byId.get(ids.get(id) ?? id);
  const touch = (p: Person, next: Person) => {
    byId.set(p.id, { ...next, updatedAt: now, lastMentionedAt: now });
    changed.add(p.id);
  };
  const findByName = (name: string): Person | undefined =>
    [...byId.values()].find(
      (p) => !p.isMe && (norm(displayName(p)) === name || p.aliases.some((a) => norm(a) === name))
    );

  for (const op of ops) {
    switch (op.op) {
      case 'set_field': {
        const p = resolve(op.personId);
        if (!p || !fieldsFor(p).includes(op.field)) break;
        const value = cleanValue(op.value);
        const current = p.fields[op.field];
        if (value === null || !isAiWritable(current) || sameValue(current?.value, value)) break;
        touch(p, { ...p, fields: { ...p.fields, [op.field]: { value, source: 'ai', state: 'normal', updatedAt: now } } });
        break;
      }
      case 'add_person': {
        const name = norm(op.name);
        if (!name) break;
        const existing = findByName(name);
        const relation = op.relation ? norm(op.relation) : '';
        const existingRelation = norm(fieldText(existing?.fields.relation?.value));
        // Same name but a different relation (e.g. wife vs daughter) is a different person
        const conflicting = !!relation && !!existingRelation && relation !== existingRelation;
        if (existing && !conflicting) {
          ids.set(op.tempId, existing.id);
          break;
        }
        const id = newId();
        ids.set(op.tempId, id);
        const entry = (value: string): FieldEntry => ({ value, source: 'ai', state: 'normal', updatedAt: now });
        const fields: Person['fields'] = { name: entry(name) };
        if (op.relation && norm(op.relation)) fields.relation = entry(norm(op.relation));
        const aliases = [...new Set((op.aliases ?? []).map(norm).filter((a) => a && a !== name))];
        const created: Person = { id, isMe: false, aliases, fields, createdAt: now, updatedAt: now, lastMentionedAt: now };
        byId.set(id, created);
        changed.add(id);
        break;
      }
      case 'add_alias': {
        const p = resolve(op.personId);
        const alias = norm(op.alias);
        if (!p || !alias || p.id === ME_ID) break;
        if (norm(fieldText(p.fields.name?.value)) === alias || p.aliases.some((a) => norm(a) === alias)) break;
        touch(p, { ...p, aliases: [...p.aliases, alias] });
        break;
      }
      case 'add_note': {
        const p = resolve(op.personId);
        const text = norm(op.text);
        if (!p || !text) break;
        const duplicate =
          notes.some((n) => n.personId === p.id && norm(n.text) === text) ||
          out.notes.some((n) => n.personId === p.id && n.text === text);
        if (duplicate) break;
        out.notes.push({ personId: p.id, text, source: 'ai', createdAt: now });
        touch(p, p);
        break;
      }
      case 'attach_photo': {
        const p = resolve(op.personId);
        if (!p || !op.momentId) break;
        out.photos.push({ personId: p.id, momentId: op.momentId });
        break;
      }
    }
  }

  out.people = [...changed].map((id) => byId.get(id)!);
  out.createdIds = Object.fromEntries(ids);
  return out;
}
