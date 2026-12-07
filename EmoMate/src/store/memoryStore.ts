import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import { createMMKV } from 'react-native-mmkv';
import { UserProfile, UserPreferences } from '../types/memory';
import type { AnalyzedCursor } from '../capabilities/people/extraction';
import { debugLog } from '../utils/debug';

const storage = createMMKV({
  id: 'memory-storage',
  encryptionKey: 'memory-encryption-key',
});

const STORAGE_KEYS = {
  PROFILE: 'user_profile',
  PREFERENCES: 'user_preferences',
  PENDING_EXTRACTION: 'pending_extraction',
  ANALYZED_CURSOR: 'analyzed_cursor',
  LAST_EXTRACTION_TIMESTAMP: 'last_extraction_timestamp',
  PROCESSED_MESSAGE_COUNT: 'processed_message_count',
  ANALYZED_OBSERVATIONS_AT: 'analyzed_observations_at',
} as const;

const DEFAULT_PROFILE: UserProfile = {
  tags: [],
  preferredLanguage: 'zh',
};

const DEFAULT_PREFERENCES: UserPreferences = {
  wantsAdvice: false,
  prefersHumor: false,
  replyLength: 'short',
  sensitiveTopics: [],
  formalityLevel: 'casual',
};

function loadJSON<T>(key: string, fallback: T): T {
  try {
    const raw = storage.getString(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function saveJSON<T>(key: string, value: T): void {
  storage.set(key, JSON.stringify(value));
}

interface MemoryState {
  profile: UserProfile;
  preferences: UserPreferences;
  pendingExtraction: boolean;
  /** Last chat message memory extraction has analyzed; persisted so a restart does not re-read old messages */
  analyzedCursor: AnalyzedCursor;
  lastExtractionTimestamp: number | null;
  processedMessageCount: number;
  /** createdAt of the newest observation memory extraction has seen; 0 = none yet */
  analyzedObservationsAt: number;
}

interface MemoryActions {
  loadFromStorage: () => void;
  resetAll: () => void;
  updateProfile: (updates: Partial<UserProfile>) => void;
  updatePreferences: (updates: Partial<UserPreferences>) => void;
  setPendingExtraction: (pending: boolean) => void;
  setAnalyzedCursor: (cursor: AnalyzedCursor) => void;
  setLastExtractionTimestamp: (timestamp: number) => void;
  incrementProcessedCount: (count: number) => void;
  setAnalyzedObservationsAt: (ms: number) => void;
}

type MemoryStore = MemoryState & MemoryActions;

export const useMemoryStore = create<MemoryStore>()(
  immer((set, get) => ({
    profile: DEFAULT_PROFILE,
    preferences: DEFAULT_PREFERENCES,
    pendingExtraction: false,
    analyzedCursor: null,
    lastExtractionTimestamp: null,
    processedMessageCount: 0,
    analyzedObservationsAt: 0,

    /** Account reset: wipe the persisted profile, preferences and extraction cursors */
    resetAll: () => {
      storage.clearAll();
      set((state) => {
        state.profile = { ...DEFAULT_PROFILE, tags: [] };
        state.preferences = { ...DEFAULT_PREFERENCES, sensitiveTopics: [] };
        state.pendingExtraction = false;
        state.analyzedCursor = null;
        state.lastExtractionTimestamp = null;
        state.processedMessageCount = 0;
        state.analyzedObservationsAt = 0;
      });
    },

    loadFromStorage: () => {
      const profile = loadJSON(STORAGE_KEYS.PROFILE, DEFAULT_PROFILE);
      const preferences = loadJSON(STORAGE_KEYS.PREFERENCES, DEFAULT_PREFERENCES);
      const pendingExtraction = storage.getBoolean(STORAGE_KEYS.PENDING_EXTRACTION) ?? false;
      const analyzedCursor = loadJSON<AnalyzedCursor>(STORAGE_KEYS.ANALYZED_CURSOR, null);
      const lastExtractionTimestamp =
        storage.getNumber(STORAGE_KEYS.LAST_EXTRACTION_TIMESTAMP) ?? null;
      const processedMessageCount =
        storage.getNumber(STORAGE_KEYS.PROCESSED_MESSAGE_COUNT) ?? 0;

      const analyzedObservationsAt = storage.getNumber(STORAGE_KEYS.ANALYZED_OBSERVATIONS_AT) ?? 0;

      set((state) => {
        state.analyzedObservationsAt = analyzedObservationsAt;
        state.profile = profile;
        state.preferences = preferences;
        state.pendingExtraction = pendingExtraction;
        state.analyzedCursor = analyzedCursor;
        state.lastExtractionTimestamp = lastExtractionTimestamp;
        state.processedMessageCount = processedMessageCount;
      });
      debugLog('memoryStore', 'Loaded from storage', {
        pendingExtraction,
        analyzedCursor,
      });
    },

    updateProfile: (updates) => {
      set((state) => {
        Object.assign(state.profile, updates);
        saveJSON(STORAGE_KEYS.PROFILE, state.profile);
      });
      debugLog('memoryStore', 'Profile updated', updates);
    },

    updatePreferences: (updates) => {
      set((state) => {
        Object.assign(state.preferences, updates);
        saveJSON(STORAGE_KEYS.PREFERENCES, state.preferences);
      });
      debugLog('memoryStore', 'Preferences updated', updates);
    },

    setPendingExtraction: (pending) => {
      set((state) => {
        state.pendingExtraction = pending;
        storage.set(STORAGE_KEYS.PENDING_EXTRACTION, pending);
      });
    },

    setAnalyzedCursor: (cursor) => {
      set((state) => {
        state.analyzedCursor = cursor;
        saveJSON(STORAGE_KEYS.ANALYZED_CURSOR, cursor);
      });
    },

    setLastExtractionTimestamp: (timestamp) => {
      set((state) => {
        state.lastExtractionTimestamp = timestamp;
        storage.set(STORAGE_KEYS.LAST_EXTRACTION_TIMESTAMP, timestamp);
      });
    },

    setAnalyzedObservationsAt: (ms) => {
      set((state) => {
        state.analyzedObservationsAt = ms;
        storage.set(STORAGE_KEYS.ANALYZED_OBSERVATIONS_AT, ms);
      });
    },

    incrementProcessedCount: (count) => {
      set((state) => {
        state.processedMessageCount += count;
        storage.set(STORAGE_KEYS.PROCESSED_MESSAGE_COUNT, state.processedMessageCount);
      });
    },
  }))
);
