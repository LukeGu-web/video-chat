/**
 * Whisper listening constants (spec: docs/superpowers/specs/2026-12-18-whisper-listening-design.md).
 * Tuning knobs for latency (beam, end-of-speech wait) live here on purpose.
 */

export const SAMPLE_RATE = 16000;
/** Mic chunk length; 3200 bytes of PCM16 mono at 16 kHz */
export const CHUNK_MS = 100;
/** No speech this long after speech started ends the utterance (800 ms in the spike; 500 ms
 * since the 2026-12-18 device test: end of speech -> text was over 2.5 s with the home screen live) */
export const WHISPER_END_SILENCE_MS = 500;
/** How often VAD runs, and over how much of the latest audio */
export const VAD_STEP_MS = 300;
export const VAD_WINDOW_MS = 1000;
/** Speech inside one window needed to count as the start of an utterance */
export const MIN_SPEECH_MS = 250;
/** Audio kept from before speech started */
export const PRE_ROLL_MS = 500;
/** Whisper's window; a longer utterance is ended here and still transcribed */
export const MAX_UTTERANCE_MS = 30000;
/** Padding around the VAD-trimmed speech */
export const TRIM_PAD_MS = 200;
/** 5 in the spike; 1 since the 2026-12-18 device test (latency with camera + WebGL running) */
export const WHISPER_BEAM_SIZE = 1;
export const MAX_PROMPT_NAMES = 10;
export const MAX_PROMPT_BRANDS = 10;
/** Consecutive failed Whisper sessions that switch back to the iOS recognizer for this app run */
export const MAX_WHISPER_FAILURES = 3;

/** Non-fatal session error codes of the Whisper recognizer */
export const WHISPER_FAILED = 'whisper-failed';
export const MIC_FAILED = 'mic-failed';
