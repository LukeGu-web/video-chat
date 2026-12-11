import * as SecureStore from 'expo-secure-store';
import { clearTokens, loadTokens, saveTokens } from './tokenStore';

const mockStore = SecureStore as unknown as {
  __reset(): void;
  __size(): number;
  lastSetOptions: { current: unknown };
};

const tokens = { accessToken: 'a', refreshToken: 'r', expiresAt: 123, email: 'me@x.com' };

beforeEach(() => mockStore.__reset());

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
    await SecureStore.setItemAsync('emomate.gmailTokens', JSON.stringify({ accessToken: 'a' }));
    expect(loadTokens()).toBeNull();
  });

  it('clears the item', async () => {
    saveTokens(tokens);
    clearTokens();
    await Promise.resolve();
    expect(loadTokens()).toBeNull();
  });
});
