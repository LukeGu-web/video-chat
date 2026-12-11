import * as Calendar from 'expo-calendar';
import { executeUndo } from './undoExecutor';

const { mockCalendar } = Calendar as unknown as {
  mockCalendar: typeof import('../../../../__mocks__/expo-calendar').mockCalendar;
};

const fields = {
  title: 'Old title',
  start: '2026-12-16T10:00:00.000Z',
  end: '2026-12-16T11:00:00.000Z',
  allDay: false,
  location: null,
  notes: null,
  alarms: [],
};

describe('executeUndo', () => {
  let calId: string;
  beforeEach(() => {
    mockCalendar.reset();
    calId = mockCalendar.addCalendar({
      title: 'Home',
      color: '#fff',
      type: Calendar.CalendarType.LOCAL,
      entityType: Calendar.EntityTypes.EVENT,
      allowsModifications: true,
      isDefault: true,
    });
  });

  test('deleteEvent removes the event', async () => {
    const id = mockCalendar.addEvent({
      calendarId: calId,
      title: 'x',
      startDate: new Date('2026-12-16T10:00:00Z'),
      endDate: new Date('2026-12-16T11:00:00Z'),
    });
    await executeUndo({ op: 'deleteEvent', id });
    expect(mockCalendar.eventCount()).toBe(0);
  });

  test('deleteEvent throws when the event is gone', async () => {
    await expect(executeUndo({ op: 'deleteEvent', id: 'nope' })).rejects.toThrow();
  });

  test('restoreEvent writes the old fields back', async () => {
    const id = mockCalendar.addEvent({
      calendarId: calId,
      title: 'New title',
      startDate: new Date('2026-12-17T10:00:00Z'),
      endDate: new Date('2026-12-17T11:00:00Z'),
    });
    await executeUndo({ op: 'restoreEvent', id, occurrenceStart: null, fields });
    const e = mockCalendar.getEvent(id)!;
    expect(e.title).toBe('Old title');
    expect(new Date(e.startDate).toISOString()).toBe(fields.start);
  });

  test('restoreEvent passes occurrenceStart through for recurring events', async () => {
    const id = mockCalendar.addEvent({
      calendarId: calId,
      title: 'Weekly',
      startDate: new Date('2026-12-09T10:00:00Z'),
      endDate: new Date('2026-12-09T11:00:00Z'),
      recurrenceRule: { frequency: 'weekly', interval: 1 },
    });
    await executeUndo({ op: 'restoreEvent', id, occurrenceStart: '2026-12-16T10:00:00.000Z', fields });
    expect(mockCalendar.occurrenceRequests()).toHaveLength(1);
    expect(mockCalendar.occurrenceUpdates()).toHaveLength(1);
    const details = mockCalendar.occurrenceUpdates()[0].details;
    expect(details.title).toBe('Old title');
    expect(new Date(details.startDate as Date).toISOString()).toBe(fields.start);
    expect(new Date(details.endDate as Date).toISOString()).toBe(fields.end);
  });

  test('recreateEvent returns the new id', async () => {
    const id = await executeUndo({ op: 'recreateEvent', calendarId: calId, fields });
    expect(typeof id).toBe('string');
    expect(mockCalendar.getEvent(id as string)!.title).toBe('Old title');
  });

  test('restoreEvent rejects when the event is gone', async () => {
    await expect(
      executeUndo({ op: 'restoreEvent', id: 'nope', occurrenceStart: null, fields })
    ).rejects.toThrow();
  });

  describe('reminders', () => {
    let listId: string;
    beforeEach(() => {
      listId = mockCalendar.addCalendar({
        title: 'Reminders',
        color: '#fff',
        type: Calendar.CalendarType.LOCAL,
        entityType: Calendar.EntityTypes.REMINDER,
        allowsModifications: true,
        isDefault: true,
      });
    });

    test('deleteReminder removes the reminder', async () => {
      const id = mockCalendar.addReminder({ calendarId: listId, title: 'r' });
      await executeUndo({ op: 'deleteReminder', id });
      expect(mockCalendar.reminderCount()).toBe(0);
    });

    test('uncompleteReminder marks it incomplete', async () => {
      const id = mockCalendar.addReminder({ calendarId: listId, title: 'r', completed: true });
      await executeUndo({ op: 'uncompleteReminder', id });
      expect(mockCalendar.getReminder(id)!.completed).toBe(false);
    });

    test('recreateReminder returns the new id with the old fields', async () => {
      const due = '2026-12-20T09:00:00.000Z';
      const id = await executeUndo({
        op: 'recreateReminder',
        listId,
        fields: { title: 'Back', due, notes: 'n', completed: false },
      });
      const r = mockCalendar.getReminder(id as string)!;
      expect(r.title).toBe('Back');
      expect(new Date(r.dueDate as Date).toISOString()).toBe(due);
    });
  });
});
