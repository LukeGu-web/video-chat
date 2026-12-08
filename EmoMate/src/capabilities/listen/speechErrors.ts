import { MIN_HEALTHY_SESSION_MS } from './listeningConfig';

/**
 * Speech recognition error codes that retrying cannot fix
 * (missing permission, recognizer unavailable, unsupported locale).
 */
const FATAL_SPEECH_ERRORS: readonly string[] = [
  'not-allowed',
  'service-not-allowed',
  'language-not-supported',
];

export function isFatalSpeechError(code: string): boolean {
  return FATAL_SPEECH_ERRORS.includes(code);
}

/** Error codes that only mean the session ended normally (silence, our own stop). */
const HEALTHY_END_CODES: readonly string[] = ['no-speech', 'speech-timeout', 'aborted'];

/** Whether an error code only means the session ended normally. */
export function isHealthyEndCode(code: string): boolean {
  return HEALTHY_END_CODES.includes(code);
}

/**
 * Whether a session that produced no usable utterance ended normally.
 * False means it failed (too short, never started, or ended by an error) and should back off.
 */
export function isHealthyEmptySession(durationMs: number, errorCode: string | null): boolean {
  if (durationMs < MIN_HEALTHY_SESSION_MS) return false;
  return errorCode === null || isHealthyEndCode(errorCode);
}
