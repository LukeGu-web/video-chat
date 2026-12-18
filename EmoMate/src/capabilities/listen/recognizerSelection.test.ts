import { pickRecognizer } from './recognizerSelection';

describe('pickRecognizer', () => {
  it('uses Whisper when idle and usable', () => {
    expect(pickRecognizer('ios', true, false)).toBe('whisper');
  });

  it('uses iOS when idle and Whisper is not usable', () => {
    expect(pickRecognizer('whisper', false, false)).toBe('ios');
  });

  it('does not switch while listening', () => {
    expect(pickRecognizer('ios', true, true)).toBe('ios');
    expect(pickRecognizer('whisper', false, true)).toBe('whisper');
    expect(pickRecognizer('whisper', false, false)).toBe('ios');
  });
});
