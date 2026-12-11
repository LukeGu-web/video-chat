// In-memory stand-in for expo-calendar, used automatically by Jest.
// Models: calendars (type, entity type, allowsModifications), events (attendees, organizer,
//   recurrenceRule, alarms), reminders, permissions, occurrence objects from getOccurrenceSync.
// Recurrence: listEvents expands {frequency: 'daily'|'weekly', interval?} rules into one object
//   per occurrence (same id, shifted dates). Not modelled: monthly/yearly, endDate/occurrence
//   limits, daysOfTheWeek, exceptions, detached instances, time zones, absolute alarms.
// Occurrence objects: update() is recorded and kept as a per-instance override (series untouched),
//   so a moved occurrence shows up at its new time; delete() records the deleted instance and
//   leaves the series intact (futureEvents: true is not supported and throws).
// getOccurrenceSync({instanceStartDate}) copies iOS (ExpoCalendarEvent.swift getOccurrence): the
//   series itself when its start equals the date, otherwise the first event in the SAME calendar
//   within 30 days whose CURRENT start equals the date, whatever its id; none → throws.
// Mirrors the named exports of the real module (ExpoCalendar, ExpoCalendarEvent,
// ExpoCalendarReminder, getCalendars, listEvents, permission requests).
// Tests seed and inspect state through `mockCalendar`.

export enum EntityTypes {
  EVENT = 'event',
  REMINDER = 'reminder',
}
export enum CalendarType {
  LOCAL = 'local',
  CALDAV = 'caldav',
  EXCHANGE = 'exchange',
  SUBSCRIBED = 'subscribed',
  BIRTHDAYS = 'birthdays',
  UNKNOWN = 'unknown',
}
export enum ReminderStatus {
  COMPLETED = 'completed',
  INCOMPLETE = 'incomplete',
}

type AlarmData = { relativeOffset?: number };
type AttendeeData = { name?: string; email?: string; isCurrentUser?: boolean };

interface CalendarRecord {
  id: string;
  title: string;
  color?: string;
  type: CalendarType;
  entityType: EntityTypes;
  allowsModifications: boolean;
}
interface EventRecord {
  id: string;
  calendarId: string;
  title: string;
  startDate: Date;
  endDate: Date;
  allDay: boolean;
  location: string | null;
  notes: string;
  alarms: AlarmData[];
  recurrenceRule: object | null;
  organizer?: { isCurrentUser: boolean; name?: string };
  attendees: AttendeeData[];
}
interface ReminderRecord {
  id: string;
  calendarId: string;
  title: string;
  dueDate?: Date;
  notes?: string;
  completed: boolean;
}

const state = {
  calendars: new Map<string, CalendarRecord>(),
  events: new Map<string, EventRecord>(),
  reminders: new Map<string, ReminderRecord>(),
  permissions: { event: true, reminder: true },
  defaultCalendarId: null as string | null,
  occurrenceDeletes: [] as { id: string; instanceStartDate: Date }[],
  occurrenceUpdates: [] as { id: string; instanceStartDate: Date; details: Record<string, unknown> }[],
  occurrenceRequests: [] as { id: string; instanceStartDate: unknown; futureEvents: unknown }[],
  /** Per-occurrence changes keyed by `${id}|${original start ms}` */
  occurrenceOverrides: new Map<string, Record<string, unknown>>(),
  nextId: 1,
};

const newId = (prefix: string) => `${prefix}-${state.nextId++}`;
const toDate = (d: Date | string) => (d instanceof Date ? d : new Date(d));
const asCalendarId = (c: string | { id: string }) => (typeof c === 'string' ? c : c.id);

export class ExpoCalendarAttendee {
  isCurrentUser?: boolean;
  name = '';
  email = '';
  constructor(data: AttendeeData) {
    Object.assign(this, data);
  }
}

export class ExpoCalendarEvent {
  id: string;
  calendarId: string;
  title: string;
  startDate: Date;
  endDate: Date;
  allDay: boolean;
  location: string | null;
  notes: string;
  alarms: AlarmData[];
  recurrenceRule: object | null;
  organizer?: { isCurrentUser: boolean; name?: string };
  // Set on objects returned by getOccurrenceSync: updates then only record an occurrence change
  // Mock-internal (not part of the real API): original instance start of an occurrence object
  occurrenceStart: Date | null = null;
  futureEvents = false;

  constructor(id: string) {
    const r = state.events.get(id);
    if (!r) throw new Error(`Event ${id} not found`);
    this.id = r.id;
    this.calendarId = r.calendarId;
    this.title = r.title;
    this.startDate = r.startDate;
    this.endDate = r.endDate;
    this.allDay = r.allDay;
    this.location = r.location;
    this.notes = r.notes;
    this.alarms = r.alarms.map((a) => ({ ...a }));
    this.recurrenceRule = r.recurrenceRule;
    this.organizer = r.organizer;
  }

  static async get(id: string): Promise<ExpoCalendarEvent> {
    return new ExpoCalendarEvent(id);
  }

  getOccurrenceSync(options?: { instanceStartDate?: Date | string; futureEvents?: boolean }): ExpoCalendarEvent {
    state.occurrenceRequests.push({
      id: this.id,
      instanceStartDate: options?.instanceStartDate,
      futureEvents: options?.futureEvents,
    });
    const futureEvents = options?.futureEvents ?? false;
    const record = state.events.get(this.id);
    if (!record) throw new Error(`Event ${this.id} not found`);
    const asOccurrence = (e: ExpoCalendarEvent) => {
      // Plain events found by the lookup are returned as themselves (iOS does the same)
      if (e.recurrenceRule && !e.occurrenceStart) e.occurrenceStart = e.startDate;
      e.futureEvents = futureEvents;
      return e;
    };
    // Without instanceStartDate (or when it equals the series start) the first instance is returned
    if (!options?.instanceStartDate || toDate(options.instanceStartDate).getTime() === record.startDate.getTime()) {
      return asOccurrence(occurrenceOf(record, record.startDate.getTime()));
    }
    const date = toDate(options.instanceStartDate);
    const candidates = listEventsSync([record.calendarId], date, new Date(date.getTime() + 2_592_000_000));
    const hit = candidates.find((e) => e.startDate.getTime() === date.getTime());
    if (!hit) throw new Error(`Occurrence at ${date.toISOString()} not found`);
    return asOccurrence(hit);
  }

  async getAttendees(): Promise<ExpoCalendarAttendee[]> {
    return (state.events.get(this.id)?.attendees ?? []).map((a) => new ExpoCalendarAttendee(a));
  }

  async update(details: Record<string, unknown>): Promise<void> {
    if (this.occurrenceStart) {
      state.occurrenceUpdates.push({ id: this.id, instanceStartDate: this.occurrenceStart, details });
      const key = overrideKey(this.id, this.occurrenceStart.getTime());
      state.occurrenceOverrides.set(key, { ...state.occurrenceOverrides.get(key), ...details });
      return;
    }
    const r = state.events.get(this.id);
    if (!r) throw new Error(`Event ${this.id} not found`);
    Object.assign(r, details);
  }

  async delete(): Promise<void> {
    if (this.occurrenceStart) {
      if (this.futureEvents) throw new Error('Mock: futureEvents delete is not supported');
      state.occurrenceDeletes.push({ id: this.id, instanceStartDate: this.occurrenceStart });
      return;
    }
    state.events.delete(this.id);
  }
}

export class ExpoCalendarReminder {
  id: string;
  calendarId: string;
  title: string;
  dueDate?: Date;
  notes?: string;
  completed: boolean;

  constructor(id: string) {
    const r = state.reminders.get(id);
    if (!r) throw new Error(`Reminder ${id} not found`);
    this.id = r.id;
    this.calendarId = r.calendarId;
    this.title = r.title;
    this.dueDate = r.dueDate;
    this.notes = r.notes;
    this.completed = r.completed;
  }

  static async get(id: string): Promise<ExpoCalendarReminder> {
    return new ExpoCalendarReminder(id);
  }

  async update(details: Record<string, unknown>): Promise<void> {
    const r = state.reminders.get(this.id);
    if (!r) throw new Error(`Reminder ${this.id} not found`);
    Object.assign(r, details);
  }

  async delete(): Promise<void> {
    state.reminders.delete(this.id);
  }
}

export class ExpoCalendar {
  id: string;
  title: string;
  color?: string;
  type: CalendarType;
  entityType: EntityTypes;
  allowsModifications: boolean;

  constructor(id: string) {
    const r = state.calendars.get(id);
    if (!r) throw new Error(`Calendar ${id} not found`);
    this.id = r.id;
    this.title = r.title;
    this.color = r.color;
    this.type = r.type;
    this.entityType = r.entityType;
    this.allowsModifications = r.allowsModifications;
  }

  static async get(id: string): Promise<ExpoCalendar> {
    return new ExpoCalendar(id);
  }

  async listEvents(start: Date | string, end: Date | string): Promise<ExpoCalendarEvent[]> {
    return listEvents([this.id], toDate(start), toDate(end));
  }

  async listReminders(
    start?: Date | string | null,
    end?: Date | string | null,
    status?: ReminderStatus | null
  ): Promise<ExpoCalendarReminder[]> {
    return [...state.reminders.values()]
      .filter((r) => r.calendarId === this.id)
      .filter((r) => status == null || (status === ReminderStatus.COMPLETED) === r.completed)
      .filter((r) => !r.dueDate || ((!start || r.dueDate >= toDate(start)) && (!end || r.dueDate <= toDate(end))))
      .map((r) => new ExpoCalendarReminder(r.id));
  }

  async createEvent(data: Partial<EventRecord>): Promise<ExpoCalendarEvent> {
    const id = mockCalendar.addEvent({ ...data, calendarId: this.id });
    return new ExpoCalendarEvent(id);
  }

  async createReminder(data: Partial<ReminderRecord>): Promise<ExpoCalendarReminder> {
    const id = mockCalendar.addReminder({ ...data, calendarId: this.id });
    return new ExpoCalendarReminder(id);
  }
}

export async function getCalendars(entityType: EntityTypes = EntityTypes.EVENT): Promise<ExpoCalendar[]> {
  if (!state.permissions[entityType]) throw new Error('Calendar permission not granted');
  return [...state.calendars.values()].filter((c) => c.entityType === entityType).map((c) => new ExpoCalendar(c.id));
}

export function getDefaultCalendarSync(): ExpoCalendar {
  if (!state.defaultCalendarId) throw new Error('No default calendar');
  return new ExpoCalendar(state.defaultCalendarId);
}

const overrideKey = (id: string, originalStart: number) => `${id}|${originalStart}`;

/** One instance of a recurring event (original start `t`), with its per-occurrence changes applied. */
function occurrenceOf(e: EventRecord, t: number): ExpoCalendarEvent {
  const occ = new ExpoCalendarEvent(e.id);
  const duration = e.endDate.getTime() - e.startDate.getTime();
  occ.startDate = new Date(t);
  occ.endDate = new Date(t + duration);
  const o = state.occurrenceOverrides.get(overrideKey(e.id, t));
  if (o) {
    const { startDate, endDate, ...rest } = o;
    Object.assign(occ, rest);
    if (startDate) occ.startDate = toDate(startDate as Date | string);
    if (endDate) occ.endDate = toDate(endDate as Date | string);
  }
  if (e.recurrenceRule) occ.occurrenceStart = new Date(t);
  return occ;
}

function listEventsSync(calendars: (string | { id: string })[], start: Date, end: Date): ExpoCalendarEvent[] {
  const ids = new Set(calendars.map(asCalendarId));
  const out: ExpoCalendarEvent[] = [];
  for (const e of state.events.values()) {
    if (!ids.has(e.calendarId)) continue;
    const rule = e.recurrenceRule as { frequency?: string; interval?: number } | null;
    const step =
      rule?.frequency === 'daily' ? 86_400_000 : rule?.frequency === 'weekly' ? 7 * 86_400_000 : 0;
    if (!rule || !step) {
      if (e.startDate < end && e.endDate > start) out.push(new ExpoCalendarEvent(e.id));
      continue;
    }
    const stride = step * Math.max(1, rule.interval ?? 1);
    // Look 30 days past the range so occurrences moved into it are still found
    const limit = end.getTime() + 2_592_000_000;
    let n = 0;
    for (let t = e.startDate.getTime(); t < limit && n < 1000; t += stride, n++) {
      const occ = occurrenceOf(e, t);
      if (occ.startDate < end && occ.endDate > start) out.push(occ);
    }
  }
  return out.sort((a, b) => (a.startDate as Date).getTime() - (b.startDate as Date).getTime());
}

export async function listEvents(
  calendars: (string | { id: string })[],
  start: Date,
  end: Date
): Promise<ExpoCalendarEvent[]> {
  return listEventsSync(calendars, start, end);
}

const permissionResponse = (granted: boolean) => ({
  status: granted ? 'granted' : 'denied',
  granted,
  canAskAgain: !granted,
  expires: 'never',
});

export async function requestCalendarPermissions() {
  return permissionResponse(state.permissions.event);
}
export async function requestRemindersPermissions() {
  return permissionResponse(state.permissions.reminder);
}
export const getCalendarPermissions = requestCalendarPermissions;
export const getRemindersPermissions = requestRemindersPermissions;

/** Test helpers: seed, inspect and reset the in-memory store. */
export const mockCalendar = {
  reset(): void {
    state.calendars.clear();
    state.events.clear();
    state.reminders.clear();
    state.permissions = { event: true, reminder: true };
    state.defaultCalendarId = null;
    state.occurrenceUpdates = [];
    state.occurrenceDeletes = [];
    state.occurrenceRequests = [];
    state.occurrenceOverrides.clear();
    state.nextId = 1;
  },
  setPermissions(p: Partial<{ event: boolean; reminder: boolean }>): void {
    state.permissions = { ...state.permissions, ...p };
  },
  addCalendar(c: Partial<CalendarRecord> & { isDefault?: boolean } = {}): string {
    const id = c.id ?? newId('cal');
    state.calendars.set(id, {
      id,
      title: c.title ?? 'Calendar',
      color: c.color,
      type: c.type ?? CalendarType.LOCAL,
      entityType: c.entityType ?? EntityTypes.EVENT,
      allowsModifications: c.allowsModifications ?? true,
    });
    if (c.isDefault) state.defaultCalendarId = id;
    return id;
  },
  addEvent(
    e: Partial<EventRecord> & { calendarId: string; attendees?: AttendeeData[] }
  ): string {
    const id = e.id ?? newId('evt');
    const startDate = e.startDate ? toDate(e.startDate) : new Date();
    state.events.set(id, {
      id,
      calendarId: e.calendarId,
      title: e.title ?? 'Event',
      startDate,
      endDate: e.endDate ? toDate(e.endDate) : new Date(startDate.getTime() + 3600_000),
      allDay: e.allDay ?? false,
      location: e.location ?? null,
      notes: e.notes ?? '',
      alarms: e.alarms ?? [],
      recurrenceRule: e.recurrenceRule ?? null,
      organizer: e.organizer,
      attendees: e.attendees ?? [],
    });
    return id;
  },
  addReminder(r: Partial<ReminderRecord> & { calendarId: string }): string {
    const id = r.id ?? newId('rem');
    state.reminders.set(id, {
      id,
      calendarId: r.calendarId,
      title: r.title ?? 'Reminder',
      dueDate: r.dueDate ? toDate(r.dueDate) : undefined,
      notes: r.notes,
      completed: r.completed ?? false,
    });
    return id;
  },
  getEvent: (id: string) => state.events.get(id),
  getReminder: (id: string) => state.reminders.get(id),
  eventCount: () => state.events.size,
  reminderCount: () => state.reminders.size,
  /** Updates made through an occurrence object (getOccurrenceSync), not applied to the series. */
  occurrenceUpdates: () => state.occurrenceUpdates,
  occurrenceDeletes: () => state.occurrenceDeletes,
  occurrenceRequests: () => state.occurrenceRequests,
};
