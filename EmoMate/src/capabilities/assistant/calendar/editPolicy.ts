// Edit policy for calendar events the assistant may change or delete.

export interface EventFacts {
  hasAttendees: boolean;
  /** null when the event has no organizer (a plain personal event). */
  organizerIsMe: boolean | null;
  calendarWritable: boolean;
  /** The event's calendar is the default event calendar or one she has written to herself. */
  calendarChosen: boolean;
  isRecurring: boolean;
}

export type EditRefusal =
  | 'read-only'
  | 'other-calendar'
  | 'attendees'
  | 'from-others'
  | 'recurring-delete'
  | 'needs-confirm';

export type EditCheck = { ok: true } | { ok: false; reason: EditRefusal };

// Shared iCloud calendars where the user is not the owner usually report
// allowsModifications = true, and expo-calendar cannot tell shared calendars
// apart. That is why edits are limited to the default calendar and calendars
// she has written to herself (calendarChosen); the attendee/organizer checks
// are what protect invitations.
export function checkEditable(
  f: EventFacts,
  op: 'update' | 'delete',
  confirmed: boolean
): EditCheck {
  if (!f.calendarWritable) return { ok: false, reason: 'read-only' };
  if (!f.calendarChosen) return { ok: false, reason: 'other-calendar' };
  if (f.hasAttendees) return { ok: false, reason: 'attendees' };
  if (f.organizerIsMe === false) return { ok: false, reason: 'from-others' };
  if (f.isRecurring && op === 'delete') return { ok: false, reason: 'recurring-delete' };
  if (f.isRecurring && !confirmed) return { ok: false, reason: 'needs-confirm' };
  return { ok: true };
}
