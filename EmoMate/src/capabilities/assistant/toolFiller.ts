// Filler line said once while assistant tools run and nothing was said before the call.
import { LOOK_TOOL_NAME } from '../vision/moments/lookTool';

/** null = a look round: the visual small talk (looping) stays as it was */
export function toolFillerLine(names: string[]): string | null {
  if (names.includes(LOOK_TOOL_NAME)) return null;
  if (names.some((n) => n.startsWith('calendar_'))) return '我看看日历~';
  if (names.some((n) => n.startsWith('email_draft_'))) return '我写一下~';
  if (names.some((n) => n.startsWith('email_'))) return '我看看邮件~';
  if (names.some((n) => n.startsWith('reminder_'))) return '我看看提醒事项~';
  return '稍等,我看一下~';
}
