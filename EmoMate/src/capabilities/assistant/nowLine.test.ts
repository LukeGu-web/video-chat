import { formatNowLine } from './nowLine';

describe('formatNowLine', () => {
  test('formats date, weekday, time and zone', () => {
    // 2026-12-16 07:05 UTC = 15:05 in Shanghai, a Wednesday
    expect(formatNowLine(new Date('2026-12-16T07:05:00Z'), 'Asia/Shanghai')).toBe(
      '现在是 2026年12月16日 星期三 15:05(时区 Asia/Shanghai)。换算"明天""下周三"这类说法以这里为准。'
    );
  });
  test('pads minutes and handles Sunday', () => {
    expect(formatNowLine(new Date('2026-12-20T01:00:00Z'), 'UTC')).toContain('2026年12月20日 星期日 01:00');
  });
});
