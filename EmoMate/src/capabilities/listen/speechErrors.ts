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
