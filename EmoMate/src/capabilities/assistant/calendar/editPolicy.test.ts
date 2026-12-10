import { checkEditable, type EventFacts } from './editPolicy';

const base: EventFacts = {
  hasAttendees: false,
  organizerIsMe: null,
  calendarWritable: true,
  calendarChosen: true,
  isRecurring: false,
};

test.each<[EventFacts, 'update' | 'delete', boolean, unknown]>([
  [base, 'delete', false, { ok: true }],
  [{ ...base, hasAttendees: true, organizerIsMe: true }, 'update', true, { ok: false, reason: 'attendees' }],
  [{ ...base, organizerIsMe: false }, 'update', true, { ok: false, reason: 'from-others' }],
  [{ ...base, calendarWritable: false }, 'update', true, { ok: false, reason: 'read-only' }],
  [{ ...base, calendarChosen: false }, 'update', true, { ok: false, reason: 'other-calendar' }],
  [{ ...base, calendarWritable: false, calendarChosen: false }, 'update', true, { ok: false, reason: 'read-only' }],
  [{ ...base, calendarChosen: false, hasAttendees: true }, 'delete', true, { ok: false, reason: 'other-calendar' }],
  [{ ...base, isRecurring: true }, 'delete', true, { ok: false, reason: 'recurring-delete' }],
  [{ ...base, isRecurring: true }, 'update', false, { ok: false, reason: 'needs-confirm' }],
  [{ ...base, isRecurring: true }, 'update', true, { ok: true }],
])('checkEditable %#', (f, op, confirmed, expected) => {
  expect(checkEditable(f, op, confirmed)).toEqual(expected);
});
