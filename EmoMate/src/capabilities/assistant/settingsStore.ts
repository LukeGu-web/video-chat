// Assistant settings (MMKV): default event calendar / reminder list and the calendars she has written to.
// Not exported from the assistant barrel: importing MMKV there would load it into unrelated suites.
import { create } from 'zustand';
import { createMMKV } from 'react-native-mmkv';
import { calendarApi } from './calendar/calendarApi';
import type { ToolContext } from './types';

const storage = createMMKV({ id: 'assistant-settings' });
const KEYS = {
  event: 'eventCalendarId',
  reminder: 'reminderListId',
  written: 'writtenCalendarIds',
} as const;

function loadWritten(): string[] {
  try {
    const raw = storage.getString(KEYS.written);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

interface AssistantSettingsState {
  eventCalendarId: string | null;
  reminderListId: string | null;
  /** Calendars she has created events in; together with the default these are the ones she may edit. */
  writtenCalendarIds: string[];
  setEventCalendar: (id: string) => void;
  setReminderList: (id: string) => void;
  addWrittenCalendar: (id: string) => void;
  isChosenCalendar: (id: string) => boolean;
  reset: () => void;
}

export const useAssistantSettings = create<AssistantSettingsState>()((set, get) => ({
  eventCalendarId: storage.getString(KEYS.event) ?? null,
  reminderListId: storage.getString(KEYS.reminder) ?? null,
  writtenCalendarIds: loadWritten(),
  setEventCalendar: (id) => {
    storage.set(KEYS.event, id);
    set({ eventCalendarId: id });
  },
  setReminderList: (id) => {
    storage.set(KEYS.reminder, id);
    set({ reminderListId: id });
  },
  addWrittenCalendar: (id) => {
    if (get().writtenCalendarIds.includes(id)) return;
    const writtenCalendarIds = [...get().writtenCalendarIds, id];
    storage.set(KEYS.written, JSON.stringify(writtenCalendarIds));
    set({ writtenCalendarIds });
  },
  isChosenCalendar: (id) => id === get().eventCalendarId || get().writtenCalendarIds.includes(id),
  reset: () => {
    storage.clearAll();
    set({ eventCalendarId: null, reminderListId: null, writtenCalendarIds: [] });
  },
}));

/**
 * Picks the calendar (or reminder list) to write to.
 * A requested name matches a writable title (case-insensitive, contains; an exact title wins);
 * no name → the stored default if still writable, else the picker card, whose choice is stored.
 */
export async function resolveWriteCalendar(
  entity: 'event' | 'reminder',
  requestedName: string | null,
  ctx: ToolContext
): Promise<{ id: string } | { error: string }> {
  const writable = await calendarApi.writableCalendars(entity);
  const noun = entity === 'event' ? '日历' : '提醒列表';
  const name = requestedName?.trim().toLowerCase() ?? '';
  if (name) {
    const exact = writable.find((c) => c.title.toLowerCase() === name);
    const match = exact ?? writable.find((c) => c.title.toLowerCase().includes(name));
    if (match) return { id: match.id };
    const titles = writable.map((c) => c.title).join('、') || '(没有)';
    return { error: `没有叫"${requestedName}"的可写${noun}。可以用的有:${titles}。` };
  }

  const state = useAssistantSettings.getState();
  const stored = entity === 'event' ? state.eventCalendarId : state.reminderListId;
  if (stored && writable.some((c) => c.id === stored)) return { id: stored };

  const picked = await ctx.pickCalendar(entity);
  if (!picked) return { error: `用户没有选默认${noun},这次没有写进去。` };
  if (entity === 'event') state.setEventCalendar(picked);
  else state.setReminderList(picked);
  return { id: picked };
}
