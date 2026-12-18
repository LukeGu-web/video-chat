import { createWhisperSession, type WhisperSessionDeps } from './whisperSession';
import { pcmDurationMs } from './pcm';
import type { SessionReport } from '../speechSessionTracker';

const CHUNK = 3200; // 100 ms

interface Harness {
  deps: WhisperSessionDeps;
  reports: SessionReport[];
  starts: number;
  /** Speech in the room until this time (ms since the test started) */
  speechUntil: number;
  /** Segments returned for the whole-utterance trim (calls over 1 s of audio) */
  trimSegments: { t0: number; t1: number }[];
  transcribe: jest.Mock;
  stopMic: jest.Mock;
  /** Every chunk handler the session registered, newest last */
  handlers: ((b: Uint8Array) => void)[];
  /** Audio lengths passed to transcribe */
  transcribedMs: number[];
  session: ReturnType<typeof createWhisperSession>;
}

let t0 = 0;

function setup(over: Partial<WhisperSessionDeps> = {}): Harness {
  const h = {
    reports: [] as SessionReport[],
    starts: 0,
    speechUntil: 0,
    trimSegments: [{ t0: 0, t1: 100 }],
    handlers: [] as ((b: Uint8Array) => void)[],
    transcribedMs: [] as number[],
  } as unknown as Harness;
  let micTimer: ReturnType<typeof setInterval> | null = null;
  h.stopMic = jest.fn(async () => {
    if (micTimer) clearInterval(micTimer);
    micTimer = null;
  });
  h.transcribe = jest.fn(async (pcm: Uint8Array) => {
    h.transcribedMs.push(pcmDurationMs(pcm));
    return '用 GitHub 看看';
  });
  h.deps = {
    startMic: async (onChunk) => {
      h.handlers.push(onChunk);
      micTimer = setInterval(() => onChunk(new Uint8Array(CHUNK)), 100);
    },
    stopMic: h.stopMic,
    detectSpeech: async (pcm) => {
      const ms = pcmDurationMs(pcm);
      if (ms > 1000) return h.trimSegments;
      return Date.now() - t0 < h.speechUntil ? [{ t0: 0, t1: Math.round(ms / 10) }] : [];
    },
    transcribe: h.transcribe,
    checkPermission: async () => true,
    promptAndLanguage: () => ({ prompt: '聊天时常说到 GitHub。', language: 'zh' }),
    now: () => Date.now(),
    setInterval: (fn, ms) => setInterval(fn, ms),
    clearInterval: (handle) => clearInterval(handle as ReturnType<typeof setInterval>),
    log: () => {},
    ...over,
  };
  h.session = createWhisperSession(h.deps, {
    onStart: () => {
      h.starts += 1;
    },
    onEnd: (r) => h.reports.push(r),
  });
  return h;
}

const advance = (ms: number) => jest.advanceTimersByTimeAsync(ms);

describe('createWhisperSession', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    t0 = Date.now();
  });
  afterEach(() => jest.useRealTimers());

  it('ends after speech then silence', async () => {
    const h = setup();
    h.speechUntil = 1500;
    h.session.start();
    await advance(1400);
    expect(h.reports).toHaveLength(0);
    await advance(2000);
    expect(h.starts).toBe(1);
    expect(h.reports).toHaveLength(1);
    expect(h.reports[0]).toMatchObject({ transcript: '用 GitHub 看看', fatalError: false, errorCode: null });
    expect(h.reports[0].durationMs).toBeGreaterThan(0);
    expect(h.stopMic).toHaveBeenCalledTimes(1);
  });

  it('no speech keeps running', async () => {
    const h = setup();
    h.session.start();
    await advance(5000);
    expect(h.reports).toHaveLength(0);
    expect(h.stopMic).not.toHaveBeenCalled();
  });

  it('max length still transcribes', async () => {
    const h = setup();
    h.speechUntil = 31000;
    h.session.start();
    await advance(29000);
    expect(h.reports).toHaveLength(0);
    await advance(2000);
    expect(h.reports).toHaveLength(1);
    expect(h.reports[0].transcript).toBe('用 GitHub 看看');
  });

  it('VAD-empty trim gives empty transcript', async () => {
    const h = setup();
    h.speechUntil = 1500;
    h.trimSegments = [];
    h.session.start();
    await advance(3500);
    expect(h.reports).toHaveLength(1);
    expect(h.reports[0]).toMatchObject({ transcript: '', errorCode: null, fatalError: false });
    expect(h.transcribe).not.toHaveBeenCalled();
  });

  it('trims the utterance with padding before transcribing', async () => {
    const h = setup();
    h.speechUntil = 1500;
    h.trimSegments = [{ t0: 50, t1: 100 }]; // 500..1000 ms
    h.session.start();
    await advance(3500);
    expect(h.transcribedMs).toEqual([900]); // 300..1200 ms
  });

  it('hallucination dropped', async () => {
    const h = setup({ transcribe: jest.fn(async () => '欢迎订阅我们的频道!') });
    h.speechUntil = 1500;
    h.session.start();
    await advance(3500);
    expect(h.reports).toHaveLength(1);
    expect(h.reports[0].transcript).toBe('');
    expect(h.reports[0].errorCode).toBeNull();
  });

  it('transcription error reports whisper-failed', async () => {
    const h = setup({ transcribe: jest.fn(async () => Promise.reject(new Error('boom'))) });
    h.speechUntil = 1500;
    h.session.start();
    await advance(3500);
    expect(h.reports).toHaveLength(1);
    expect(h.reports[0]).toMatchObject({ transcript: '', errorCode: 'whisper-failed', fatalError: false });
  });

  it('mic error reports mic-failed', async () => {
    const h = setup({ startMic: async () => Promise.reject(new Error('mic')) });
    h.session.start();
    await advance(100);
    expect(h.reports).toHaveLength(1);
    expect(h.reports[0]).toMatchObject({ transcript: '', errorCode: 'mic-failed', fatalError: false });
    expect(h.stopMic).toHaveBeenCalled();
  });

  it('stop during capture stops the mic and restores playback', async () => {
    const h = setup();
    h.speechUntil = 10000;
    h.session.start();
    await advance(1000);
    h.session.stop();
    await advance(10);
    expect(h.stopMic).toHaveBeenCalledTimes(1);
    expect(h.reports).toHaveLength(1);
    expect(h.reports[0].transcript).toBe('');
    expect(h.transcribe).not.toHaveBeenCalled();
    await advance(5000);
    expect(h.reports).toHaveLength(1);
  });

  it('stop during transcription publishes once, without the sentence', async () => {
    let finishTranscribe: (t: string) => void = () => {};
    const transcribe = jest.fn(() => new Promise<string>((r) => (finishTranscribe = r)));
    const h = setup({ transcribe });
    h.speechUntil = 1500;
    h.session.start();
    await advance(3500);
    expect(transcribe).toHaveBeenCalledTimes(1);
    h.session.stop();
    await advance(10);
    expect(h.reports).toHaveLength(0);
    finishTranscribe('你好');
    await advance(10);
    expect(h.reports).toHaveLength(1);
    // Muted or the menu opened meanwhile: the sentence is not sent
    expect(h.reports[0]).toMatchObject({ transcript: '', errorCode: null });
  });

  it('a start during transcription begins a new session right after the report', async () => {
    let finishTranscribe: (t: string) => void = () => {};
    const transcribe = jest.fn(() => new Promise<string>((r) => (finishTranscribe = r)));
    const h = setup({ transcribe });
    h.speechUntil = 1500;
    h.session.start();
    await advance(3500);
    h.session.stop();
    h.session.start();
    await advance(10);
    expect(h.starts).toBe(1);
    finishTranscribe('你好');
    await advance(10);
    expect(h.reports).toHaveLength(1);
    expect(h.reports[0].transcript).toBe('');
    expect(h.starts).toBe(2);
    expect(h.handlers).toHaveLength(2);
  });

  it('a stop after a start during transcription cancels the queued start', async () => {
    let finishTranscribe: (t: string) => void = () => {};
    const transcribe = jest.fn(() => new Promise<string>((r) => (finishTranscribe = r)));
    const h = setup({ transcribe });
    h.speechUntil = 1500;
    h.session.start();
    await advance(3500);
    h.session.stop();
    h.session.start();
    h.session.stop();
    finishTranscribe('你好');
    await advance(10);
    expect(h.reports).toHaveLength(1);
    expect(h.starts).toBe(1);
    expect(h.handlers).toHaveLength(1);
  });

  it('never sends Whisper more than its 30 s window', async () => {
    const h = setup();
    h.speechUntil = 31000;
    h.trimSegments = [{ t0: 0, t1: 3300 }]; // speech over the whole buffer, pre-roll included
    h.session.start();
    await advance(31000);
    expect(h.reports).toHaveLength(1);
    expect(h.transcribedMs[0]).toBeLessThanOrEqual(30000);
  });

  it('a VAD call of the old session never overlaps the next session', async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    let releaseFirst: (() => void) | null = null;
    const h = setup({
      detectSpeech: async () => {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        if (!releaseFirst) await new Promise<void>((r) => (releaseFirst = r));
        inFlight -= 1;
        return [];
      },
    });
    h.session.start();
    await advance(350); // first tick hangs in VAD
    h.session.stop();
    h.session.start();
    await advance(1000);
    releaseFirst!();
    await advance(1000);
    expect(maxInFlight).toBe(1);
  });

  it('ignores chunks after stop', async () => {
    const h = setup();
    h.trimSegments = [{ t0: 0, t1: 100000 }]; // whole buffer goes to transcribe
    h.session.start();
    await advance(500);
    const stale = h.handlers[0];
    h.session.stop();
    await advance(10);
    // A late chunk from the first session, full of "speech"
    for (let i = 0; i < 50; i++) stale(new Uint8Array(CHUNK));
    h.speechUntil = Date.now() - t0 + 1000;
    h.session.start();
    await advance(3500);
    expect(h.reports).toHaveLength(2);
    // Second session: ~1 s of speech + silence, pre-roll bounded; the 5 s of stale audio is not in it
    expect(h.transcribedMs).toHaveLength(1);
    expect(h.transcribedMs[0]).toBeLessThan(3500);
  });

  it('stop while checking the mic permission never opens the mic', async () => {
    let grant: (ok: boolean) => void = () => {};
    const startMic = jest.fn(async () => {});
    const h = setup({ checkPermission: () => new Promise<boolean>((r) => (grant = r)), startMic });
    h.session.start();
    h.session.stop();
    grant(true);
    await advance(1000);
    expect(startMic).not.toHaveBeenCalled();
    expect(h.reports).toHaveLength(1);
    expect(h.reports[0]).toMatchObject({ transcript: '', fatalError: false });
  });

  it('a denied mic permission reports a fatal session', async () => {
    const startMic = jest.fn(async () => {});
    const h = setup({ checkPermission: async () => false, startMic });
    h.session.start();
    await advance(10);
    expect(startMic).not.toHaveBeenCalled();
    expect(h.reports).toEqual([{ transcript: '', fatalError: true, durationMs: 0, errorCode: null }]);
  });

  it('a stale mic start does not stop the next session', async () => {
    const starts: (() => void)[] = [];
    const startMic = jest.fn(() => new Promise<void>((r) => starts.push(r)));
    const h = setup({ startMic });
    h.session.start();
    await advance(1);
    h.session.stop();
    h.session.start();
    await advance(1);
    starts.forEach((r) => r());
    await advance(1);
    // Only the stop() call; the first session's late start does not stop the mic again
    expect(h.stopMic).toHaveBeenCalledTimes(1);
    expect(h.starts).toBe(1);
  });

  it('passes prompt and language', async () => {
    const h = setup({ promptAndLanguage: () => ({ prompt: 'I often talk about GitHub.', language: 'en' }) });
    h.speechUntil = 1500;
    h.trimSegments = [{ t0: 0, t1: 100 }];
    h.session.start();
    await advance(3500);
    expect(h.transcribe).toHaveBeenCalledWith(expect.any(Uint8Array), {
      prompt: 'I often talk about GitHub.',
      language: 'en',
    });
  });
});
