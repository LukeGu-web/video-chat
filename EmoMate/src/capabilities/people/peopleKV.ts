/**
 * Small persisted counters for people memory (self avatar attempts, follow-up questions).
 */
import { createMMKV } from 'react-native-mmkv';

const storage = createMMKV({ id: 'people-storage' });

export function loadKV<T>(key: string, fallback: T): T {
  try {
    const raw = storage.getString(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function saveKV<T>(key: string, value: T): void {
  storage.set(key, JSON.stringify(value));
}

/** Account reset: drops every persisted counter and flag of this store */
export function clearKV(): void {
  storage.clearAll();
}
