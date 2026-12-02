import { withTimeout } from './withTimeout';

describe('withTimeout', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('resolves with the value when the promise is fast enough', async () => {
    const p = withTimeout(new Promise<string>((r) => setTimeout(() => r('ok'), 100)), 3000);
    jest.advanceTimersByTime(100);
    await expect(p).resolves.toBe('ok');
  });

  // Review Focus 2: a stuck camera must not block the conversation
  it('resolves with null when the promise never settles', async () => {
    const p = withTimeout(new Promise<string>(() => {}), 3000);
    jest.advanceTimersByTime(3000);
    await expect(p).resolves.toBeNull();
  });

  it('resolves with null when the promise rejects', async () => {
    await expect(withTimeout(Promise.reject(new Error('camera busy')), 3000)).resolves.toBeNull();
  });
});
