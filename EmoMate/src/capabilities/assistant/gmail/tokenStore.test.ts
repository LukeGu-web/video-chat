import * as SecureStore from 'expo-secure-store';
import { __resetTokenCacheForTests, clearTokens, loadTokens, saveTokens } from './tokenStore';

const mockStore = SecureStore as unknown as {
  __reset(): void;
  __size(): number;
  lastSetOptions: { current: unknown };
};

const tokens = { accessToken: 'a', refreshToken: 'r', expiresAt: 123, email: 'me@x.com' };

beforeEach(() => {
  mockStore.__reset();
  __resetTokenCacheForTests();
  jest.restoreAllMocks();
});

describe('tokenStore', () => {
  it('round-trips tokens in one Keychain item with device-only options', async () => {
    saveTokens(tokens);
    await Promise.resolve();
    expect(loadTokens()).toEqual(tokens);
    expect(mockStore.__size()).toBe(1);
    expect(mockStore.lastSetOptions.current).toEqual({
      keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
    });
  });

  it('returns null for corrupt or incomplete items', async () => {
    await SecureStore.setItemAsync('emomate.gmailTokens', '{not json');
    expect(loadTokens()).toBeNull();
    __resetTokenCacheForTests();
    await SecureStore.setItemAsync('emomate.gmailTokens', JSON.stringify({ accessToken: 'a' }));
    expect(loadTokens()).toBeNull();
  });

  it('clears the item', async () => {
    saveTokens(tokens);
    clearTokens();
    await Promise.resolve();
    expect(loadTokens()).toBeNull();
  });

  it('sees new tokens right after save even when the async write never lands', () => {
    jest.spyOn(SecureStore, 'setItemAsync').mockReturnValue(new Promise(() => {}));
    saveTokens(tokens);
    expect(loadTokens()).toEqual(tokens);
  });

  it('sees nothing right after clear even when the async delete never lands', async () => {
    saveTokens(tokens);
    await Promise.resolve();
    jest.spyOn(SecureStore, 'deleteItemAsync').mockReturnValue(new Promise(() => {}));
    clearTokens();
    // Keychain still holds the stale item; the cache must win.
    expect(loadTokens()).toBeNull();
  });

  it('warns with the error name only when persisting fails', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.spyOn(SecureStore, 'setItemAsync').mockRejectedValue(new TypeError('secret-token-xyz'));
    saveTokens(tokens);
    await new Promise((r) => setImmediate(r));
    expect(warn).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(warn.mock.calls)).not.toContain('secret-token-xyz');
    expect(loadTokens()).toEqual(tokens);
  });
});
