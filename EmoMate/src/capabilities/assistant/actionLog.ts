// Action log types and pure helpers: what the assistant changed, and how to take it back.
import type { EventFields, ReminderFields } from './calendar/calendarApi';

export type ActionKind =
  | 'event.create'
  | 'event.update'
  | 'event.delete'
  | 'reminder.create'
  | 'reminder.complete'
  | 'reminder.delete'
  | 'draft.create';

/** Task 7 field types with ISO strings instead of Date (JSON-safe for MMKV). */
export type SerializedEventFields = Omit<EventFields, 'start' | 'end'> & { start: string; end: string };
export type SerializedReminderFields = Omit<ReminderFields, 'due'> & { due: string | null };

export type UndoStep =
  | { op: 'deleteEvent'; id: string }
  | { op: 'restoreEvent'; id: string; occurrenceStart: string | null; fields: SerializedEventFields }
  | { op: 'recreateEvent'; calendarId: string; fields: SerializedEventFields }
  | { op: 'deleteReminder'; id: string }
  | { op: 'uncompleteReminder'; id: string }
  | { op: 'recreateReminder'; listId: string; fields: SerializedReminderFields }
  | { op: 'deleteDraft'; draftId: string };

export type ActionStatus = 'done' | 'undone' | 'undo-failed';

export interface ActionRecord {
  id: string;
  at: number;
  kind: ActionKind;
  summary: string;
  targetId: string;
  undo: UndoStep;
  status: ActionStatus;
}

export const ACTION_KEEP_MS = 30 * 24 * 3600_000;

export function pruneActions(records: ActionRecord[], now: number): ActionRecord[] {
  return records.filter((r) => now - r.at <= ACTION_KEEP_MS);
}

export const canUndo = (r: ActionRecord): boolean => r.status === 'done';
