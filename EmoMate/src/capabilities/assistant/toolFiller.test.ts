import { toolFillerLine } from './toolFiller';

describe('toolFillerLine', () => {
  test('look keeps its own small talk', () => {
    expect(toolFillerLine(['look_at_camera'])).toBeNull();
    expect(toolFillerLine(['calendar_search', 'look_at_camera'])).toBeNull();
  });
  test('calendar tools say she checks the calendar', () => {
    expect(toolFillerLine(['calendar_search'])).toBe('我看看日历~');
    expect(toolFillerLine(['calendar_create', 'reminder_create'])).toBe('我看看日历~');
  });
  test('reminder tools only say she checks the reminders', () => {
    expect(toolFillerLine(['reminder_list'])).toBe('我看看提醒事项~');
  });
  test('anything else gets a neutral line', () => {
    expect(toolFillerLine(['something_else'])).toBe('稍等,我看一下~');
  });
});
