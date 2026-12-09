import {
  stripActionDescriptions,
  sanitizeTextForTTS,
  hasMeaningfulContent,
  stripVoiceTags,
  hasVoiceTag,
  hasOpenBracket,
  applyEmotionPrefix,
} from './ttsText';

describe('stripActionDescriptions', () => {
  it('removes round and 【】 brackets but keeps square ones', () => {
    expect(stripActionDescriptions('[小声]好的(微笑)呀【挥手】')).toBe('[小声]好的呀');
    expect(stripActionDescriptions('（轻声）嗯')).toBe('嗯');
  });
});

describe('sanitizeTextForTTS', () => {
  it('keeps voice tags', () => {
    expect(sanitizeTextForTTS('[laughing] 好呀~')).toBe('[laughing] 好呀——');
  });
});

describe('hasMeaningfulContent', () => {
  it('ignores tags', () => {
    expect(hasMeaningfulContent('[laughing]~')).toBe(false);
    expect(hasMeaningfulContent('[break]好')).toBe(true);
  });
});

describe('stripVoiceTags', () => {
  it('removes all tags', () => {
    expect(stripVoiceTags('[小声] 其实[break]我也想你')).toBe('其实我也想你');
  });
  it('drops an unclosed bracket at the end', () => {
    expect(stripVoiceTags('好的[小')).toBe('好的');
  });
});

describe('hasVoiceTag / hasOpenBracket', () => {
  it('detects tags and open brackets', () => {
    expect(hasVoiceTag('[break]好')).toBe(true);
    expect(hasVoiceTag('好')).toBe(false);
    expect(hasOpenBracket('[笑着')).toBe(true);
    expect(hasOpenBracket('[笑着]呀')).toBe(false);
  });
});

describe('applyEmotionPrefix', () => {
  it('adds the prefix only without her own tag', () => {
    expect(applyEmotionPrefix('好呀', '[excited]')).toBe('[excited] 好呀');
    expect(applyEmotionPrefix('[小声]好呀', '[excited]')).toBe('[小声]好呀');
    expect(applyEmotionPrefix('好呀', '')).toBe('好呀');
  });
});
