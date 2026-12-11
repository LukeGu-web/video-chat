import * as Calendar from 'expo-calendar';
import { calendarApi } from './calendarApi';

// Test helpers exported by __mocks__/expo-calendar.ts
const { mockCalendar } = Calendar as unknown as {
  mockCalendar: typeof import('../../../../__mocks__/expo-calendar').mockCalendar;
};

const D = (s: string) => new Date(s);

beforeEach(() => mockCalendar.reset());

test('hasAccess reads the permission without requesting it', async () => {
  const req = jest.spyOn(Calendar, 'requestCalendarPermissions');
  expect(await calendarApi.hasAccess('event')).toBe(true);
  expect(req).not.toHaveBeenCalled();
  req.mockRestore();
});

test('ensureAccess follows the granted/denied permission', async () => {
  expect(await calendarApi.ensureAccess('event')).toBe(true);
  mockCalendar.setPermissions({ event: false });
  expect(await calendarApi.ensureAccess('event')).toBe(false);
  expect(await calendarApi.ensureAccess('reminder')).toBe(true);
});

test('writableCalendars drops read-only, subscribed and birthday calendars', async () => {
  mockCalendar.addCalendar({ id: 'a', title: '个人' });
  mockCalendar.addCalendar({ id: 'b', title: 'ro', allowsModifications: false });
  mockCalendar.addCalendar({ id: 'c', title: 'sub', type: 'subscribed' as never });
  mockCalendar.addCalendar({ id: 'd', title: 'bd', type: 'birthdays' as never });
  mockCalendar.addCalendar({ id: 'r', title: '提醒', entityType: 'reminder' as never });
  expect((await calendarApi.writableCalendars('event')).map((c) => c.id)).toEqual(['a']);
  expect((await calendarApi.writableCalendars('reminder')).map((c) => c.id)).toEqual(['r']);
});

test('createEvent, findEvents, updateEvent and deleteEvent round trip', async () => {
  const cal = mockCalendar.addCalendar({ id: 'a', title: '个人' });
  const id = await calendarApi.createEvent(cal, {
    title: '开会',
    start: D('2026-12-16T07:00:00Z'),
    end: D('2026-12-16T08:00:00Z'),
    allDay: false,
    location: null,
    notes: null,
    alarms: [{ relativeOffset: -15 }],
  });
  const found = await calendarApi.findEvents(D('2026-12-16T00:00:00Z'), D('2026-12-17T00:00:00Z'));
  expect(found).toHaveLength(1);
  expect(found[0]).toMatchObject({ id, title: '开会', calendarTitle: '个人', isRecurring: false, location: null, notes: null });
  expect(found[0].alarms).toEqual([{ relativeOffset: -15 }]);

  await calendarApi.updateEvent(id, null, { title: '改期', notes: '带电脑' });
  expect(mockCalendar.getEvent(id)).toMatchObject({ title: '改期', notes: '带电脑' });

  await calendarApi.deleteEvent(id);
  expect(mockCalendar.eventCount()).toBe(0);
  expect(await calendarApi.getEvent(id, null)).toBeNull();
});

test('getEvent reports attendees, organizer, writability and recurrence', async () => {
  const cal = mockCalendar.addCalendar({ id: 'a' });
  const plain = mockCalendar.addEvent({ calendarId: cal });
  const invited = mockCalendar.addEvent({
    calendarId: cal,
    attendees: [{ name: 'x' }],
    organizer: { isCurrentUser: false },
  });
  const ro = mockCalendar.addCalendar({ id: 'ro', allowsModifications: false });
  const roEvent = mockCalendar.addEvent({ calendarId: ro, recurrenceRule: { frequency: 'weekly' } });

  expect((await calendarApi.getEvent(plain, null))?.facts).toEqual({
    hasAttendees: false,
    organizerIsMe: null,
    calendarWritable: true,
    isRecurring: false,
  });
  expect((await calendarApi.getEvent(invited, null))?.facts).toMatchObject({ hasAttendees: true, organizerIsMe: false });
  expect((await calendarApi.getEvent(roEvent, null))?.facts).toMatchObject({ calendarWritable: false, isRecurring: true });
});

test('updating one occurrence of a recurring event never touches the series', async () => {
  const cal = mockCalendar.addCalendar({ id: 'a' });
  const id = mockCalendar.addEvent({
    calendarId: cal,
    title: '周会',
    startDate: D('2026-12-16T07:00:00Z'),
    endDate: D('2026-12-16T08:00:00Z'),
    recurrenceRule: { frequency: 'weekly' },
  });
  const occ = D('2026-12-23T07:00:00Z');
  const got = await calendarApi.getEvent(id, occ);
  expect(got?.snapshot.start).toEqual(occ);
  expect(got?.snapshot.end).toEqual(D('2026-12-23T08:00:00Z'));

  await calendarApi.updateEvent(id, occ, { title: '周会(改)' });
  expect(mockCalendar.getEvent(id)?.title).toBe('周会');
  expect(mockCalendar.occurrenceUpdates()).toHaveLength(1);
  expect(mockCalendar.occurrenceRequests().at(-1)).toMatchObject({ futureEvents: false });
});

test('reminders: create, list with filters, complete, delete', async () => {
  const list = mockCalendar.addCalendar({ id: 'r', title: '提醒事项', entityType: 'reminder' as never });
  const a = await calendarApi.createReminder(list, { title: 'A', due: D('2026-12-12T01:00:00Z'), notes: null, completed: false });
  await calendarApi.createReminder(list, { title: 'B', due: D('2026-12-20T01:00:00Z'), notes: '备注', completed: false });
  await calendarApi.createReminder(list, { title: 'C', due: null, notes: null, completed: false });

  expect((await calendarApi.listReminders(false, null)).map((r) => r.title).sort()).toEqual(['A', 'B', 'C']);
  expect((await calendarApi.listReminders(false, D('2026-12-15T00:00:00Z'))).map((r) => r.title)).toEqual(['A']);

  await calendarApi.setReminderCompleted(a, true);
  expect((await calendarApi.listReminders(false, null)).map((r) => r.title).sort()).toEqual(['B', 'C']);
  expect(await calendarApi.listReminders(true, null)).toHaveLength(3);
  expect(await calendarApi.getReminder(a)).toMatchObject({ title: 'A', completed: true, listTitle: '提醒事项', notes: null });

  await calendarApi.deleteReminder(a);
  expect(await calendarApi.getReminder(a)).toBeNull();
});

test('an occurrence start that only matches another event is not found and edits nothing', async () => {
  const cal = mockCalendar.addCalendar({ id: 'a' });
  const series = mockCalendar.addEvent({
    calendarId: cal,
    title: '周会',
    startDate: D('2026-12-16T07:00:00Z'),
    endDate: D('2026-12-16T08:00:00Z'),
    recurrenceRule: { frequency: 'weekly' },
  });
  // iOS getOccurrenceSync would return this event for 12-20 07:00 (same calendar, same start)
  const other = mockCalendar.addEvent({ calendarId: cal, title: '别的', startDate: D('2026-12-20T07:00:00Z') });
  expect(await calendarApi.getEvent(series, D('2026-12-20T07:00:00Z'))).toBeNull();
  await expect(calendarApi.updateEvent(series, D('2026-12-20T07:00:00Z'), { title: 'x' })).rejects.toThrow(/occurrence/);
  expect(mockCalendar.getEvent(other)?.title).toBe('别的');
  // No event at all at that time
  expect(await calendarApi.getEvent(series, D('2026-12-21T07:00:00Z'))).toBeNull();
});

test('a moved occurrence is found by its new start, not its old one', async () => {
  const cal = mockCalendar.addCalendar({ id: 'a' });
  const id = mockCalendar.addEvent({
    calendarId: cal,
    startDate: D('2026-12-16T07:00:00Z'),
    endDate: D('2026-12-16T08:00:00Z'),
    recurrenceRule: { frequency: 'weekly' },
  });
  await calendarApi.updateEvent(id, D('2026-12-23T07:00:00Z'), {
    start: D('2026-12-23T09:00:00Z'),
    end: D('2026-12-23T10:00:00Z'),
  });
  expect(await calendarApi.getEvent(id, D('2026-12-23T07:00:00Z'))).toBeNull();
  expect((await calendarApi.getEvent(id, D('2026-12-23T09:00:00Z')))?.snapshot.start).toEqual(D('2026-12-23T09:00:00Z'));
});

test('updateEvent refuses a recurring event without an occurrence start', async () => {
  const cal = mockCalendar.addCalendar({ id: 'a' });
  const id = mockCalendar.addEvent({ calendarId: cal, title: '周会', recurrenceRule: { frequency: 'weekly' } });
  await expect(calendarApi.updateEvent(id, null, { title: 'x' })).rejects.toThrow(/recurring/);
  expect(mockCalendar.getEvent(id)?.title).toBe('周会');
});

test('findEvents sees each occurrence of a recurring event', async () => {
  const cal = mockCalendar.addCalendar({ id: 'a' });
  mockCalendar.addEvent({
    calendarId: cal,
    startDate: D('2026-12-16T07:00:00Z'),
    endDate: D('2026-12-16T08:00:00Z'),
    recurrenceRule: { frequency: 'weekly' },
  });
  const found = await calendarApi.findEvents(D('2026-12-16T00:00:00Z'), D('2026-12-31T00:00:00Z'));
  expect(found.map((e) => e.start.toISOString())).toEqual(['2026-12-16T07:00:00.000Z', '2026-12-23T07:00:00.000Z', '2026-12-30T07:00:00.000Z']);
});
