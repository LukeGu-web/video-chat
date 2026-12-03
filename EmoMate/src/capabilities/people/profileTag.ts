/**
 * The <profile> hidden tag: field updates the character noticed in the user's
 * sentence, written into the people tables right after the reply.
 */
import type { MemoryOp } from './applyMemoryOps';
import { FIELD_LABELS, LIST_FIELDS } from './fields';
import type { FieldKey, Person } from './types';

const ENTRY_PATTERN = /^([^.\s=+]+)\.([A-Za-z]+)\s*(\+?=)\s*(.*)$/;

const splitList = (text: string) =>
  text
    .split(/[、,，]/)
    .map((t) => t.trim())
    .filter(Boolean);

export function profileEntriesToOps(entries: string[], people: Person[]): MemoryOp[] {
  const ops: MemoryOp[] = [];
  // Appends to the same list field are combined into one op
  const lists = new Map<string, MemoryOp & { op: 'set_field' }>();

  for (const raw of entries) {
    const match = raw.trim().match(ENTRY_PATTERN);
    if (!match) continue;
    const [, personId, fieldName, operator, rawValue] = match;
    if (!(fieldName in FIELD_LABELS)) continue;
    const field = fieldName as FieldKey;
    const value = rawValue.trim();
    if (!value) continue;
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
  return ops;
}
