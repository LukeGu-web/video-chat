import { appVariant, resolveKeyExtra, reversedClientId } from '../app.config';

const keys = {
  CLAUDE_API_KEY: 'c-key',
  FISH_AUDIO_API_KEY: 'f-key',
  GOOGLE_IOS_CLIENT_ID: '123-abc.apps.googleusercontent.com',
};

describe('resolveKeyExtra', () => {
  test('returns both keys when no EAS profile is set (local expo start)', () => {
    expect(resolveKeyExtra({ ...keys })).toEqual({
      claudeApiKey: 'c-key',
      fishAudioApiKey: 'f-key',
      googleIosClientId: '123-abc.apps.googleusercontent.com',
    });
  });

  test('returns both keys for the development profile', () => {
    expect(resolveKeyExtra({ ...keys, EAS_BUILD_PROFILE: 'development' })).toEqual({
      claudeApiKey: 'c-key',
      fishAudioApiKey: 'f-key',
      googleIosClientId: '123-abc.apps.googleusercontent.com',
    });
  });

  test('returns nothing for the preview profile', () => {
    expect(resolveKeyExtra({ ...keys, EAS_BUILD_PROFILE: 'preview' })).toEqual({});
  });

  test('returns nothing for the production profile even when the keys are set', () => {
    expect(resolveKeyExtra({ ...keys, EAS_BUILD_PROFILE: 'production' })).toEqual({});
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
  test('APP_VARIANT=development gets its own bundle id, name and icon', () => {
    expect(appVariant({ APP_VARIANT: 'development' })).toEqual({
      displayName: 'Yume Dev',
      bundleIdentifier: 'com.lukeguexpo.emomate.dev',
      icon: './assets/icon-dev.png',
    });
  });

  test('keys on APP_VARIANT, not EAS_BUILD_PROFILE (unset when EAS CLI resolves credentials locally)', () => {
    expect(appVariant({ EAS_BUILD_PROFILE: 'development' }).bundleIdentifier).toBe(
      'com.lukeguexpo.emomate'
    );
  });

  test.each([undefined, 'preview', 'production'])(
    'APP_VARIANT %s keeps the release identity',
    (variant) => {
      expect(appVariant({ APP_VARIANT: variant })).toEqual({
        displayName: 'Yume',
        bundleIdentifier: 'com.lukeguexpo.emomate',
        icon: './assets/icon.png',
      });
    }
  );
});
