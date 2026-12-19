type Listener = (status: Record<string, unknown>) => void;

class MockPlayer {
  listeners: Listener[] = [];
  played = false;
  removed = false;
  paused = false;
  constructor(public uri: string) {}
  addListener(_event: string, fn: Listener) {
    this.listeners.push(fn);
    return { remove: () => (this.listeners = this.listeners.filter((l) => l !== fn)) };
  }
  play() {
    this.played = true;
  }
  pause() {
    this.paused = true;
  }
  remove() {
    this.removed = true;
  }
  emit(status: Record<string, unknown>) {
    this.listeners.forEach((l) => l(status));
  }
}

const mockPlayers: MockPlayer[] = [];
jest.mock('expo-audio', () => ({
  createAudioPlayer: (uri: string) => {
    const p = new MockPlayer(uri);
    mockPlayers.push(p);
    return p;
  },
}));

import { playAudioFile, stopAudioPlayback, START_TIMEOUT_MS } from './nativeAudioPlayer';

const flush = () => new Promise((r) => setImmediate(r));

beforeEach(() => {
  mockPlayers.length = 0;
  jest.useRealTimers();
});

describe('nativeAudioPlayer', () => {
  it('reports start once and resolves with onEnd when playback finishes', async () => {
    const onStart = jest.fn();
    const onEnd = jest.fn();
    const done = playAudioFile('a.mp3', { onStart, onEnd });
    const p = mockPlayers[0];
    expect(p.played).toBe(true);
    p.emit({ playing: true, didJustFinish: false, duration: 2 });
    p.emit({ playing: true, didJustFinish: false, duration: 2 });
    p.emit({ playing: false, didJustFinish: true, duration: 2 });
    await done;
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(p.removed).toBe(true);
  });

  it('stop releases the player and resolves without callbacks', async () => {
    const onEnd = jest.fn();
    const onError = jest.fn();
    const done = playAudioFile('a.mp3', { onEnd, onError });
    mockPlayers[0].emit({ playing: true, didJustFinish: false });
    stopAudioPlayback();
    await done;
    expect(mockPlayers[0].removed).toBe(true);
    expect(onEnd).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
    // A late finish event from the released player changes nothing
    mockPlayers[0].emit({ playing: false, didJustFinish: true });
    expect(onEnd).not.toHaveBeenCalled();
  });

  it('a new playback interrupts the current one with an error', async () => {
    const firstError = jest.fn();
    const first = playAudioFile('a.mp3', { onError: firstError });
    const second = playAudioFile('b.mp3', {});
    await expect(first).rejects.toThrow('interrupted');
    expect(firstError).toHaveBeenCalledTimes(1);
    expect(mockPlayers[0].removed).toBe(true);
    expect(mockPlayers[1].removed).toBe(false);
    mockPlayers[1].emit({ playing: false, didJustFinish: true });
    await second;
  });

  it('fails when playback never starts', async () => {
    jest.useFakeTimers();
    const onError = jest.fn();
    const done = playAudioFile('bad.mp3', { onError });
    jest.advanceTimersByTime(START_TIMEOUT_MS + 1);
    await expect(done).rejects.toThrow('did not start');
    expect(onError).toHaveBeenCalledTimes(1);
    expect(mockPlayers[0].removed).toBe(true);
  });

  it('finishes on its own when the end event never comes', async () => {
    jest.useFakeTimers();
    const onEnd = jest.fn();
    const done = playAudioFile('a.mp3', { onEnd });
    mockPlayers[0].emit({ playing: true, didJustFinish: false, duration: 3 });
    jest.advanceTimersByTime(3000 + 5000 + 1);
    await done;
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('stop with nothing playing is harmless', async () => {
    stopAudioPlayback();
    await flush();
    expect(mockPlayers.length).toBe(0);
  });
});
