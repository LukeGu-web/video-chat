import type { SessionReport } from '../speechSessionTracker';

/** The recognizer `error` text for a finished Whisper session (null when it went fine) */
export function sessionErrorMessage(r: SessionReport): string | null {
  // The only fatal Whisper session is a denied mic permission
  if (r.fatalError) return '麦克风权限未授予，请在设置中开启';
  return r.errorCode ? `Speech recognition error: ${r.errorCode}` : null;
}
