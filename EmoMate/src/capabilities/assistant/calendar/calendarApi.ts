// Thin wrapper over expo-calendar's object API (ExpoCalendar / ExpoCalendarEvent / ExpoCalendarReminder).
// Everything the assistant tools need goes through here so tests can use the root jest mock.
import * as Calendar from 'expo-calendar';
import type { EventFacts } from './editPolicy';

export interface EventFields {
  title: string;
  start: Date;
  end: Date;
  allDay: boolean;
  location: string | null;
  notes: string | null;
  alarms: { relativeOffset: number }[];
}
export type EventSnapshot = EventFields & {
  id: string;
  calendarId: string;
  calendarTitle: string;
  isRecurring: boolean;
};
export interface ReminderFields {
  title: string;
  due: Date | null;
  notes: string | null;
  completed: boolean;
}
export type ReminderSnapshot = ReminderFields & { id: string; listId: string; listTitle: string };
/** calendarChosen needs the settings, so the tools add it (see editPolicy). */
export type CalendarEventFacts = Omit<EventFacts, 'calendarChosen'>;

type Entity = 'event' | 'reminder';
const entityType = (e: Entity) => (e === 'event' ? Calendar.EntityTypes.EVENT : Calendar.EntityTypes.REMINDER);

const isWritable = (c: Calendar.ExpoCalendar) =>
  c.allowsModifications && c.type !== 'subscribed' && c.type !== 'birthdays';

const toDate = (d: string | Date | undefined | null): Date | null =>
  d == null ? null : d instanceof Date ? d : new Date(d);

function eventSnapshot(e: Calendar.ExpoCalendarEvent, calendarTitle: string): EventSnapshot {
  return {
    id: e.id,
    calendarId: e.calendarId,
    calendarTitle,
    title: e.title,
    start: toDate(e.startDate) as Date,
    end: toDate(e.endDate) as Date,
    allDay: e.allDay,
    location: e.location ?? null,
    notes: e.notes ? e.notes : null,
    // Only relative alarms are snapshotted (relative-only by design); absoluteDate alarms are dropped
    alarms: (e.alarms ?? [])
      .filter((a) => typeof a.relativeOffset === 'number')
      .map((a) => ({ relativeOffset: a.relativeOffset as number })),
    isRecurring: !!e.recurrenceRule,
  };
}

function reminderSnapshot(r: Calendar.ExpoCalendarReminder, listTitle: string): ReminderSnapshot {
  return {
    id: r.id ?? '',
    listId: r.calendarId ?? '',
    listTitle,
    title: r.title ?? '',
    due: toDate(r.dueDate),
    notes: r.notes ? r.notes : null,
    completed: !!r.completed,
  };
}

/**
 * The occurrence of `event` that currently starts at `start`, or null.
 * iOS getOccurrenceSync returns the first event in the same calendar starting at that time,
 * whatever its id (and throws when there is none), so the id and start are checked here:
 * a wrong start must never let an edit land on a different event.
 */
function occurrenceOf(event: Calendar.ExpoCalendarEvent, start: Date): Calendar.ExpoCalendarEvent | null {
  let occurrence: Calendar.ExpoCalendarEvent;
  try {
    occurrence = event.getOccurrenceSync({ instanceStartDate: start, futureEvents: false });
  } catch {
    return null;
  }
  const occStart = toDate(occurrence.startDate);
  return occurrence.id === event.id && occStart?.getTime() === start.getTime() ? occurrence : null;
}

async function calendarTitles(entity: Entity): Promise<Map<string, string>> {
  const cals = await Calendar.getCalendars(entityType(entity));
  return new Map(cals.map((c) => [c.id, c.title]));
}

export const calendarApi = {
  /** Current permission without prompting. */
  async hasAccess(entity: Entity): Promise<boolean> {
    try {
      const res =
        entity === 'event' ? await Calendar.getCalendarPermissions() : await Calendar.getRemindersPermissions();
      return res.granted;
    } catch {
      return false;
    }
  },

  async ensureAccess(entity: Entity): Promise<boolean> {
    try {
      const res =
        entity === 'event'
          ? await Calendar.requestCalendarPermissions()
          : await Calendar.requestRemindersPermissions();
      return res.granted;
    } catch {
      return false;
    }
  },

  async writableCalendars(entity: Entity): Promise<{ id: string; title: string; color?: string }[]> {
    const cals = await Calendar.getCalendars(entityType(entity));
    return cals.filter(isWritable).map((c) => ({ id: c.id, title: c.title, color: c.color }));
  },

  async findEvents(start: Date, end: Date): Promise<EventSnapshot[]> {
    const cals = await Calendar.getCalendars(Calendar.EntityTypes.EVENT);
    const titles = new Map(cals.map((c) => [c.id, c.title]));
    const events = await Calendar.listEvents(cals, start, end);
    return events.map((e) => eventSnapshot(e, titles.get(e.calendarId) ?? ''));
  },

  async getEvent(
    id: string,
    occurrenceStart: Date | null
  ): Promise<{ snapshot: EventSnapshot; facts: CalendarEventFacts } | null> {
    let event: Calendar.ExpoCalendarEvent;
    let calendar: Calendar.ExpoCalendar;
    try {
      event = await Calendar.ExpoCalendarEvent.get(id);
      calendar = await Calendar.ExpoCalendar.get(event.calendarId);
    } catch {
      return null;
    }
    const isRecurring = !!event.recurrenceRule;
    // The series carries attendees and organizer; the occurrence carries the instance times
    const attendees = await event.getAttendees();
    const target = isRecurring && occurrenceStart ? occurrenceOf(event, occurrenceStart) : event;
    if (!target) return null;
    return {
      snapshot: eventSnapshot(target, calendar.title),
      facts: {
        hasAttendees: attendees.length > 0,
        organizerIsMe: event.organizer ? event.organizer.isCurrentUser : null,
        calendarWritable: isWritable(calendar),
        isRecurring,
      },
    };
  },

  async createEvent(calendarId: string, fields: EventFields): Promise<string> {
    const calendar = await Calendar.ExpoCalendar.get(calendarId);
    // On create, null means "leave unset", so it maps to undefined; on update null must be
    // passed (location) or '' (notes, not nullable) to actually clear the stored value.
    const event = await calendar.createEvent({
      title: fields.title,
      startDate: fields.start,
      endDate: fields.end,
      allDay: fields.allDay,
      location: fields.location ?? undefined,
      notes: fields.notes ?? undefined,
      alarms: fields.alarms,
    });
    return event.id;
  },

  async updateEvent(id: string, occurrenceStart: Date | null, fields: Partial<EventFields>): Promise<void> {
    let event = await Calendar.ExpoCalendarEvent.get(id);
    if (event.recurrenceRule && !occurrenceStart) {
      throw new Error('Refusing to update a whole recurring series: occurrenceStart is required');
    }
    if (occurrenceStart && event.recurrenceRule) {
      const occurrence = occurrenceOf(event, occurrenceStart);
      if (!occurrence) throw new Error('No occurrence of this event starts at occurrenceStart');
      event = occurrence;
    }
    const details: Partial<Calendar.ModifiableEventProperties> = {};
    if (fields.title !== undefined) details.title = fields.title;
    if (fields.start !== undefined) details.startDate = fields.start;
    if (fields.end !== undefined) details.endDate = fields.end;
    if (fields.allDay !== undefined) details.allDay = fields.allDay;
    if (fields.location !== undefined) details.location = fields.location;
    // Clearing notes: empty string (the notes field is not nullable)
    if (fields.notes !== undefined) details.notes = fields.notes ?? '';
    if (fields.alarms !== undefined) details.alarms = fields.alarms;
    await event.update(details);
  },

  async deleteEvent(id: string): Promise<void> {
    const event = await Calendar.ExpoCalendarEvent.get(id);
    await event.delete();
  },

  async listReminders(includeCompleted: boolean, dueBefore: Date | null): Promise<ReminderSnapshot[]> {
    const lists = await Calendar.getCalendars(Calendar.EntityTypes.REMINDER);
    const status = includeCompleted ? null : Calendar.ReminderStatus.INCOMPLETE;
    const out: ReminderSnapshot[] = [];
    for (const list of lists) {
      const reminders = await list.listReminders(null, null, status);
      for (const r of reminders) {
        const snap = reminderSnapshot(r, list.title);
        if (dueBefore && (!snap.due || snap.due > dueBefore)) continue;
        out.push(snap);
      }
    }
    return out;
  },

  async getReminder(id: string): Promise<ReminderSnapshot | null> {
    try {
      const r = await Calendar.ExpoCalendarReminder.get(id);
      const titles = await calendarTitles('reminder');
      return reminderSnapshot(r, titles.get(r.calendarId ?? '') ?? '');
    } catch {
      return null;
    }
  },

  async createReminder(listId: string, fields: ReminderFields): Promise<string> {
    const list = await Calendar.ExpoCalendar.get(listId);
    const reminder = await list.createReminder({
      title: fields.title,
      dueDate: fields.due ?? undefined,
      notes: fields.notes ?? undefined,
      completed: fields.completed,
    });
    return reminder.id ?? '';
  },

  async setReminderCompleted(id: string, completed: boolean): Promise<void> {
    const r = await Calendar.ExpoCalendarReminder.get(id);
    await r.update({ completed });
  },

  async deleteReminder(id: string): Promise<void> {
    const r = await Calendar.ExpoCalendarReminder.get(id);
    await r.delete();
  },
};
