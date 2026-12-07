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

  it('hands a value that arrives after the timeout to onLate (e.g. to delete a temp file)', async () => {
    const onLate = jest.fn();
    const p = withTimeout(new Promise<string>((r) => setTimeout(() => r('late.jpg'), 5000)), 3000, onLate);
    jest.advanceTimersByTime(3000);
    await expect(p).resolves.toBeNull();
    jest.advanceTimersByTime(2000);
    await Promise.resolve();
    await Promise.resolve();
    expect(onLate).toHaveBeenCalledWith('late.jpg');
  });

  it('does not call onLate for a value in time', async () => {
    const onLate = jest.fn();
    const p = withTimeout(new Promise<string>((r) => setTimeout(() => r('ok'), 100)), 3000, onLate);
    jest.advanceTimersByTime(100);
    await expect(p).resolves.toBe('ok');
    jest.advanceTimersByTime(3000);
    expect(onLate).not.toHaveBeenCalled();
  });
});
