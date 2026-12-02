import { isFatalSpeechError } from './speechErrors';

describe('isFatalSpeechError', () => {
  it.each(['not-allowed', 'service-not-allowed', 'language-not-supported'])(
    'treats %s as fatal',
    (code) => {
      expect(isFatalSpeechError(code)).toBe(true);
    }
  );

  it.each(['no-speech', 'aborted', 'network', 'busy', 'speech-timeout', 'unknown'])(
    'treats %s as retryable',
    (code) => {
      expect(isFatalSpeechError(code)).toBe(false);
    }
  );
});
