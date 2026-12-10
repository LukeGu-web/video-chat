import { formatEventTime, parseToolTime } from './times';

test('parseToolTime rejects strings without an offset', () => {
  expect(parseToolTime('2026-12-16 15:00')).toBeNull();
  expect(parseToolTime('2026-12-16T15:00:00')).toBeNull();
  expect(parseToolTime('下周三')).toBeNull();
  expect(parseToolTime(undefined)).toBeNull();
  expect(parseToolTime(42)).toBeNull();
  expect(parseToolTime('2026-12-16T15:00:00+08:00')?.toISOString()).toBe('2026-12-16T07:00:00.000Z');
  expect(parseToolTime('2026-12-16T07:00:00Z')?.toISOString()).toBe('2026-12-16T07:00:00.000Z');
  expect(parseToolTime('2026-12-16T15:00+08:00')?.toISOString()).toBe('2026-12-16T07:00:00.000Z');
});

test('parseToolTime accepts a date-only string as local midnight and rejects bad dates', () => {
  const d = parseToolTime('2026-12-16');
  expect(d && [d.getFullYear(), d.getMonth(), d.getDate(), d.getHours()]).toEqual([2026, 11, 16, 0]);
  expect(parseToolTime('2026-02-30')).toBeNull();
  expect(parseToolTime('2026-13-01T10:00:00Z')).toBeNull();
  expect(parseToolTime('2026-02-30T10:00:00+08:00')).toBeNull();
  expect(parseToolTime('2026-04-31T10:00:00Z')).toBeNull();
  expect(parseToolTime('2026-04-30T24:00:00Z')).toBeNull();
  expect(parseToolTime('2026-04-30T10:60:00Z')).toBeNull();
});

test('formatEventTime all-day and timed', () => {
  // 2026-12-16 is a Wednesday
  const start = new Date('2026-12-16T07:00:00Z');
  const end = new Date('2026-12-16T08:00:00Z');
  expect(formatEventTime(start, end, false, 'Asia/Shanghai')).toBe('12月16日 周三 15:00–16:00');
  expect(formatEventTime(start, end, true, 'Asia/Shanghai')).toBe('12月16日 周三 全天');
  expect(formatEventTime(new Date('2026-12-15T16:00:00Z'), new Date('2026-12-16T16:00:00Z'), true, 'Asia/Shanghai')).toBe(
    '12月16日 周三 全天'
  );
});

test('formatEventTime shows the end date when the event crosses midnight', () => {
  expect(
    formatEventTime(new Date('2026-12-16T15:00:00Z'), new Date('2026-12-16T18:00:00Z'), false, 'Asia/Shanghai')
  ).toBe('12月16日 周三 23:00–12月17日 周四 02:00');
});
