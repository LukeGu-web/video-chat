/**
 * One Whisper recognition session, kept apart from React and native code (dependencies are
 * injected) so it can be tested: mic capture, Silero VAD end-of-speech detection, VAD trim,
 * transcription and the hallucination guard. Reports exactly once per started session.
 */
import type { SupportedLanguage } from '../../../utils/languageDetection';
import type { SessionReport } from '../speechSessionTracker';
import { isLikelyHallucination } from './hallucinations';
import { concatBytes, pcmDurationMs, slicePcmMs, tailOfChunksMs } from './pcm';
import { initialVadEndpointerState, stepVadEndpointer, summarizeWindow } from './vadEndpointer';
import {
  MAX_UTTERANCE_MS,
  MIC_FAILED,
  PRE_ROLL_MS,
  TRIM_PAD_MS,
  VAD_STEP_MS,
  VAD_WINDOW_MS,
  WHISPER_FAILED,
} from './whisperConfig';

export interface WhisperSessionDeps {
  startMic(onChunk: (b: Uint8Array) => void): Promise<void>;
  /** Mic calls are serialized by the implementation: a stop always runs after an earlier start */
  stopMic(): Promise<void>;
  /** Microphone permission; false ends the session as fatal */
  checkPermission(): Promise<boolean>;
  detectSpeech(pcm: Uint8Array): Promise<{ t0: number; t1: number }[]>;
  transcribe(pcm: Uint8Array, opts: { prompt: string; language: SupportedLanguage }): Promise<string>;
  promptAndLanguage(): { prompt: string; language: SupportedLanguage };
  now(): number;
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(h: unknown): void;
  log(line: string): void;
}

export interface WhisperSessionCallbacks {
  onStart(): void;
  onEnd(r: SessionReport): void;
}

type Phase = 'idle' | 'starting' | 'capturing' | 'finishing';

/** Before speech starts, keep the VAD window plus the pre-roll: start is detected up to a window late */
const KEEP_BEFORE_SPEECH_MS = VAD_WINDOW_MS + PRE_ROLL_MS;

/** VAD segment times are in 10 ms units */
const SEGMENT_UNIT_MS = 10;

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function createWhisperSession(deps: WhisperSessionDeps, cb: WhisperSessionCallbacks) {
  let phase: Phase = 'idle';
  // Bumped on every start and stop, so chunks and VAD results of an old session are dropped
  let generation = 0;
  let chunks: Uint8Array[] = [];
  let bufferedMs = 0;
  let endpointer = initialVadEndpointerState;
  let timer: unknown = null;
  let tickRunning = false;
  let startedAt: number | null = null;
  let promptOpts: { prompt: string; language: SupportedLanguage } = { prompt: '', language: 'zh' };
  // While finishing: a stop drops the sentence, a start waits for the report
  let stopWhileFinishing = false;
  let startWhileFinishing = false;

  const durationMs = () => (startedAt === null ? 0 : deps.now() - startedAt);

  const stopTimer = () => {
    if (timer !== null) deps.clearInterval(timer);
    timer = null;
  };

  const report = (transcript: string, errorCode: string | null) => {
    // Stopped while transcribing (muted, menu opened, she started talking): the sentence is not sent
    const dropped = stopWhileFinishing && transcript !== '';
    const r: SessionReport = { transcript: dropped ? '' : transcript, fatalError: false, durationMs: durationMs(), errorCode };
    if (dropped) deps.log('stopped while transcribing: sentence dropped');
    const restart = startWhileFinishing;
    phase = 'idle';
    startedAt = null;
    chunks = [];
    bufferedMs = 0;
    stopWhileFinishing = false;
    startWhileFinishing = false;
    cb.onEnd(r);
    if (restart) session.start();
  };

  const dropOldAudio = () => {
    while (chunks.length > 1 && bufferedMs - pcmDurationMs(chunks[0]) >= KEEP_BEFORE_SPEECH_MS) {
      bufferedMs -= pcmDurationMs(chunks[0]);
      chunks.shift();
    }
  };

  const finish = async (gen: number, reason: string) => {
    phase = 'finishing';
    stopTimer();
    const endAt = deps.now();
    await deps.stopMic().catch((e) => deps.log(`stopMic failed: ${errorText(e)}`));
    const pcm = concatBytes(chunks);
    chunks = [];
    try {
      const t0 = deps.now();
      const segments = await deps.detectSpeech(pcm);
      const trimMs = deps.now() - t0;
      if (segments.length === 0) {
        deps.log(`${reason}: VAD trim found no speech (${trimMs} ms)`);
        if (gen === generation) report('', null);
        return;
      }
      const start = Math.max(0, segments[0].t0 * SEGMENT_UNIT_MS - TRIM_PAD_MS);
      // Pre-roll and padding can push a max-length utterance past Whisper's 30 s window
      const end = Math.min(segments[segments.length - 1].t1 * SEGMENT_UNIT_MS + TRIM_PAD_MS, start + MAX_UTTERANCE_MS);
      const speech = slicePcmMs(pcm, start, end);
      const t1 = deps.now();
      const text = await deps.transcribe(speech, promptOpts);
      const transcribeMs = deps.now() - t1;
      const dropped = isLikelyHallucination(text);
      deps.log(
        `${reason}: audio ${Math.round(pcmDurationMs(pcm))} ms, speech ${Math.round(pcmDurationMs(speech))} ms, ` +
          `trim ${trimMs} ms, transcribe ${transcribeMs} ms, end→text ${deps.now() - endAt} ms, ` +
          `lang ${promptOpts.language}, prompt ${promptOpts.prompt.length} chars` +
          (dropped ? `, guard dropped "${text}"` : ''),
      );
      if (gen === generation) report(dropped ? '' : text, null);
    } catch (e) {
      deps.log(`${reason}: whisper failed: ${errorText(e)}`);
      if (gen === generation) report('', WHISPER_FAILED);
    }
  };

  const tick = async (gen: number) => {
    if (tickRunning || phase !== 'capturing' || gen !== generation) return;
    tickRunning = true;
    try {
      const window = tailOfChunksMs(chunks, VAD_WINDOW_MS);
      const windowMs = pcmDurationMs(window);
      if (windowMs === 0) return;
      const segments = await deps.detectSpeech(window);
      if (phase !== 'capturing' || gen !== generation) return;
      const step = stepVadEndpointer(endpointer, summarizeWindow(segments, windowMs), deps.now());
      endpointer = step.state;
      if (step.event === 'speech-start') deps.log('speech started');
      if (step.event === 'end' || step.event === 'max-length') {
        void finish(gen, step.event);
        return;
      }
      if (!endpointer.speechStarted) dropOldAudio();
    } catch (e) {
      if (phase === 'capturing' && gen === generation) {
        deps.log(`VAD failed: ${errorText(e)}`);
        phase = 'finishing';
        stopTimer();
        await deps.stopMic().catch(() => {});
        if (gen === generation) report('', WHISPER_FAILED);
      }
    } finally {
      tickRunning = false;
    }
  };

  const session = {
    start() {
      if (phase === 'finishing') {
        startWhileFinishing = true;
        return;
      }
      if (phase !== 'idle') return;
      generation += 1;
      const gen = generation;
      phase = 'starting';
      chunks = [];
      bufferedMs = 0;
      endpointer = initialVadEndpointerState;
      // tickRunning is not reset: an old tick still in VAD blocks new ticks until it returns
      startedAt = null;
      promptOpts = deps.promptAndLanguage();
      const onChunk = (b: Uint8Array) => {
        if (gen !== generation || (phase !== 'starting' && phase !== 'capturing')) return;
        chunks.push(b);
        bufferedMs += pcmDurationMs(b);
      };
      const begin = async () => {
        let granted = true;
        try {
          granted = await deps.checkPermission();
        } catch {
          // A failing check is not a reason to stop listening; the mic start will tell
        }
        if (gen !== generation) return;
        if (!granted) {
          deps.log('mic permission denied');
          phase = 'idle';
          cb.onEnd({ transcript: '', fatalError: true, durationMs: 0, errorCode: null });
          return;
        }
        try {
          await deps.startMic(onChunk);
        } catch (e) {
          if (gen !== generation) return;
          deps.log(`mic failed: ${errorText(e)}`);
          phase = 'finishing';
          await deps.stopMic().catch(() => {});
          if (gen === generation) report('', MIC_FAILED);
          return;
        }
        // Stopped while the mic was starting: stop() already queued a stopMic after this start
        if (gen !== generation) return;
        phase = 'capturing';
        startedAt = deps.now();
        cb.onStart();
        timer = deps.setInterval(() => void tick(gen), VAD_STEP_MS);
      };
      void begin();
    },

    stop() {
      // While transcribing, let it finish (one Whisper call at a time) and report once, without the text
      if (phase === 'finishing') {
        stopWhileFinishing = true;
        startWhileFinishing = false;
        return;
      }
      if (phase === 'idle') return;
      generation += 1;
      stopTimer();
      const d = durationMs();
      phase = 'idle';
      startedAt = null;
      chunks = [];
      bufferedMs = 0;
      void deps.stopMic().catch((e) => deps.log(`stopMic failed: ${errorText(e)}`));
      cb.onEnd({ transcript: '', fatalError: false, durationMs: d, errorCode: null });
    },
  };
  return session;
}
