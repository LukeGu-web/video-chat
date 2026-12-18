/* eslint-disable @typescript-eslint/no-require-imports */
const mockData = new Map<string, string>();
jest.mock('react-native-mmkv', () => ({
  createMMKV: () => ({
    getString: (k: string) => mockData.get(k),
    set: (k: string, v: string) => void mockData.set(k, v),
    remove: (k: string) => mockData.delete(k),
  }),
}));

// Fake file system: uri -> size
const mockFiles = new Map<string, number>();
interface FakeTask {
  url: string;
  dest: { uri: string };
  fromState: unknown;
  state: string;
  settle: ((v: unknown) => void) | null;
  fail: ((e: unknown) => void) | null;
  pauseAsync: () => Promise<void>;
}
const mockTasks: FakeTask[] = [];
const mockFromSavable = jest.fn();

jest.mock('expo-file-system', () => {
  const join = (parts: unknown[]) =>
    parts.map((p) => (typeof p === 'string' ? p : (p as { uri: string }).uri)).join('/');
  class File {
    uri: string;
    constructor(...parts: unknown[]) {
      this.uri = join(parts);
    }
    get exists() {
      return mockFiles.has(this.uri);
    }
    get size() {
      return mockFiles.get(this.uri) ?? 0;
    }
    delete() {
      mockFiles.delete(this.uri);
    }
    static createDownloadTask(url: string, dest: { uri: string }) {
      return makeTask(url, dest, null);
    }
  }
  class Directory {
    uri: string;
    constructor(...parts: unknown[]) {
      this.uri = join(parts);
    }
    get exists() {
      return true;
    }
    create() {}
  }
  function makeTask(url: string, dest: { uri: string }, fromState: unknown) {
    const t: FakeTask & Record<string, unknown> = {
      url,
      dest,
      fromState,
      state: fromState ? 'paused' : 'idle',
      settle: null,
      fail: null,
    } as FakeTask & Record<string, unknown>;
    const run = () =>
      new Promise((resolve, reject) => {
        t.state = 'active';
        t.settle = resolve;
        t.fail = reject;
      });
    t.downloadAsync = run;
    t.resumeAsync = run;
    t.pauseAsync = async () => {
      // Like the real task: a finished download cannot be paused
      if (t.state === 'completed') throw new Error('not active');
      t.state = 'paused';
      t.settle?.(null);
    };
    t.savable = () => ({ url, fileUri: dest.uri, isDirectory: false, resumeData: `R:${url}` });
    // Like the real task: cancelling rejects the running download
    t.cancel = () => {
      t.state = 'cancelled';
      t.fail?.(new Error('cancelled'));
    };
    mockTasks.push(t);
    return t;
  }
  return {
    File,
    Directory,
    Paths: { document: { uri: 'file:///doc' } },
    DownloadTask: {
      fromSavable: (state: { url: string; fileUri: string }) => {
        mockFromSavable(state);
        return makeTask(state.url, { uri: state.fileUri }, state);
      },
    },
  };
});

const mockRelease = jest.fn(async () => {});
jest.mock('./engine', () => ({ releaseWhisper: () => mockRelease() }));

import { MODEL_FILES } from './models';

function loadStore() {
  let m: typeof import('./whisperModelStore');
  jest.isolateModules(() => {
    m = require('./whisperModelStore');
  });
  return m!.useWhisperModelStore;
}

const useReady = (store: ReturnType<typeof loadStore>) => store.getState().markReady();

const flush = () => new Promise((r) => setImmediate(r));

function finish(task: FakeTask, size: number) {
  mockFiles.set(task.dest.uri, size);
  task.state = 'completed';
  task.settle?.(task.dest);
}

describe('whisperModelStore', () => {
  beforeEach(() => {
    mockData.clear();
    mockFiles.clear();
    mockTasks.length = 0;
    mockFromSavable.mockReset();
    mockRelease.mockClear();
  });

  it('pauses on cellular, resumes on wifi', async () => {
    let store = loadStore();
    const running = store.getState().download();
    await flush();
    expect(store.getState().status).toBe('downloading');
    // VAD first, then Whisper
    finish(mockTasks[0], MODEL_FILES.vad.bytes);
    await flush();
    expect(mockTasks).toHaveLength(2);
    await store.getState().pause();
    await running;
    expect(store.getState().status).toBe('paused');

    // A new app run starts paused and resumes from the saved state
    store = loadStore();
    expect(store.getState().status).toBe('paused');
    const resumed = store.getState().download();
    await flush();
    expect(mockFromSavable).toHaveBeenCalledWith(
      expect.objectContaining({ resumeData: `R:${MODEL_FILES.whisper.url}` }),
    );
    finish(mockTasks[2], MODEL_FILES.whisper.bytes);
    await resumed;
    expect(store.getState().status).toBe('missing'); // files present, ready to load
    expect(store.getState().progress).toBe(1);
    expect(mockData.has('pause')).toBe(false);
  });

  it('fails and deletes a file of the wrong size', async () => {
    const store = loadStore();
    const running = store.getState().download();
    await flush();
    finish(mockTasks[0], 100);
    await running;
    expect(store.getState().status).toBe('failed');
    expect(mockFiles.has(mockTasks[0].dest.uri)).toBe(false);
  });

  it('remembers that the user deleted the model', async () => {
    let store = loadStore();
    for (const spec of Object.values(MODEL_FILES)) mockFiles.set(`file:///doc/asr-models/${spec.fileName}`, spec.bytes);
    await store.getState().deleteModel();
    expect(mockRelease).toHaveBeenCalled();
    expect(mockFiles.size).toBe(0);
    expect(store.getState().userDeleted).toBe(true);
    store = loadStore();
    expect(store.getState().userDeleted).toBe(true);
    expect(store.getState().status).toBe('missing');
  });

  it('deletes the files before reporting the model gone', async () => {
    const store = loadStore();
    for (const spec of Object.values(MODEL_FILES)) mockFiles.set(`file:///doc/asr-models/${spec.fileName}`, spec.bytes);
    useReady(store);
    const filesWhenMissing: number[] = [];
    store.subscribe((s) => {
      if (s.status === 'missing') filesWhenMissing.push(mockFiles.size);
    });
    await store.getState().deleteModel();
    expect(filesWhenMissing).toEqual([0]);
  });

  it('asking again only clears the deletion; the lifecycle starts the download on Wi-Fi', async () => {
    let store = loadStore();
    await store.getState().deleteModel();
    store = loadStore();
    await store.getState().requestDownload();
    expect(store.getState().userDeleted).toBe(false);
    expect(store.getState().status).toBe('missing');
    expect(mockTasks).toHaveLength(0);
  });

  it('asking again after a failure makes the model missing again', async () => {
    const store = loadStore();
    store.getState().markFailed('x');
    await store.getState().requestDownload();
    expect(store.getState().status).toBe('missing');
    expect(mockTasks).toHaveLength(0);
  });

  it('deleting during a download never reports a failure, even when release is slow', async () => {
    const store = loadStore();
    let releaseDone!: () => void;
    mockRelease.mockImplementationOnce(() => new Promise<void>((r) => (releaseDone = r)));
    const statuses: string[] = [];
    store.subscribe((s) => statuses.push(s.status));
    const running = store.getState().download();
    await flush();
    const deleting = store.getState().deleteModel();
    await running;
    await flush();
    releaseDone();
    await deleting;
    expect(statuses).not.toContain('failed');
    expect(store.getState().status).toBe('missing');
    expect(store.getState().error).toBeNull();
  });

  it('a new download after a delete is not cleared by the cancelled one', async () => {
    const store = loadStore();
    const first = store.getState().download();
    await flush();
    const oldTask = mockTasks[0];
    // Delete without letting the cancelled download settle yet
    oldTask.fail = null;
    await store.getState().deleteModel();
    await store.getState().requestDownload();
    const second = store.getState().download();
    await flush();
    expect(mockTasks).toHaveLength(2);
    // The cancelled download settles late
    oldTask.settle?.(null);
    await first;
    await store.getState().pause();
    await second;
    expect(store.getState().status).toBe('paused');
    expect(mockData.has('pause')).toBe(true);
  });

  it('deleting while a pause is being saved keeps the model deleted', async () => {
    const store = loadStore();
    const running = store.getState().download();
    await flush();
    const task = mockTasks[0];
    const realPause = task.pauseAsync;
    let pauseDone!: () => void;
    task.pauseAsync = () => new Promise<void>((r) => (pauseDone = r)).then(realPause);
    const pausing = store.getState().pause();
    await store.getState().deleteModel();
    pauseDone();
    await pausing;
    await running;
    expect(store.getState().status).toBe('missing');
    expect(store.getState().userDeleted).toBe(true);
    expect(mockData.has('pause')).toBe(false);
  });

  it('pausing a download that just finished does nothing', async () => {
    const store = loadStore();
    const running = store.getState().download();
    await flush();
    const task = mockTasks[0];
    task.state = 'completed';
    await expect(store.getState().pause()).resolves.toBeUndefined();
    expect(store.getState().status).toBe('downloading');
    finish(task, MODEL_FILES.vad.bytes);
    await flush();
    finish(mockTasks[1], MODEL_FILES.whisper.bytes);
    await running;
    expect(store.getState().status).toBe('missing');
    expect(store.getState().progress).toBe(1);
  });

  it('disables Whisper for this run only', () => {
    let store = loadStore();
    store.getState().disableForRun();
    expect(store.getState().disabledForRun).toBe(true);
    store = loadStore();
    expect(store.getState().disabledForRun).toBe(false);
  });
});
