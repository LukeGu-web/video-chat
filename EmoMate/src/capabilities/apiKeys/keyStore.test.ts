import * as SecureStore from 'expo-secure-store';
import {
  clearApiKeys,
  getClaudeApiKey,
  getFishAudioApiKey,
  hasRequiredKeys,
  hydrateApiKeys,
  maskKey,
  setApiKeys,
  __resetCacheForTests,
} from './keyStore';

// Test helpers exported by __mocks__/expo-secure-store.ts
const mock = SecureStore as unknown as {
  __reset: () => void;
  __failNextGet: () => void;
  __size: () => number;
  lastSetOptions: { current: unknown };
};

beforeEach(() => {
  mock.__reset();
  __resetCacheForTests();
});

describe('keyStore', () => {
  test('hasRequiredKeys is false before hydrate', () => {
    expect(hasRequiredKeys()).toBe(false);
  });

  test('setApiKeys stores trimmed values and both getters return them', async () => {
    await setApiKeys({ claude: '  sk-ant-abc \n', fish: 'fish123' });
    expect(getClaudeApiKey()).toBe('sk-ant-abc');
    expect(getFishAudioApiKey()).toBe('fish123');
    expect(hasRequiredKeys()).toBe(true);
  });

  test('hydrate restores keys written earlier', async () => {
    await setApiKeys({ claude: 'c-key', fish: 'f-key' });
    __resetCacheForTests();
    expect(getClaudeApiKey()).toBeUndefined();
    hydrateApiKeys();
    expect(getClaudeApiKey()).toBe('c-key');
    expect(getFishAudioApiKey()).toBe('f-key');
  });

  test('hydrate survives a Keychain read error', () => {
    mock.__failNextGet();
    expect(() => hydrateApiKeys()).not.toThrow();
    expect(hasRequiredKeys()).toBe(false);
  });

  test('devFallback fills missing keys without writing them to the Keychain', () => {
    hydrateApiKeys({ claude: 'dev-c', fish: 'dev-f' });
    expect(getClaudeApiKey()).toBe('dev-c');
    expect(getFishAudioApiKey()).toBe('dev-f');
    expect(mock.__size()).toBe(0);
  });

  test('a Keychain value wins over devFallback', async () => {
    await setApiKeys({ claude: 'real-c' });
    __resetCacheForTests();
    hydrateApiKeys({ claude: 'dev-c', fish: 'dev-f' });
    expect(getClaudeApiKey()).toBe('real-c');
    expect(getFishAudioApiKey()).toBe('dev-f');
  });

  test('setApiKeys with only claude leaves fish untouched', async () => {
    await setApiKeys({ claude: 'c1', fish: 'f1' });
    await setApiKeys({ claude: 'c2' });
    expect(getClaudeApiKey()).toBe('c2');
    expect(getFishAudioApiKey()).toBe('f1');
  });

  test('setApiKeys ignores a value that is empty after trimming', async () => {
    await setApiKeys({ claude: 'c1', fish: 'f1' });
    await setApiKeys({ fish: '   ' });
    expect(getFishAudioApiKey()).toBe('f1');
  });

  test('clearApiKeys empties cache and Keychain', async () => {
    await setApiKeys({ claude: 'c1', fish: 'f1' });
    await clearApiKeys();
    expect(getClaudeApiKey()).toBeUndefined();
    expect(getFishAudioApiKey()).toBeUndefined();
    expect(mock.__size()).toBe(0);
    expect(hasRequiredKeys()).toBe(false);
  });

  test('setApiKeys uses AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY', async () => {
    await setApiKeys({ claude: 'c1' });
    expect(mock.lastSetOptions.current).toEqual({
      keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
    });
  });
});

describe('maskKey', () => {
  test('shows only the last 4 characters', () => {
    expect(maskKey('abcdwxyz')).toBe('••••wxyz');
  });

  test('returns an empty string for a missing key', () => {
    expect(maskKey(undefined)).toBe('');
    expect(maskKey('')).toBe('');
  });
});
