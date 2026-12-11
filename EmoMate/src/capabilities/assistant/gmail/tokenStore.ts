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

/** Reads the tokens from the Keychain; missing, unreadable or corrupt data gives null. */
export function loadTokens(): GmailTokens | null {
  try {
    const raw = SecureStore.getItem(ITEM, STORE_OPTIONS);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isTokens(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function saveTokens(t: GmailTokens): void {
  // The in-memory store is the source of truth for this run; the write is fire-and-forget.
  SecureStore.setItemAsync(ITEM, JSON.stringify(t), STORE_OPTIONS).catch(() => {});
}

export function clearTokens(): void {
  SecureStore.deleteItemAsync(ITEM, STORE_OPTIONS).catch(() => {});
}
