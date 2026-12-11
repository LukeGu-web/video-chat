/** The "current date and time" line of the frame block (resolves "tomorrow", "next Wednesday"). */

const WEEKDAY_ZH: Record<string, string> = {
  Mon: '星期一',
  Tue: '星期二',
  Wed: '星期三',
  Thu: '星期四',
  Fri: '星期五',
  Sat: '星期六',
  Sun: '星期日',
};

export function formatNowLine(now: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const get = (type: string): string => parts.find((p) => p.type === type)?.value ?? '';
  const weekday = WEEKDAY_ZH[get('weekday')] ?? get('weekday');
  const hour = get('hour').padStart(2, '0');
  const minute = get('minute').padStart(2, '0');
  return `现在是 ${get('year')}年${get('month')}月${get('day')}日 ${weekday} ${hour}:${minute}(时区 ${timeZone})。换算"明天""下周三"这类说法以这里为准。`;
}
