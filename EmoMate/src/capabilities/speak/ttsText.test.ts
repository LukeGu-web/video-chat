import {
  stripActionDescriptions,
  sanitizeTextForTTS,
  hasMeaningfulContent,
  stripVoiceTags,
  hasVoiceTag,
  hasOpenBracket,
  applyEmotionPrefix,
  createReplyVoiceTags,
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

describe('createReplyVoiceTags', () => {
  it('keeps at most 2 tags per reply, words still spoken', () => {
    const v = createReplyVoiceTags();
    expect(v.prepare('[小声]一[笑着]二。')).toEqual({ speech: '[小声]一[笑着]二。', display: '一二。' });
    expect(v.prepare('[叹气]三。')).toEqual({ speech: '三。', display: '三。' });
  });
  it('carries a tag-only sentence into the next one', () => {
    const v = createReplyVoiceTags();
    expect(v.prepare('[laughing]~')).toBeNull();
    expect(v.prepare('太好笑了！')).toEqual({ speech: '[laughing] 太好笑了！', display: '太好笑了！' });
  });
  it('flush drops leftover tags', () => {
    const v = createReplyVoiceTags();
    v.prepare('[break]');
    v.flush();
    expect(v.prepare('好。')).toEqual({ speech: '好。', display: '好。' });
  });
  it('passes plain sentences through', () => {
    expect(createReplyVoiceTags().prepare('你好呀')).toEqual({ speech: '你好呀', display: '你好呀' });
  });
});

describe('unclosed and full-width brackets', () => {
  it('drops a cut-off tag at the end from speech too', () => {
    expect(createReplyVoiceTags().prepare('好的[小')).toEqual({ speech: '好的', display: '好的' });
  });
  it('treats a long unclosed [ as a stray character and keeps the words', () => {
    const s = '[小声 其实我也想你，今天真的好开心，明天也要见面呀。';
    expect(hasOpenBracket(s)).toBe(false);
    const words = '小声 其实我也想你，今天真的好开心，明天也要见面呀。';
    expect(createReplyVoiceTags().prepare(s)).toEqual({ speech: words, display: words });
  });
  it('a newline ends an open bracket', () => {
    expect(hasOpenBracket('[小声\n好')).toBe(false);
  });
  it('accepts full-width and mixed brackets as tags', () => {
    expect(createReplyVoiceTags().prepare('［小声］好呀')).toEqual({ speech: '[小声]好呀', display: '好呀' });
    expect(createReplyVoiceTags().prepare('[小声］好呀')).toEqual({ speech: '[小声]好呀', display: '好呀' });
    expect(stripVoiceTags('［小声］好呀')).toBe('好呀');
  });
});

describe('minor bracket cases', () => {
  it('keeps the words of a markdown link instead of taking them as a tag', () => {
    expect(stripActionDescriptions('看[这里](http://a.com)呀')).toBe('看这里呀');
  });
  it('a [ followed by another [ is a stray character, not the start of a tag', () => {
    expect(stripVoiceTags('x[a [b]y')).toBe('xa y');
    expect(createReplyVoiceTags().prepare('x[a [b]y')).toEqual({ speech: 'xa [b]y', display: 'xa y' });
  });
  it('drops empty tags without using a slot', () => {
    expect(createReplyVoiceTags().prepare('[]一[a]二[ ]三[b]四')).toEqual({
      speech: '一[a]二三[b]四',
      display: '一二三四',
    });
  });
  it('tags dropped by flush give their slot back', () => {
    const v = createReplyVoiceTags();
    expect(v.prepare('[a]~')).toBeNull();
    v.flush();
    expect(v.prepare('[b]一[c]二')).toEqual({ speech: '[b]一[c]二', display: '一二' });
  });
});
