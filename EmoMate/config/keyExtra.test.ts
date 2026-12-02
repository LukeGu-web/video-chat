import { resolveKeyExtra } from '../app.config';

const keys = { CLAUDE_API_KEY: 'c-key', FISH_AUDIO_API_KEY: 'f-key' };

describe('resolveKeyExtra', () => {
  test('returns both keys when no EAS profile is set (local expo start)', () => {
    expect(resolveKeyExtra({ ...keys })).toEqual({
      claudeApiKey: 'c-key',
      fishAudioApiKey: 'f-key',
    });
  });

  test('returns both keys for the development profile', () => {
    expect(resolveKeyExtra({ ...keys, EAS_BUILD_PROFILE: 'development' })).toEqual({
      claudeApiKey: 'c-key',
      fishAudioApiKey: 'f-key',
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
    });
  });
});
