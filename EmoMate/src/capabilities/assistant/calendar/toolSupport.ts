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

export const PRIVATE_COUNT_NOTE = '有别人在场,具体内容不给你,只能说数量';
export const privateDone = (verb: '建' | '改' | '删') =>
  `已经${verb}好了。有别人在场,只说办好了,不要念标题、时间和地点。`;

export const ok = (text: string, work?: ToolRunResult['work']): ToolRunResult => ({
  content: [{ type: 'text', text }],
  ...(work ? { work } : {}),
});
export const fail = (text: string): ToolRunResult => ({ isError: true, content: [{ type: 'text', text }] });

export const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);
export const nullableString = (description: string) => ({ type: ['string', 'null'], description });
