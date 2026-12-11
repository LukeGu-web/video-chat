jest.mock('expo-audio', () => ({ setAudioModeAsync: jest.fn(async () => {}) }));

import { audioModeManager } from './audioModeManager';

const flush = () => new Promise<void>((r) => setTimeout(r, 0));

describe('audioModeManager.whenNotRecording', () => {
  beforeEach(() => jest.useRealTimers());

  it('resolves at once when the mic is not recording', async () => {
    await audioModeManager.setPlaybackMode();
    await expect(audioModeManager.whenNotRecording(1000)).resolves.toBe(true);
  });

  it('waits until recording stops (playback mode set by the speech recognizer)', async () => {
    await audioModeManager.setRecordingMode();
    let done = false;
    const p = audioModeManager.whenNotRecording(5000).then((v) => {
      done = true;
      return v;
    });
    await flush();
    expect(done).toBe(false);
    await audioModeManager.setPlaybackMode();
    await expect(p).resolves.toBe(true);
  });

  it('gives up after the timeout', async () => {
    jest.useFakeTimers();
    await audioModeManager.setRecordingMode();
    const p = audioModeManager.whenNotRecording(2000);
    jest.advanceTimersByTime(2000);
    await expect(p).resolves.toBe(false);
  });
});
