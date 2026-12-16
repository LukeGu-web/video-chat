import { appVariant, resolveKeyExtra, reversedClientId } from '../app.config';

const keys = {
  CLAUDE_API_KEY: 'c-key',
  FISH_AUDIO_API_KEY: 'f-key',
  GOOGLE_IOS_CLIENT_ID: '123-abc.apps.googleusercontent.com',
};

describe('resolveKeyExtra', () => {
  test('returns all keys when no EAS profile is set (local expo start)', () => {
    expect(resolveKeyExtra({ ...keys })).toEqual({
      claudeApiKey: 'c-key',
      fishAudioApiKey: 'f-key',
      googleIosClientId: '123-abc.apps.googleusercontent.com',
    });
  });

  test('returns all keys for the development profile', () => {
    expect(resolveKeyExtra({ ...keys, EAS_BUILD_PROFILE: 'development' })).toEqual({
      claudeApiKey: 'c-key',
      fishAudioApiKey: 'f-key',
      googleIosClientId: '123-abc.apps.googleusercontent.com',
    });
  });

  test.each(['preview', 'production'])(
    'the %s profile gets only the Google client id, never the API keys',
    (profile) => {
      expect(resolveKeyExtra({ ...keys, EAS_BUILD_PROFILE: profile })).toEqual({
        googleIosClientId: '123-abc.apps.googleusercontent.com',
      });
    }
  );

  test('a release profile without a client id carries no keys at all', () => {
    const extra = resolveKeyExtra({
      CLAUDE_API_KEY: 'c-key',
      FISH_AUDIO_API_KEY: 'f-key',
      EAS_BUILD_PROFILE: 'production',
    });
    expect(extra).not.toHaveProperty('claudeApiKey');
    expect(extra).not.toHaveProperty('fishAudioApiKey');
    expect(extra.googleIosClientId).toBeUndefined();
  });

  test('returns undefined keys when none are set locally', () => {
    expect(resolveKeyExtra({})).toEqual({
      claudeApiKey: undefined,
      fishAudioApiKey: undefined,
      googleIosClientId: undefined,
    });
  });
});

test('reversedClientId flips the client id for the iOS URL scheme', () => {
  expect(reversedClientId('123-abc.apps.googleusercontent.com')).toBe('com.googleusercontent.apps.123-abc');
});

describe('appVariant', () => {
  test('development builds get their own bundle id, name and icon', () => {
    expect(appVariant({ EAS_BUILD_PROFILE: 'development' })).toEqual({
      name: 'Yume Dev',
      bundleIdentifier: 'com.lukeguexpo.emomate.dev',
      icon: './assets/icon-dev.png',
    });
  });

  test.each([undefined, 'preview', 'production'])(
    'profile %s keeps the release identity',
    (profile) => {
      expect(appVariant({ EAS_BUILD_PROFILE: profile })).toEqual({
        name: 'Yume',
        bundleIdentifier: 'com.lukeguexpo.emomate',
        icon: './assets/icon.png',
      });
    }
  );
});
