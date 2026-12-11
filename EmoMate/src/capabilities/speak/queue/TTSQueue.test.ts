jest.mock('../providers/FishAudioProvider', () => ({ FishAudioProvider: jest.fn() }));
jest.mock('../cache/AudioCache', () => ({ AudioCache: jest.fn() }));
jest.mock('../../../utils/fileSystemHelpers', () => ({ safeDeleteFile: jest.fn(async () => true) }));
jest.mock('../fishAudioAPI', () => ({ hasMeaningfulContent: (t: string) => /\S/.test(t) }));

import { TTSQueue } from './TTSQueue';

type PlayCallbacks = { onStart?: () => void; onEnd?: () => void; onError?: (e: Error) => void };

const flush = () => new Promise<void>((r) => setTimeout(r, 0));

// Fake provider: audio "a.mp3" fails the way FishAudioProvider does (onError from the
// player callback, onError again from its catch, then a rejected promise); others end normally.
function makeProvider(played: string[]) {
  return {
    synthesize: jest.fn(async (text: string) => ({ audioUri: `${text}.mp3` })),
    play: jest.fn(async (uri: string, cb?: PlayCallbacks) => {
      played.push(uri);
      cb?.onStart?.();
      if (uri === 'a.mp3') {
        const err = new Error('audio error code=4');
        cb?.onError?.(err);
        cb?.onError?.(err);
        throw err;
      }
      cb?.onEnd?.();
    }),
    stop: jest.fn(async () => {}),
  };
}

const cache = { get: jest.fn(async () => null), set: jest.fn(async () => {}) };

describe('TTSQueue playback errors', () => {
  it('a failed sentence is skipped once: later sentences still play', async () => {
    const played: string[] = [];
    const queue = new TTSQueue({ maxRetries: 0 }, makeProvider(played) as never, cache as never);

    await queue.enqueue('a');
    await flush();
    await flush();
    await queue.enqueue('b');
    await queue.enqueue('c');
    for (let i = 0; i < 10; i++) await flush();

    expect(played).toEqual(['a.mp3', 'b.mp3', 'c.mp3']);
  });
});
