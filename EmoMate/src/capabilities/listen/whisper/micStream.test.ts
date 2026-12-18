/* eslint-disable @typescript-eslint/no-require-imports */
const mockCalls: string[] = [];
let mockListener: ((b64: string) => void) | null = null;
jest.mock('@fugood/react-native-audio-pcm-stream', () => ({
  default: {
    init: () => mockCalls.push('init'),
    start: () => mockCalls.push('start'),
    stop: async () => {
      mockCalls.push('stop');
    },
    on: (_e: string, cb: (b64: string) => void) => {
      mockListener = cb;
      return {
        remove: () => {
          mockCalls.push('remove');
          if (mockListener === cb) mockListener = null;
        },
      };
    },
  },
}));

let mockRecordingGate: Promise<void> = Promise.resolve();
jest.mock('../../../utils/audioModeManager', () => ({
  audioModeManager: {
    setRecordingMode: async () => {
      await mockRecordingGate;
      mockCalls.push('recording');
    },
    setPlaybackMode: async () => {
      mockCalls.push('playback');
    },
  },
}));

import { startMic, stopMic } from './micStream';

describe('micStream', () => {
  beforeEach(async () => {
    mockRecordingGate = Promise.resolve();
    await stopMic();
    mockCalls.length = 0;
    mockListener = null;
  });

  it('runs start and stop one after another, so a quick stop -> start keeps the new stream', async () => {
    let open!: () => void;
    mockRecordingGate = new Promise<void>((r) => (open = r));
    const a: number[] = [];
    const b: number[] = [];
    const pA = startMic(() => a.push(1));
    const pStop = stopMic();
    const pB = startMic(() => b.push(1));
    open();
    await Promise.all([pA, pStop, pB]);
    expect(mockCalls).toEqual([
      'recording', 'init', 'start',
      'remove', 'stop', 'playback',
      'recording', 'init', 'start',
    ]);
    mockListener?.('AAAA');
    expect(a).toHaveLength(0);
    expect(b).toHaveLength(1);
  });

  it('stopping without a stream still restores playback mode', async () => {
    mockRecordingGate = Promise.resolve();
    await stopMic();
    expect(mockCalls).toEqual(['playback']);
  });
});
