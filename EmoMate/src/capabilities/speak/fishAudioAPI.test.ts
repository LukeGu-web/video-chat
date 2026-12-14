// A stalled Fish Audio request must fail (so TTSQueue retries) instead of hanging the reply.
jest.mock('expo-file-system', () => ({
  Paths: { document: 'doc' },
  File: jest.fn().mockImplementation(() => ({ uri: 'file://x.mp3', create: jest.fn(), write: jest.fn() })),
}));
jest.mock('../../utils/fileSystemHelpers', () => ({ safeDeleteFile: jest.fn() }));
jest.mock('../apiKeys/keyRejection', () => ({ reportKeyRejected: jest.fn() }));
jest.mock('../../constants/ai', () => ({
  getFishAudioApiKey: () => 'key',
  FISH_AUDIO_CONFIG: {
    baseURL: 'https://api.fish.audio/v1',
    version: 's3-pro',
    voices: { lanlan: 'voice' },
    settings: { format: 'mp3', latency: 'balanced', normalize: true, repetition_penalty: 1.2, prosody: { volume: 0, normalize_loudness: true } },
    emotionalSettings: { gentle: { temperature: 0.7, top_p: 0.7, prosody: { speed: 1 } } },
  },
}));

import { synthesizeWithFishAudio, FISH_REQUEST_TIMEOUT_MS } from './fishAudioAPI';

class StalledXHR {
  static last: StalledXHR;
  timeout = 0;
  ontimeout: (() => void) | null = null;
  constructor() {
    StalledXHR.last = this;
  }
  open() {}
  setRequestHeader() {}
  send() {} // never answers
}

describe('synthesizeWithFishAudio', () => {
  const realXHR = global.XMLHttpRequest;
  beforeEach(() => {
    (global as any).XMLHttpRequest = StalledXHR;
  });
  afterEach(() => {
    global.XMLHttpRequest = realXHR;
  });

  it('sets a request timeout and rejects when it fires', async () => {
    const p = synthesizeWithFishAudio('你好');
    expect(StalledXHR.last.timeout).toBe(FISH_REQUEST_TIMEOUT_MS);
    StalledXHR.last.ontimeout?.();
    await expect(p).rejects.toThrow(/timed out/);
  });
});
