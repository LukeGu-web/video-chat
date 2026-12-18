/**
 * Pure decision of what the model lifecycle should do next.
 */
import type { WhisperModelStatus } from './whisperModelStore';

export type ModelAction = 'load' | 'download' | 'resume' | 'pause' | 'none';

export function nextModelAction(s: {
  filesPresent: boolean;
  onWifi: boolean;
  appActive: boolean;
  userDeleted: boolean;
  status: WhisperModelStatus;
}): ModelAction {
  if (s.status === 'downloading') return s.onWifi && s.appActive ? 'none' : 'pause';
  // Metal cannot be set up in the background, so loading waits for the foreground;
  // files the user is deleting are never loaded
  if (s.filesPresent) return s.status === 'missing' && s.appActive && !s.userDeleted ? 'load' : 'none';
  if (s.userDeleted || !s.onWifi || !s.appActive) return 'none';
  if (s.status === 'paused') return 'resume';
  if (s.status === 'missing') return 'download';
  return 'none';
}

/**
 * Whether the app counts as active after an AppState change. 'inactive' (control center,
 * a notification banner, the app switcher) keeps the previous value, so it neither pauses
 * nor resumes the download; a real background still does.
 */
export function appActiveAfter(prev: boolean, state: string): boolean {
  if (state === 'active') return true;
  if (state === 'background') return false;
  return prev;
}
