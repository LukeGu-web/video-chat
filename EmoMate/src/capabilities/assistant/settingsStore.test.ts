const mockData = new Map<string, string>();
jest.mock('react-native-mmkv', () => ({
  createMMKV: () => ({
    getString: (k: string) => mockData.get(k),
    set: (k: string, v: string) => void mockData.set(k, v),
    remove: (k: string) => void mockData.delete(k),
    clearAll: () => mockData.clear(),
  }),
}));

import type { ToolContext } from './types';

type MockCalendar = typeof import('../../../__mocks__/expo-calendar').mockCalendar;
// Set by loadStore: isolateModules gives the store its own expo-calendar mock instance
let mockCalendar: MockCalendar;

function loadStore() {
  let m: typeof import('./settingsStore');
  jest.isolateModules(() => {
    m = require('./settingsStore');
    mockCalendar = (require('expo-calendar') as { mockCalendar: MockCalendar }).mockCalendar;
  });
  return m!;
}

const ctxWith = (picked: string | null) =>
  ({ pickCalendar: jest.fn().mockResolvedValue(picked) }) as unknown as ToolContext;

beforeEach(() => mockData.clear());

test('settings persist across reloads and reset clears them', () => {
  const a = loadStore();
  a.useAssistantSettings.getState().setEventCalendar('cal-1');
  a.useAssistantSettings.getState().setReminderList('list-1');
  a.useAssistantSettings.getState().addWrittenCalendar('cal-2');
  const b = loadStore().useAssistantSettings.getState();
  expect(b.eventCalendarId).toBe('cal-1');
  expect(b.reminderListId).toBe('list-1');
  expect(b.writtenCalendarIds).toEqual(['cal-2']);
  expect(b.isChosenCalendar('cal-1')).toBe(true);
  expect(b.isChosenCalendar('cal-2')).toBe(true);
  expect(b.isChosenCalendar('cal-3')).toBe(false);
  b.reset();
  const c = loadStore().useAssistantSettings.getState();
  expect(c.eventCalendarId).toBeNull();
  expect(c.writtenCalendarIds).toEqual([]);
});

test('addWrittenCalendar does not duplicate ids', () => {
  const s = loadStore().useAssistantSettings;
  s.getState().addWrittenCalendar('x');
  s.getState().addWrittenCalendar('x');
  expect(s.getState().writtenCalendarIds).toEqual(['x']);
});

test('resolveWriteCalendar: name match, default, pick and dismissal', async () => {
  const m = loadStore();
  mockCalendar.addCalendar({ id: 'cal-personal', title: '个人' });
  mockCalendar.addCalendar({ id: 'cal-work', title: 'Work 工作' });
  mockCalendar.addCalendar({ id: 'cal-ro', title: '工作(只读)', allowsModifications: false });

  expect(await m.resolveWriteCalendar('event', '工作', ctxWith(null))).toEqual({ id: 'cal-work' });
  expect(await m.resolveWriteCalendar('event', 'work', ctxWith(null))).toEqual({ id: 'cal-work' });
  expect(await m.resolveWriteCalendar('event', '旅行', ctxWith(null))).toEqual({
    error: expect.stringContaining('个人'),
  });

  // Dismissed card: nothing stored
  expect(await m.resolveWriteCalendar('event', null, ctxWith(null))).toEqual({ error: expect.any(String) });
  expect(m.useAssistantSettings.getState().eventCalendarId).toBeNull();

  const ctx = ctxWith('cal-personal');
  expect(await m.resolveWriteCalendar('event', null, ctx)).toEqual({ id: 'cal-personal' });
  expect(m.useAssistantSettings.getState().eventCalendarId).toBe('cal-personal');
  // Second time uses the stored default without asking
  const ctx2 = ctxWith('cal-work');
  expect(await m.resolveWriteCalendar('event', null, ctx2)).toEqual({ id: 'cal-personal' });
  expect(ctx2.pickCalendar).not.toHaveBeenCalled();
});

test('a stored default that is no longer writable asks again', async () => {
  const m = loadStore();
  mockCalendar.addCalendar({ id: 'cal-personal', title: '个人' });
  m.useAssistantSettings.getState().setEventCalendar('cal-gone');
  const ctx = ctxWith('cal-personal');
  expect(await m.resolveWriteCalendar('event', null, ctx)).toEqual({ id: 'cal-personal' });
  expect(ctx.pickCalendar).toHaveBeenCalledWith('event');
});
