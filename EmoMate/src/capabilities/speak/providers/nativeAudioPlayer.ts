// src/capabilities/speak/providers/nativeAudioPlayer.ts
//
// One app-wide native audio player for TTS (expo-audio). Like the WebView player it
// replaces, only one sound plays at a time: a new playback interrupts the current one
// (its onError fires), and stop() releases it silently.

import { createAudioPlayer } from 'expo-audio';

/** Playback that has not started by then counts as failed */
export const START_TIMEOUT_MS = 5000;
/** Extra time after the known duration before a missing end event is assumed */
const END_GRACE_MS = 5000;
/** Upper bound when the duration is unknown */
const MAX_PLAYBACK_MS = 60000;

export interface PlaybackCallbacks {
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (error: Error) => void;
}

type Outcome = { kind: 'end' } | { kind: 'error'; error: Error } | { kind: 'stopped' };

let current: { finish: (outcome: Outcome) => void } | null = null;

/** Plays a local audio file; resolves on end or stop, rejects on error or interruption */
export function playAudioFile(uri: string, callbacks: PlaybackCallbacks = {}): Promise<void> {
  current?.finish({ kind: 'error', error: new Error('playback interrupted by another playback') });

  return new Promise<void>((resolve, reject) => {
    const player = createAudioPlayer(uri);
    let started = false;
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const setTimer = (ms: number, outcome: () => Outcome) => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => finish(outcome()), ms);
    };

    const finish = (outcome: Outcome) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      sub.remove();
      try {
        player.pause();
      } catch {
        // already released
      }
      player.remove();
      if (current === entry) current = null;

      if (outcome.kind === 'end') {
        callbacks.onEnd?.();
        resolve();
      } else if (outcome.kind === 'error') {
        callbacks.onError?.(outcome.error);
        reject(outcome.error);
      } else {
        resolve();
      }
    };
    const entry = { finish };

    const sub = player.addListener('playbackStatusUpdate', (status) => {
      if (settled) return;
      if (status.didJustFinish) {
        finish({ kind: 'end' });
        return;
      }
      if (status.playing && !started) {
        started = true;
        callbacks.onStart?.();
        const ms = status.duration > 0 ? status.duration * 1000 + END_GRACE_MS : MAX_PLAYBACK_MS;
        setTimer(ms, () => ({ kind: 'end' }));
      }
    });

    current = entry;
    setTimer(START_TIMEOUT_MS, () => ({
      kind: 'error',
      error: new Error(`audio playback did not start within ${START_TIMEOUT_MS} ms`),
    }));
    player.play();
  });
}

/** Stops the current playback, if any; its promise resolves without callbacks */
export function stopAudioPlayback(): void {
  current?.finish({ kind: 'stopped' });
}
