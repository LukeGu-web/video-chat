import * as SecureStore from 'expo-secure-store';

const CLAUDE_ITEM = 'emomate.claudeApiKey';
const FISH_ITEM = 'emomate.fishAudioApiKey';

// Keys stay on this device only: not included in backups or device transfers.
const STORE_OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

interface KeyCache {
  claude?: string;
  fish?: string;
}

let cache: KeyCache = {};

function readItem(name: string): string | undefined {
  try {
    const value = SecureStore.getItem(name, STORE_OPTIONS);
    return value && value.trim() ? value : undefined;
  } catch {
    // Keychain unavailable (first launch, restored backup): behave as "no key".
    return undefined;
  }
}

/**
 * Loads both keys from the Keychain into memory. Call once at startup.
 * devFallback (development builds only) fills keys the Keychain lacks, without persisting them.
 */
export function hydrateApiKeys(devFallback?: { claude?: string; fish?: string }): void {
  const claude = readItem(CLAUDE_ITEM) ?? devFallback?.claude?.trim() ?? undefined;
  const fish = readItem(FISH_ITEM) ?? devFallback?.fish?.trim() ?? undefined;
  cache = {
    claude: claude || undefined,
    fish: fish || undefined,
  };
}

export const getClaudeApiKey = (): string | undefined => cache.claude;

export const getFishAudioApiKey = (): string | undefined => cache.fish;

/** Saves the provided keys (trimmed). Omitted or blank fields are left untouched. */
export async function setApiKeys(keys: { claude?: string; fish?: string }): Promise<void> {
  const claude = keys.claude?.trim();
  const fish = keys.fish?.trim();
  if (claude) {
    await SecureStore.setItemAsync(CLAUDE_ITEM, claude, STORE_OPTIONS);
    cache.claude = claude;
  }
  if (fish) {
    await SecureStore.setItemAsync(FISH_ITEM, fish, STORE_OPTIONS);
    cache.fish = fish;
  }
}

export async function clearApiKeys(): Promise<void> {
  await SecureStore.deleteItemAsync(CLAUDE_ITEM, STORE_OPTIONS);
  await SecureStore.deleteItemAsync(FISH_ITEM, STORE_OPTIONS);
  cache = {};
}

export const hasRequiredKeys = (): boolean => !!cache.claude && !!cache.fish;

/** Masks a saved key for display: bullets plus the last 4 characters. */
export function maskKey(key: string | undefined): string {
  if (!key) return '';
  return `••••${key.slice(-4)}`;
}

/** Test-only: clears the in-memory cache without touching the Keychain. */
export function __resetCacheForTests(): void {
  cache = {};
}
