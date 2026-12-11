jest.mock('./debug', () => ({ debugLog: jest.fn() }));
import { createSmallTalkManager } from './smallTalk';

describe('SmallTalkManager one line', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  test('says the given line once and does not loop', async () => {
    const speak = jest.fn().mockResolvedValue(undefined);
    const m = createSmallTalkManager(speak, undefined, 'zh', { oneLine: '我看看日历~' });
    await m.start();
    jest.advanceTimersByTime(60_000);
    await Promise.resolve();
    expect(speak).toHaveBeenCalledTimes(1);
    expect(speak).toHaveBeenCalledWith('我看看日历~');
  });

  test('without a line it keeps talking through tiers', async () => {
    const speak = jest.fn().mockResolvedValue(undefined);
    const m = createSmallTalkManager(speak);
    await m.start();
    jest.advanceTimersByTime(10_000);
    await Promise.resolve();
    expect(speak.mock.calls.length).toBeGreaterThan(1);
    m.stop();
  });
});
