import { isFatalSpeechError, isHealthyEmptySession } from './speechErrors';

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

describe('isHealthyEmptySession', () => {
  it('classifies Whisper session codes', () => {
    expect(isHealthyEmptySession(5000, null)).toBe(true);
    expect(isHealthyEmptySession(5000, 'whisper-failed')).toBe(false);
    expect(isHealthyEmptySession(5000, 'mic-failed')).toBe(false);
  });

  it('treats a long session without an error as healthy', () => {
    expect(isHealthyEmptySession(5000, null)).toBe(true);
  });

  it.each(['no-speech', 'speech-timeout', 'aborted'])(
    'treats a long session ending with %s as healthy',
    (code) => {
      expect(isHealthyEmptySession(5000, code)).toBe(true);
    }
  );

  it('treats exactly 1000ms as healthy and 999ms as a failure', () => {
    expect(isHealthyEmptySession(1000, null)).toBe(true);
    expect(isHealthyEmptySession(999, null)).toBe(false);
  });

  it('treats a session that never started (0ms) as a failure', () => {
    expect(isHealthyEmptySession(0, null)).toBe(false);
  });

  it.each(['audio-capture', 'busy', 'interrupted', 'network', 'unknown'])(
    'treats a long session ending with %s as a failure',
    (code) => {
      expect(isHealthyEmptySession(5000, code)).toBe(false);
    }
  );
});
