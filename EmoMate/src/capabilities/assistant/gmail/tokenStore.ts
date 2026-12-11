import * as SecureStore from 'expo-secure-store';

const ITEM = 'emomate.gmailTokens';

// Same options as apiKeys/keyStore.ts: this device only, not in backups.
const STORE_OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

export interface GmailTokens {
  accessToken: string;
  refreshToken: string;
  /** Epoch milliseconds when the access token stops being valid. */
  expiresAt: number;
  email: string;
}

function isTokens(v: unknown): v is GmailTokens {
  if (!v || typeof v !== 'object') return false;
  const t = v as Record<string, unknown>;
  return (
    typeof t.accessToken === 'string' &&
    typeof t.refreshToken === 'string' &&
    typeof t.expiresAt === 'number' &&
    typeof t.email === 'string'
  );
}

// In-memory copy, like apiKeys/keyStore.ts: Keychain writes are async, reads must not race them.
let cache: GmailTokens | null = null;
let loaded = false;

function readKeychain(): GmailTokens | null {
  try {
    const raw = SecureStore.getItem(ITEM, STORE_OPTIONS);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isTokens(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function warnPersist(e: unknown): void {
  // Error name only: never log token values.
  console.warn('[gmail] token persist failed:', e instanceof Error ? e.name : 'unknown');
}

/** Returns the tokens; the Keychain is read once, later calls use the in-memory copy. */
export function loadTokens(): GmailTokens | null {
  if (!loaded) {
    cache = readKeychain();
    loaded = true;
  }
  return cache;
}

export function saveTokens(t: GmailTokens): void {
  cache = t;
  loaded = true;
  SecureStore.setItemAsync(ITEM, JSON.stringify(t), STORE_OPTIONS).catch(warnPersist);
}

export function clearTokens(): void {
  cache = null;
  loaded = true;
  SecureStore.deleteItemAsync(ITEM, STORE_OPTIONS).catch(warnPersist);
}

/** Test-only: forgets the in-memory copy so the next load reads the Keychain again. */
export function __resetTokenCacheForTests(): void {
  cache = null;
  loaded = false;
}
