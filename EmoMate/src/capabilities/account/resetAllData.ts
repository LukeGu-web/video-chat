/**
 * Account reset: wipes all app data back to the first-use state.
 * API keys live in the Keychain (capabilities/apiKeys) and are deliberately never touched here.
 */
import { useChatStore } from '../../store/chatStore';
import { useMemoryStore } from '../../store/memoryStore';
import { useObservationStore } from '../../store/observationStore';
import { useListeningStore } from '../../store/listeningStore';
import { useBackgroundStore } from '../../store/backgroundStore';
import { useUserStore } from '../../store/userStore';
import { useEmotionStore } from '../../store/emotionStore';
import { useDebugPanelStore } from '../../store/debugPanelStore';
import { useAIStatus } from '../../store/useAIStatus';
import { usePerceptionDebugStore } from '../../store/perceptionDebugStore';
import { usePeopleStore } from '../../store/peopleStore';
import { clearAllTables } from '../../store/memoryDatabase';
import { useWorkStore } from '../assistant/workStore';
import { useActionLogStore } from '../assistant/actionLogStore';
import { useAssistantSettings } from '../assistant/settingsStore';
import { clearKnownAddresses } from '../assistant/gmail/knownAddresses';
import { clearAskedName } from '../people/askNameState';
import { clearKV } from '../people/peopleKV';
import { clearFeedbackStorage } from '../retrieval/userFeedback';
import { clearLegacyVisionStorage } from '../vision/moments/legacyCleanup';
import { resetGalleryCache } from '../people/recognition/gallerySync';
import { useRecognitionStore } from '../people/recognition/recognitionStore';
import { newSession } from '../people/recognition/sessionFaces';
import { globalAudioCache } from '../speak/cache/AudioCache';
import { clearAppFiles } from './clearFiles';

type Step = [name: string, run: () => void | Promise<unknown>];

/** Runs every step; a failing step is logged and the rest still run. Never throws. */
export async function resetAllData(): Promise<void> {
  const steps: Step[] = [
    // Persistent storage: SQLite (episodes, facts, people, notes, photos, embeddings)
    ['sqlite tables', () => clearAllTables()],
    // Persistent storage: MMKV instances
    ['people kv (avatar, follow-up flags; an old first-meeting count)', () => clearKV()],
    ['rag feedback', () => clearFeedbackStorage()],
    ['legacy vision storage', () => clearLegacyVisionStorage()],
    // Files on disk
    ['files', () => clearAppFiles()],
    ['audio cache index', () => globalAudioCache.clear()],
    // Zustand stores (the persisted ones also clear their MMKV instance)
    ['chat store', () => useChatStore.getState().reset()],
    ['memory store', () => useMemoryStore.getState().resetAll()],
    ['observation store', () => useObservationStore.getState().resetAll()],
    ['listening store', () => useListeningStore.getState().resetAll()],
    ['background store', () => useBackgroundStore.getState().reset()],
    ['user store', () => useUserStore.getState().reset()],
    ['emotion store', () => useEmotionStore.getState().reset()],
    ['debug panel', () => useDebugPanelStore.getState().reset()],
    ['ai status', () => useAIStatus.getState().reset()],
    ['assistant work', () => useWorkStore.getState().reset()],
    ['assistant actions', () => useActionLogStore.getState().reset()],
    ['assistant settings', () => useAssistantSettings.getState().reset()],
    // Gmail stays signed in (Keychain), but addresses seen in this session are forgotten
    ['known email addresses', () => clearKnownAddresses()],
    ['perception debug', () => usePerceptionDebugStore.getState().set(null)],
    // Recognition: gallery cache and session faces
    ['gallery cache', () => resetGalleryCache()],
    ['recognition session', () => useRecognitionStore.getState().set(newSession(''))],
    // The main user's name is asked again, even within the same chat session
    ['asked name', () => clearAskedName()],
    // Last: reload people from the emptied database (recreates the empty "me" like a first launch)
    ['people store', () => usePeopleStore.getState().load()],
  ];

  for (const [name, run] of steps) {
    try {
      await run();
    } catch (error) {
      console.warn(`[resetAllData] Step failed: ${name}`, error);
    }
  }
}
