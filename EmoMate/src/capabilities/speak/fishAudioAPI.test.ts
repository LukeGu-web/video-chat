// A stalled Fish Audio connection must not hold a reply: no headers in 3 s → the
// other HTTP client (its own connection) takes over, and stays preferred.
jest.mock('expo-file-system', () => ({
  Paths: { document: 'doc' },
  File: jest.fn().mockImplementation(() => ({ uri: 'file://x.mp3', create: jest.fn(), write: jest.fn() })),
}));
jest.mock('expo/fetch', () => ({ fetch: jest.fn() }));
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

import { fetch as expoFetch } from 'expo/fetch';
import { reportKeyRejected } from '../apiKeys/keyRejection';
import {
  synthesizeWithFishAudio,
  resetFishClientForTests,
  FISH_HEADERS_TIMEOUT_MS,
  FISH_REQUEST_TIMEOUT_MS,
} from './fishAudioAPI';

const fetchMock = expoFetch as unknown as jest.Mock;
const audio = new Uint8Array([1, 2, 3]).buffer;

/** XHR double: 'stall' never answers, 'ok' answers right away, 'status:N' answers with N */
let xhrBehavior: string;
let xhrCount = 0;
class FakeXHR {
  readyState = 0;
  status = 0;
  response: ArrayBuffer | null = null;
  timeout = 0;
  onreadystatechange: (() => void) | null = null;
  onload: (() => void) | null = null;
  onabort: (() => void) | null = null;
  ontimeout: (() => void) | null = null;
  onerror: (() => void) | null = null;
  open() {}
  setRequestHeader() {}
  abort() {
    this.onabort?.();
  }
  send() {
    xhrCount++;
    if (xhrBehavior === 'stall') return;
    this.status = xhrBehavior.startsWith('status:') ? Number(xhrBehavior.slice(7)) : 200;
    this.response = this.status === 200 ? audio : new TextEncoder().encode('bad key').buffer;
    this.readyState = 4;
    this.onreadystatechange?.();
    this.onload?.();
  }
}

const fetchOk = () =>
  fetchMock.mockImplementation(async () => ({ status: 200, arrayBuffer: async () => audio }));
const fetchStall = () =>
  fetchMock.mockImplementation(
    (_url: string, init: { signal: AbortSignal }) =>
      new Promise((_res, reject) => init.signal.addEventListener('abort', () => reject(new Error('aborted'))))
  );

describe('synthesizeWithFishAudio', () => {
  const realXHR = global.XMLHttpRequest;
  beforeEach(() => {
    jest.useFakeTimers();
    (global as any).XMLHttpRequest = FakeXHR;
    resetFishClientForTests();
    fetchMock.mockReset();
    xhrCount = 0;
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    global.XMLHttpRequest = realXHR;
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('uses XHR while it answers', async () => {
    xhrBehavior = 'ok';
    await expect(synthesizeWithFishAudio('你好')).resolves.toEqual({ audioUri: 'file://x.mp3', duration: undefined });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('switches to expo/fetch when XHR gets no headers in time, and keeps using it', async () => {
    xhrBehavior = 'stall';
    fetchOk();
    const p = synthesizeWithFishAudio('你好');
    await jest.advanceTimersByTimeAsync(FISH_HEADERS_TIMEOUT_MS);
    await expect(p).resolves.toMatchObject({ audioUri: 'file://x.mp3' });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await synthesizeWithFishAudio('再见');
    expect(xhrCount).toBe(1); // the second request went straight to fetch
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('goes back to XHR when expo/fetch stalls', async () => {
    xhrBehavior = 'stall';
    fetchOk();
    const p1 = synthesizeWithFishAudio('一');
    await jest.advanceTimersByTimeAsync(FISH_HEADERS_TIMEOUT_MS);
    await p1;

    fetchStall();
    xhrBehavior = 'ok';
    const p2 = synthesizeWithFishAudio('二');
    await jest.advanceTimersByTimeAsync(FISH_HEADERS_TIMEOUT_MS);
    await expect(p2).resolves.toMatchObject({ audioUri: 'file://x.mp3' });
    expect(xhrCount).toBe(2);
  });

  it('fails when both clients stall, so TTSQueue can retry', async () => {
    xhrBehavior = 'stall';
    fetchStall();
    const p = synthesizeWithFishAudio('你好');
    const assertion = expect(p).rejects.toThrow(/no response headers/);
    await jest.advanceTimersByTimeAsync(FISH_HEADERS_TIMEOUT_MS * 2);
    await assertion;
  });

  it('caps a slow body with the total timeout', async () => {
    // fetch answers headers at once but the body never finishes
    fetchMock.mockImplementation(async (_url: string, init: { signal: AbortSignal }) => ({
      status: 200,
      arrayBuffer: () =>
        new Promise((_res, reject) => init.signal.addEventListener('abort', () => reject(new Error('aborted')))),
    }));
    xhrBehavior = 'stall'; // XHR stalls, so fetch runs
    const warm = synthesizeWithFishAudio('一');
    await jest.advanceTimersByTimeAsync(FISH_HEADERS_TIMEOUT_MS);
    const warmAssertion = expect(warm).rejects.toThrow(/timed out/);
    await jest.advanceTimersByTimeAsync(FISH_REQUEST_TIMEOUT_MS);
    await warmAssertion;
  });

  it('does not switch clients on an HTTP error', async () => {
    xhrBehavior = 'status:401';
    await expect(synthesizeWithFishAudio('你好')).rejects.toThrow(/401/);
    expect(reportKeyRejected).toHaveBeenCalledWith('fish');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
