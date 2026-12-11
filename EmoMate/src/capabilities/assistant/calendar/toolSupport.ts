// Helpers shared by the calendar and reminder tools.
import type { ToolRunResult } from '../types';

// The MMKV-backed stores are required lazily: the registry (and so the assistant barrel) imports
// the tool files, and loading MMKV at import time breaks every Jest suite that touches the barrel.
export const settings = () =>
  (require('../settingsStore') as typeof import('../settingsStore')).useAssistantSettings.getState();
export const resolveWriteCalendar = (...a: Parameters<typeof import('../settingsStore').resolveWriteCalendar>) =>
  (require('../settingsStore') as typeof import('../settingsStore')).resolveWriteCalendar(...a);
export const recordAction = (...a: Parameters<typeof import('../actionLogStore').recordAction>) =>
  (require('../actionLogStore') as typeof import('../actionLogStore')).recordAction(...a);

/** Id of the record written last, for the draft card's undo button */
export const lastActionId = (): string =>
  (require('../actionLogStore') as typeof import('../actionLogStore')).useActionLogStore.getState().lastAction?.id ?? '';

// Withheld when any face in view is not matched to the user: another person, or the user
// before being recognized again (turned away, left and came back). Give her the real reason
// so she does not invent one ("别人发来的", "不在你的日历里").
export const PRIVATE_REASON =
  '画面里有你认不出的脸(可能是别人,也可能是用户自己还没被认出来)。要说原因就照这个说;用户说只有自己一个人,就请用户正对镜头再问一次。不要说成是日历本身的原因';
export const PRIVATE_COUNT_NOTE = `具体内容不给你,只能说数量。${PRIVATE_REASON}。`;
export const privateDone = (verb: '建' | '改' | '删') =>
  `已经${verb}好了。只说办好了,不要念标题、时间和地点。${PRIVATE_REASON}。`;
export const PRIVATE_REMINDER_DONE = `已经办好了。只说办好了,不要念标题和时间。${PRIVATE_REASON}。`;

export const ok = (text: string, work?: ToolRunResult['work']): ToolRunResult => ({
  content: [{ type: 'text', text }],
  ...(work ? { work } : {}),
});
export const fail = (text: string): ToolRunResult => ({ isError: true, content: [{ type: 'text', text }] });

export const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);
export const nullableString = (description: string) => ({ type: ['string', 'null'], description });
