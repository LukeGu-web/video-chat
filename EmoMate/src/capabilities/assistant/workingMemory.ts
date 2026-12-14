/** Assistant working memory: what she just did for the user. Last 30 minutes, at most 10, in memory only. */

export interface WorkEntry {
  at: number;
  line: string;
  /** Same fact without personal details, used when others are in view */
  privateLine: string;
}

export const WORK_MS = 30 * 60_000;
export const WORK_MAX = 10;

export function selectWorkEntries(entries: WorkEntry[], now: number): WorkEntry[] {
  return entries.filter((e) => now - e.at <= WORK_MS).slice(-WORK_MAX);
}

export function addWorkEntry(entries: WorkEntry[], e: WorkEntry, now: number): WorkEntry[] {
  // The same search run again replaces the older line instead of filling the list
  return selectWorkEntries([...entries.filter((x) => x.line !== e.line), e], now);
}

const pad = (n: number) => String(n).padStart(2, '0');

export function formatWorkSection(entries: WorkEntry[], canShare: boolean): string | undefined {
  if (entries.length === 0) return undefined;
  const lines = entries.map((e) => {
    const d = new Date(e.at);
    return `- ${pad(d.getHours())}:${pad(d.getMinutes())} ${canShare ? e.line : e.privateLine}`;
  });
  return `## 刚才帮用户做过的事\n这是 app 记下的、工具真正做成的事。聊天记录里只有你说出口的话,看不到工具调用:做没做以这里为准,这里有的就是做了,不要说没做。\n${lines.join('\n')}`;
}
