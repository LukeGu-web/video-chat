import { create } from 'zustand';
import { createMMKV } from 'react-native-mmkv';

const storage = createMMKV({ id: 'listening-storage' });

const KEY_MIC_MUTED = 'is_mic_muted';

interface ListeningStoreState {
  /** When true the app never listens (no microphone use) */
  isMicMuted: boolean;
}

interface ListeningStoreActions {
  setMicMuted: (muted: boolean) => void;
  toggleMicMuted: () => void;
  resetAll: () => void;
}

export const useListeningStore = create<ListeningStoreState & ListeningStoreActions>()((set, get) => ({
  isMicMuted: storage.getBoolean(KEY_MIC_MUTED) ?? false,

  setMicMuted: (muted) => {
    storage.set(KEY_MIC_MUTED, muted);
    set({ isMicMuted: muted });
  },

  toggleMicMuted: () => {
    get().setMicMuted(!get().isMicMuted);
  },

  /** Account reset: wipe the persisted flag and go back to the default */
  resetAll: () => {
    storage.clearAll();
    set({ isMicMuted: false });
  },
}));
