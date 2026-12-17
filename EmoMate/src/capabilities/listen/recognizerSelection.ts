/**
 * Which recognizer runs the next session. The engine changes only between sessions, so a
 * session never switches engine midway.
 */
export type RecognizerKind = 'whisper' | 'ios';

export function pickRecognizer(
  current: RecognizerKind,
  whisperUsable: boolean,
  currentIsListening: boolean,
): RecognizerKind {
  if (currentIsListening) return current;
  return whisperUsable ? 'whisper' : 'ios';
}
