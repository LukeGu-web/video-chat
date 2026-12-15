// Filler line said once while assistant tools run and nothing was said before the call.
import { LOOK_TOOL_NAME } from '../vision/moments/lookTool';

const LINES = {
  zh: { calendar: '我看看日历~', draft: '我写一下~', email: '我看看邮件~', reminder: '我看看提醒事项~', other: '稍等,我看一下~' },
  en: {
    calendar: 'Let me check your calendar~',
    draft: 'Let me write that~',
    email: 'Let me check your mail~',
    reminder: 'Let me check your reminders~',
    other: 'One moment~',
  },
};

/** null = a look round: the visual small talk (looping) stays as it was */
export function toolFillerLine(names: string[], language: string = 'zh'): string | null {
  if (names.includes(LOOK_TOOL_NAME)) return null;
  const l = language === 'en' ? LINES.en : LINES.zh;
  if (names.some((n) => n.startsWith('calendar_'))) return l.calendar;
  if (names.some((n) => n.startsWith('email_draft_'))) return l.draft;
  if (names.some((n) => n.startsWith('email_'))) return l.email;
  if (names.some((n) => n.startsWith('reminder_'))) return l.reminder;
  return l.other;
}
