import { createCaptureGate } from './captureGate';

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}
const flush = () => new Promise((r) => setImmediate(r));

describe('captureGate', () => {
  it('a silent photo runs when no user photo is pending', async () => {
    const gate = createCaptureGate();
    await expect(gate.runSilent(async () => 'tmp.jpg')).resolves.toEqual({ dropped: false, value: 'tmp.jpg' });
  });

  it('a silent photo that has not started is dropped while a user photo is pending', async () => {
    const gate = createCaptureGate();
    const user = deferred<string>();
    const userRun = gate.runUser(() => user.promise);
    expect(gate.isUserCapturePending()).toBe(true);
    const silent = jest.fn(async () => 'silent.jpg');
    await expect(gate.runSilent(silent)).resolves.toEqual({ dropped: true });
    expect(silent).not.toHaveBeenCalled();
    user.resolve('user.jpg');
    await expect(userRun).resolves.toBe('user.jpg');
    expect(gate.isUserCapturePending()).toBe(false);
  });

  it('a user photo waits for a silent photo in progress, then runs (not fails)', async () => {
    const gate = createCaptureGate();
    const silent = deferred<string>();
    const silentRun = gate.runSilent(() => silent.promise);
    const user = jest.fn(async () => 'user.jpg');
    const userRun = gate.runUser(user);
    await flush();
    expect(user).not.toHaveBeenCalled();
    silent.resolve('silent.jpg');
    await expect(silentRun).resolves.toEqual({ dropped: false, value: 'silent.jpg' });
    await expect(userRun).resolves.toBe('user.jpg');
    expect(user).toHaveBeenCalledTimes(1);
  });

  it('a failing silent photo does not stop the user photo', async () => {
    const gate = createCaptureGate();
    const silentRun = gate.runSilent(() => Promise.reject(new Error('camera busy')));
    const userRun = gate.runUser(async () => 'user.jpg');
    await expect(silentRun).rejects.toThrow('camera busy');
    await expect(userRun).resolves.toBe('user.jpg');
  });

  it('pending ends even when the user photo fails', async () => {
    const gate = createCaptureGate();
    await expect(gate.runUser(() => Promise.reject(new Error('x')))).rejects.toThrow('x');
    expect(gate.isUserCapturePending()).toBe(false);
  });

  it('silent photos queue behind each other, and the later one is dropped if a user photo came meanwhile', async () => {
    const gate = createCaptureGate();
    const first = deferred<string>();
    const firstRun = gate.runSilent(() => first.promise);
    const second = jest.fn(async () => 'second.jpg');
    const secondRun = gate.runSilent(second);
    const userRun = gate.runUser(async () => 'user.jpg');
    first.resolve('first.jpg');
    await expect(firstRun).resolves.toEqual({ dropped: false, value: 'first.jpg' });
    await expect(userRun).resolves.toBe('user.jpg');
    await expect(secondRun).resolves.toEqual({ dropped: true });
    expect(second).not.toHaveBeenCalled();
  });
});
