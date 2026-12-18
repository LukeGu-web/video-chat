/**
 * 16 kHz mono PCM16 microphone stream in 100 ms chunks.
 * The native module sets PlayAndRecord + DefaultToSpeaker itself on start and leaves it on stop,
 * so audioModeManager is switched around it to keep its view right (TTS waits on whenNotRecording
 * and playback mode routes to the speaker at full volume).
 */
import { audioModeManager } from '../../../utils/audioModeManager';
import { base64ToBytes } from './pcm';
import { CHUNK_MS, SAMPLE_RATE } from './whisperConfig';

// The package's own typings declare another module name, so it is typed here
// eslint-disable-next-line @typescript-eslint/no-require-imports
const LiveAudioStream: {
  init: (options: {
    sampleRate: number;
    channels: number;
    bitsPerSample: number;
    bufferSize: number;
    wavFile: string;
  }) => void;
  start: () => void;
  stop: () => Promise<string> | void;
  on: (event: 'data', cb: (b64: string) => void) => { remove: () => void };
} = require('@fugood/react-native-audio-pcm-stream').default;

const CHUNK_BYTES = (SAMPLE_RATE * 2 * CHUNK_MS) / 1000;

let subscription: { remove: () => void } | null = null;

// Start and stop run strictly one after another: a quick stop -> start must not let the old
// start's stream or a late playback switch land on top of the new session
let queue: Promise<void> = Promise.resolve();
function serialized(op: () => Promise<void>): Promise<void> {
  const run = queue.then(op);
  queue = run.catch(() => {});
  return run;
}

export function startMic(onChunk: (bytes: Uint8Array) => void): Promise<void> {
  return serialized(async () => {
    if (subscription) {
      // A stream left running would feed the wrong session: replace it
      subscription.remove();
      subscription = null;
      await LiveAudioStream.stop();
    }
    await audioModeManager.setRecordingMode();
    LiveAudioStream.init({
      sampleRate: SAMPLE_RATE,
      channels: 1,
      bitsPerSample: 16,
      bufferSize: CHUNK_BYTES,
      wavFile: '',
    });
    subscription = LiveAudioStream.on('data', (b64) => onChunk(base64ToBytes(b64)));
    LiveAudioStream.start();
  });
}

export function stopMic(): Promise<void> {
  return serialized(async () => {
    if (subscription) {
      const sub = subscription;
      subscription = null;
      sub.remove();
      await LiveAudioStream.stop();
    }
    await audioModeManager.setPlaybackMode();
  });
}
