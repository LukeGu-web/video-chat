const mockData = new Map<string, boolean>();
const mockSet = jest.fn((key: string, value: boolean) => {
  mockData.set(key, value);
});

jest.mock('react-native-mmkv', () => ({
  createMMKV: () => ({
    getBoolean: (key: string) => mockData.get(key),
    set: mockSet,
  }),
}));

function loadStore() {
  let store: typeof import('./listeningStore');
  jest.isolateModules(() => {
    store = require('./listeningStore');
  });
  return store!.useListeningStore;
}

describe('listeningStore', () => {
  beforeEach(() => {
    mockData.clear();
    mockSet.mockClear();
  });

  it('defaults to not muted', () => {
    expect(loadStore().getState().isMicMuted).toBe(false);
  });

  it('persists the mute flag under is_mic_muted', () => {
    const useStore = loadStore();
    useStore.getState().setMicMuted(true);
    expect(useStore.getState().isMicMuted).toBe(true);
    expect(mockSet).toHaveBeenCalledWith('is_mic_muted', true);
  });

  it('toggles the mute flag', () => {
    const useStore = loadStore();
    useStore.getState().toggleMicMuted();
    expect(useStore.getState().isMicMuted).toBe(true);
    useStore.getState().toggleMicMuted();
    expect(useStore.getState().isMicMuted).toBe(false);
  });

  it('restores a persisted mute flag on load', () => {
    mockData.set('is_mic_muted', true);
    expect(loadStore().getState().isMicMuted).toBe(true);
  });
});
