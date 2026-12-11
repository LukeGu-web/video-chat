// Time parsing and formatting for assistant calendar tools.

const WITH_OFFSET = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Accepts only ISO 8601 with a Z or ±hh:mm offset; a date-only string
 * (YYYY-MM-DD, local midnight) is allowed for all-day items. Anything else is null.
 */
export function parseToolTime(s: unknown): Date | null {
  if (typeof s !== 'string') return null;
  const dateOnly = DATE_ONLY.exec(s);
  if (dateOnly) {
    const [y, m, d] = [Number(dateOnly[1]), Number(dateOnly[2]), Number(dateOnly[3])];
    const date = new Date(y, m - 1, d);
    // Reject overflowed dates such as 2026-02-30
    return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d ? date : null;
  }
  const m = WITH_OFFSET.exec(s);
  if (!m) return null;
  const [y, mo, d, h, mi] = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5])];
  if (mo < 1 || mo > 12 || d < 1 || h > 23 || mi > 59 || Number(m[6] ?? 0) > 59) return null;
  // Reject days beyond the real month length (Date would roll them forward)
  if (d > new Date(Date.UTC(y, mo, 0)).getUTCDate()) return null;
  const date = new Date(s);
  return Number.isNaN(date.getTime()) ? null : date;
}

const WEEKDAYS: Record<string, string> = {
  Mon: '一',
  Tue: '二',
  Wed: '三',
  Thu: '四',
  Fri: '五',
  Sat: '六',
  Sun: '日',
};

function parts(date: Date, timeZone: string) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      month: 'numeric',
      day: 'numeric',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(date)
      .map((x) => [x.type, x.value])
  );
  return {
    day: `${Number(p.month)}月${Number(p.day)}日 周${WEEKDAYS[p.weekday] ?? ''}`,
    time: `${p.hour}:${p.minute}`,
  };
}

export function formatEventTime(start: Date, end: Date, allDay: boolean, timeZone: string): string {
  const s = parts(start, timeZone);
  if (allDay) return `${s.day} 全天`;
  const e = parts(end, timeZone);
  if (e.day === s.day) return `${s.day} ${s.time}–${e.time}`;
  return `${s.day} ${s.time}–${e.day} ${e.time}`;
}

/** A single point in time, like "12月16日 周三 18:00". */
export function formatDueTime(due: Date, timeZone: string): string {
  const p = parts(due, timeZone);
  return `${p.day} ${p.time}`;
}

/** The device's IANA time zone (what times shown to the model are formatted in). */
export function deviceTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}
