const mockData = new Map<string, string>();
const mockSet = jest.fn((key: string, value: string) => {
  mockData.set(key, value);
});

jest.mock('react-native-mmkv', () => ({
  createMMKV: () => ({
    getString: (key: string) => mockData.get(key),
    set: mockSet,
    remove: (key: string) => mockData.delete(key),
  }),
}));

// memoryStore pulls in an ESM-only dependency; the log only reads its extraction cursor
jest.mock('./memoryStore', () => ({
  useMemoryStore: { getState: () => ({ analyzedObservationsAt: 0 }) },
}));

const mockDeletePhoto = jest.fn();
jest.mock('../capabilities/vision/moments/photoStorage', () => ({
  deletePhoto: (uri: string) => mockDeletePhoto(uri),
}));

function loadStore() {
  let store: typeof import('./observationStore');
  jest.isolateModules(() => {
    store = require('./observationStore');
  });
  return store!.useObservationStore;
}

const add = (
  store: ReturnType<typeof loadStore>,
  id: string,
  createdAt = Date.now()
) => store.getState().addEntry({ id, trigger: 'flip', photoUri: `file://${id}.jpg`, createdAt });

describe('observationStore', () => {
  beforeEach(() => {
    mockData.clear();
    mockSet.mockClear();
    mockDeletePhoto.mockClear();
  });

  it('adds an entry with a session label and persists it', () => {
    const store = loadStore();
    const created = add(store, 'm1');
    expect(created.label).toBe('e1');
    expect(created.sessionId).toBe(store.getState().session.sessionId);
    expect(mockSet).toHaveBeenCalled();

    expect(loadStore().getState().entries.map((e) => e.id)).toEqual(['m1']);
  });

  // Review Focus 5: old observations stay visible but leave the session
  it('starts a new session after endSession, keeping old entries', () => {
    const store = loadStore();
    const first = add(store, 'm1');
    store.getState().endSession();
    const second = add(store, 'm2');
    expect(second.sessionId).not.toBe(first.sessionId);
    expect(second.label).toBe('e1');
    expect(store.getState().entries).toHaveLength(2);
  });

  it('records the reply for a moment and marks it mentioned', () => {
    const store = loadStore();
    add(store, 'm1');
    store.getState().recordReply('m1', { userText: '你看', replyText: '好可爱', observation: '蓝色杯子' });
    expect(store.getState().entries[0]).toMatchObject({
      userText: '你看',
      replyText: '好可爱',
      observation: '蓝色杯子',
      observedBy: 'reply',
      mentioned: true,
    });
  });

  it('marks mentioned labels only in the current session', () => {
    const store = loadStore();
    add(store, 'old');
    store.getState().endSession();
    add(store, 'new');
    store.getState().markMentioned(['e1']);
    const byId = Object.fromEntries(store.getState().entries.map((e) => [e.id, e.mentioned]));
    expect(byId).toEqual({ old: false, new: true });
  });

  it('stores a background observation', () => {
    const store = loadStore();
    add(store, 'm1');
    store.getState().setObservation('m1', '你在窗边', 'background');
    expect(store.getState().entries[0]).toMatchObject({ observation: '你在窗边', observedBy: 'background' });
  });

  // Review Focus 5: deleting an entry deletes its photo
  it('deletes photos with their entries', () => {
    const store = loadStore();
    add(store, 'm1');
    add(store, 'm2');
    store.getState().deleteEntry('m1');
    expect(mockDeletePhoto).toHaveBeenCalledWith('file://m1.jpg');
    expect(store.getState().entries.map((e) => e.id)).toEqual(['m2']);

    store.getState().deleteAll();
    expect(mockDeletePhoto).toHaveBeenCalledWith('file://m2.jpg');
    expect(store.getState().entries).toEqual([]);
  });

  it('prunes expired entries and their photos', () => {
    const store = loadStore();
    const now = Date.now();
    add(store, 'old', now - 8 * 24 * 60 * 60 * 1000);
    add(store, 'new', now);
    store.getState().pruneExpired(now);
    expect(mockDeletePhoto).toHaveBeenCalledWith('file://old.jpg');
    expect(store.getState().entries.map((e) => e.id)).toEqual(['new']);
  });
});
