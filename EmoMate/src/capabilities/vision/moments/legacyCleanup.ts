/**
 * Clears the MMKV stores left behind by the removed scene understanding
 * and object recognition pipeline. Safe to call on every launch.
 */

import { createMMKV } from 'react-native-mmkv';

const LEGACY_STORE_IDS = ['scene-understanding-storage', 'object-recognition-storage'];

export function clearLegacyVisionStorage(): void {
  for (const id of LEGACY_STORE_IDS) {
    try {
      createMMKV({ id }).clearAll();
    } catch (error) {
      console.warn(`[legacyCleanup] Could not clear ${id}:`, error);
    }
  }
}
