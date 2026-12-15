const calls: string[] = [];
const track = (name: string) => jest.fn(() => { calls.push(name); });

jest.mock('../../store/chatStore', () => ({ useChatStore: { getState: () => ({ reset: mockFns.chat }) } }));
jest.mock('../../store/memoryStore', () => ({ useMemoryStore: { getState: () => ({ resetAll: mockFns.memory }) } }));
jest.mock('../../store/observationStore', () => ({ useObservationStore: { getState: () => ({ resetAll: mockFns.observation }) } }));
jest.mock('../../store/listeningStore', () => ({ useListeningStore: { getState: () => ({ resetAll: mockFns.listening }) } }));
jest.mock('../../store/backgroundStore', () => ({ useBackgroundStore: { getState: () => ({ reset: mockFns.background }) } }));
jest.mock('../../store/userStore', () => ({ useUserStore: { getState: () => ({ reset: mockFns.user }) } }));
jest.mock('../../store/emotionStore', () => ({ useEmotionStore: { getState: () => ({ reset: mockFns.emotion }) } }));
jest.mock('../../store/debugPanelStore', () => ({ useDebugPanelStore: { getState: () => ({ reset: mockFns.debugPanel }) } }));
jest.mock('../../store/useAIStatus', () => ({ useAIStatus: { getState: () => ({ reset: mockFns.aiStatus }) } }));
jest.mock('../../store/perceptionDebugStore', () => ({ usePerceptionDebugStore: { getState: () => ({ set: mockFns.debug }) } }));
jest.mock('../../store/peopleStore', () => ({ usePeopleStore: { getState: () => ({ load: mockFns.peopleLoad }) } }));
jest.mock('../../store/memoryDatabase', () => ({ clearAllTables: (...a: unknown[]) => mockFns.sqlite(...a) }));
jest.mock('../people/peopleKV', () => ({ clearKV: (...a: unknown[]) => mockFns.kv(...a) }));
jest.mock('../retrieval/userFeedback', () => ({ clearFeedbackStorage: (...a: unknown[]) => mockFns.feedback(...a) }));
jest.mock('../vision/moments/legacyCleanup', () => ({ clearLegacyVisionStorage: (...a: unknown[]) => mockFns.legacy(...a) }));
jest.mock('../people/recognition/gallerySync', () => ({ resetGalleryCache: (...a: unknown[]) => mockFns.gallery(...a) }));
jest.mock('../people/recognition/recognitionStore', () => ({ useRecognitionStore: { getState: () => ({ set: mockFns.recognition }) } }));
jest.mock('../speak/cache/AudioCache', () => ({ globalAudioCache: { clear: (...a: unknown[]) => mockFns.audioCache(...a) } }));
jest.mock('../people/askNameState', () => ({ clearAskedName: (...a: unknown[]) => mockFns.askedName(...a) }));
jest.mock('./clearFiles', () => ({ clearAppFiles: (...a: unknown[]) => mockFns.files(...a) }));
jest.mock('../assistant/workStore', () => ({ useWorkStore: { getState: () => ({ reset: mockFns.work }) } }));
jest.mock('../assistant/actionLogStore', () => ({ useActionLogStore: { getState: () => ({ reset: mockFns.actions }) } }));
jest.mock('../assistant/settingsStore', () => ({ useAssistantSettings: { getState: () => ({ reset: mockFns.settings }) } }));
jest.mock('../assistant/gmail/knownAddresses', () => ({ clearKnownAddresses: (...a: unknown[]) => mockFns.knownAddresses(...a) }));
jest.mock('../apiKeys', () => ({
  clearApiKeys: jest.fn(),
  setApiKeys: jest.fn(),
  hydrateApiKeys: jest.fn(),
}));

const mockFns: Record<string, jest.Mock> = {};
for (const n of ['chat', 'memory', 'observation', 'listening', 'background', 'user', 'emotion', 'debugPanel', 'aiStatus', 'debug', 'peopleLoad', 'sqlite', 'kv', 'feedback', 'legacy', 'gallery', 'recognition', 'audioCache', 'files', 'askedName', 'work', 'actions', 'settings', 'knownAddresses']) {
  mockFns[n] = track(n);
}

import { resetAllData } from './resetAllData';
import * as apiKeys from '../apiKeys';

beforeEach(() => {
  calls.length = 0;
  Object.values(mockFns).forEach((f) => f.mockClear());
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

describe('resetAllData', () => {
  it('clears every persistent store, file location and in-memory store', async () => {
    await resetAllData();
    for (const n of Object.keys(mockFns)) expect(mockFns[n]).toHaveBeenCalledTimes(1);
  });

  it('never touches the API key store', async () => {
    await resetAllData();
    expect(apiKeys.clearApiKeys).not.toHaveBeenCalled();
    expect(apiKeys.setApiKeys).not.toHaveBeenCalled();
    expect(apiKeys.hydrateApiKeys).not.toHaveBeenCalled();
  });

  it('reloads people after the database was emptied', async () => {
    await resetAllData();
    expect(calls.indexOf('peopleLoad')).toBeGreaterThan(calls.indexOf('sqlite'));
  });

  it('keeps going when a step fails and never throws', async () => {
    mockFns.sqlite.mockImplementationOnce(() => { throw new Error('db locked'); });
    mockFns.files.mockImplementationOnce(() => Promise.reject(new Error('disk')));
    await expect(resetAllData()).resolves.toBeUndefined();
    expect(mockFns.kv).toHaveBeenCalled();
    expect(mockFns.peopleLoad).toHaveBeenCalled();
    expect(mockFns.chat).toHaveBeenCalled();
  });
});
