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

describe('toolFillerLine email', () => {
  test('search and read say she checks the mail', () => {
    expect(toolFillerLine(['email_search'])).toBe('我看看邮件~');
    expect(toolFillerLine(['email_read'])).toBe('我看看邮件~');
  });
  test('draft tools say she writes', () => {
    expect(toolFillerLine(['email_draft_reply'])).toBe('我写一下~');
    expect(toolFillerLine(['email_draft_new'])).toBe('我写一下~');
  });
});

describe('toolFillerLine in an English chat', () => {
  test('lines are English', () => {
    expect(toolFillerLine(['calendar_search'], 'en')).toBe('Let me check your calendar~');
    expect(toolFillerLine(['email_search'], 'en')).toBe('Let me check your mail~');
    expect(toolFillerLine(['email_draft_new'], 'en')).toBe('Let me write that~');
    expect(toolFillerLine(['reminder_list'], 'en')).toBe('Let me check your reminders~');
    expect(toolFillerLine(['something_else'], 'en')).toBe('One moment~');
    expect(toolFillerLine(['look_at_camera'], 'en')).toBeNull();
  });
});
