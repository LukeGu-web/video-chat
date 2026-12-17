/**
 * Pure end-of-speech reducer: turns Silero VAD verdicts on the latest audio window
 * into utterance events (speech start, end, forced end at Whisper's 30 s window).
 */
import { MAX_UTTERANCE_MS, MIN_SPEECH_MS, WHISPER_END_SILENCE_MS } from './whisperConfig';

/** whisper.rn VAD segment times are in 10 ms units */
const SEGMENT_UNIT_MS = 10;

export interface WindowSpeech {
  /** Speech inside the window */
  speechMs: number;
  /** From the window's last speech end to the window end; null when there is no speech */
  silenceAfterSpeechMs: number | null;
}

export function summarizeWindow(segments: { t0: number; t1: number }[], windowMs: number): WindowSpeech {
  let speechMs = 0;
  let lastEnd: number | null = null;
  for (const s of segments) {
    const start = Math.max(0, Math.min(windowMs, s.t0 * SEGMENT_UNIT_MS));
    const end = Math.max(0, Math.min(windowMs, s.t1 * SEGMENT_UNIT_MS));
    if (end <= start) continue;
    speechMs += end - start;
    lastEnd = lastEnd === null ? end : Math.max(lastEnd, end);
  }
  return { speechMs, silenceAfterSpeechMs: lastEnd === null ? null : windowMs - lastEnd };
}

export interface VadEndpointerState {
  speechStarted: boolean;
  startedAtMs: number | null;
}

export const initialVadEndpointerState: VadEndpointerState = { speechStarted: false, startedAtMs: null };

export type VadEndpointerEvent = 'none' | 'speech-start' | 'end' | 'max-length';

export function stepVadEndpointer(
  state: VadEndpointerState,
  window: WindowSpeech,
  nowMs: number,
): { state: VadEndpointerState; event: VadEndpointerEvent } {
  if (!state.speechStarted) {
    if (window.speechMs >= MIN_SPEECH_MS) {
      return { state: { speechStarted: true, startedAtMs: nowMs }, event: 'speech-start' };
    }
    return { state, event: 'none' };
  }
  if (state.startedAtMs !== null && nowMs - state.startedAtMs >= MAX_UTTERANCE_MS) {
    return { state, event: 'max-length' };
  }
  if (window.silenceAfterSpeechMs === null || window.silenceAfterSpeechMs >= WHISPER_END_SILENCE_MS) {
    return { state, event: 'end' };
  }
  return { state, event: 'none' };
}
