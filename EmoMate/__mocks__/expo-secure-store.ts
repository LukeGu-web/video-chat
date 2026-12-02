// In-memory stand-in for expo-secure-store, used automatically by Jest.
export const AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY = 'AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY';

const store = new Map<string, string>();
let failNextGet = false;

export const lastSetOptions: { current: unknown } = { current: undefined };

export function getItem(key: string): string | null {
  if (failNextGet) {
    failNextGet = false;
    throw new Error('Keychain unavailable');
  }
  return store.get(key) ?? null;
}

export async function setItemAsync(
  key: string,
  value: string,
  options?: unknown
): Promise<void> {
  lastSetOptions.current = options;
  store.set(key, value);
}

export async function deleteItemAsync(key: string): Promise<void> {
  store.delete(key);
}

// Test helpers
export function __reset(): void {
  store.clear();
  failNextGet = false;
  lastSetOptions.current = undefined;
}
export function __failNextGet(): void {
  failNextGet = true;
}
export function __size(): number {
  return store.size;
}
