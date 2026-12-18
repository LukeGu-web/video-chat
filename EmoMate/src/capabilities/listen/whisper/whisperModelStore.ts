/**
 * Whisper model state: download (Wi-Fi only, pausable and resumable across app runs),
 * load state, user deletion, and the per-run disable after repeated failures.
 */
import { create } from 'zustand';
import { createMMKV } from 'react-native-mmkv';
import { DownloadTask, File, type DownloadPauseState } from 'expo-file-system';
import {
  MODEL_FILES,
  MODEL_IDS,
  TOTAL_MODEL_BYTES,
  deleteModelFiles,
  isModelPresent,
  modelDir,
  modelFile,
  type ModelId,
} from './models';
import { releaseWhisper } from './engine';

export type WhisperModelStatus = 'missing' | 'downloading' | 'paused' | 'loading' | 'ready' | 'failed';

interface SavedPause {
  id: ModelId;
  state: DownloadPauseState;
}

const storage = createMMKV({ id: 'whisper-model' });
const KEY_USER_DELETED = 'userDeleted';
const KEY_PAUSE = 'pause';

function loadPause(): SavedPause | null {
  try {
    const raw = storage.getString(KEY_PAUSE);
    return raw ? (JSON.parse(raw) as SavedPause) : null;
  } catch {
    return null;
  }
}

interface ActiveDownload {
  id: ModelId;
  task: DownloadTask;
}

// The running download task (not state: it is not serializable and never rendered)
let active: ActiveDownload | null = null;
// Bumped by every download start and every delete: a run that sees a newer number stops
// touching shared state (a cancelled download settles late, a pause can finish after a delete)
let run = 0;

interface WhisperModelState {
  status: WhisperModelStatus;
  /** Download progress over both files, 0..1 */
  progress: number;
  error: string | null;
  userDeleted: boolean;
  /** Set after repeated Whisper failures; the iOS recognizer is used until the app restarts */
  disabledForRun: boolean;
}

interface WhisperModelActions {
  download(): Promise<void>;
  pause(): Promise<void>;
  markLoading(): void;
  markReady(): void;
  markFailed(reason: string): void;
  deleteModel(): Promise<void>;
  requestDownload(): Promise<void>;
  disableForRun(): void;
}

const bytesBefore = (id: ModelId) => {
  let n = 0;
  for (const other of MODEL_IDS) {
    if (other === id) break;
    n += MODEL_FILES[other].bytes;
  }
  return n;
};

export const useWhisperModelStore = create<WhisperModelState & WhisperModelActions>()((set, get) => ({
  status: loadPause() ? 'paused' : 'missing',
  progress: 0,
  error: null,
  userDeleted: storage.getString(KEY_USER_DELETED) === '1',
  disabledForRun: false,

  download: async () => {
    if (active || get().status === 'downloading') return;
    const myRun = ++run;
    const current = () => myRun === run;
    set({ status: 'downloading', error: null });
    try {
      const dir = modelDir();
      if (!dir.exists) dir.create({ intermediates: true });
      for (const id of MODEL_IDS) {
        if (isModelPresent(id)) continue;
        const onProgress = ({ bytesWritten }: { bytesWritten: number }) =>
          set({ progress: Math.min(1, (bytesBefore(id) + bytesWritten) / TOTAL_MODEL_BYTES) });
        const saved = loadPause();
        let task: DownloadTask;
        let start: () => Promise<File | null>;
        if (saved && saved.id === id) {
          storage.remove(KEY_PAUSE);
          task = DownloadTask.fromSavable(saved.state, { onProgress });
          start = () => task.resumeAsync();
        } else {
          const target = modelFile(id);
          if (target.exists) target.delete();
          task = File.createDownloadTask(MODEL_FILES[id].url, target, { onProgress, sessionType: 'foreground' });
          start = () => task.downloadAsync();
        }
        active = { id, task };
        const result = await start();
        // Deleted meanwhile (and maybe a newer download started): leave everything to it
        if (!current()) return;
        active = null;
        // Paused (state saved by pause())
        if (result === null) return;
        if (!isModelPresent(id)) {
          const f = modelFile(id);
          const size = f.exists ? f.size : 0;
          if (f.exists) f.delete();
          get().markFailed(`${MODEL_FILES[id].fileName}: size ${size} != ${MODEL_FILES[id].bytes}`);
          return;
        }
      }
      // Both files present: the lifecycle loads them next
      set({ status: 'missing', progress: 1 });
    } catch (e) {
      // A cancel by deleteModel rejects the download: not a failure
      if (!current()) return;
      active = null;
      if (get().status === 'downloading') get().markFailed(e instanceof Error ? e.message : String(e));
    }
  },

  pause: async () => {
    const current = active;
    if (!current) return;
    const myRun = run;
    try {
      await current.task.pauseAsync();
    } catch {
      // The download finished (or failed) just now: nothing to pause, the download run goes on
      return;
    }
    // Deleted while pausing: the deletion wins, nothing is saved
    if (myRun !== run) return;
    try {
      storage.set(KEY_PAUSE, JSON.stringify({ id: current.id, state: current.task.savable() }));
    } catch {
      // No resume data: the file starts over next time
      storage.remove(KEY_PAUSE);
    }
    set({ status: 'paused' });
  },

  markLoading: () => set({ status: 'loading', error: null }),
  markReady: () => set({ status: 'ready', error: null, progress: 1 }),
  markFailed: (reason) => set({ status: 'failed', error: reason }),

  deleteModel: async () => {
    const current = active;
    active = null;
    run++;
    storage.set(KEY_USER_DELETED, '1');
    storage.remove(KEY_PAUSE);
    // Whisper stops being usable right away (the policy never loads files the user deletes)
    set({ userDeleted: true });
    current?.task.cancel();
    // Release and delete before the status changes: a 'missing' status with files still on disk
    // would make the lifecycle load them again
    await releaseWhisper();
    deleteModelFiles();
    set({ status: 'missing', progress: 0, error: null });
  },

  // Clears the deletion (and a failure); the lifecycle starts the download when on Wi-Fi
  requestDownload: async () => {
    storage.remove(KEY_USER_DELETED);
    set({ userDeleted: false, status: get().status === 'failed' ? 'missing' : get().status, error: null });
  },

  disableForRun: () => set({ disabledForRun: true }),
}));
