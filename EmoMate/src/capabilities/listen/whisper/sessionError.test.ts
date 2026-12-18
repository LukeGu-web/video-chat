import { sessionErrorMessage } from './sessionError';

describe('sessionErrorMessage', () => {
  it('tells the user about a denied mic permission', () => {
    expect(sessionErrorMessage({ transcript: '', fatalError: true, durationMs: 0, errorCode: null })).toBe(
      '麦克风权限未授予，请在设置中开启',
    );
  });

  it('names non-fatal error codes', () => {
    expect(sessionErrorMessage({ transcript: '', fatalError: false, durationMs: 0, errorCode: 'whisper-failed' })).toBe(
      'Speech recognition error: whisper-failed',
    );
  });

  it('is empty for a clean session', () => {
    expect(sessionErrorMessage({ transcript: 'hi', fatalError: false, durationMs: 2000, errorCode: null })).toBeNull();
  });
});
