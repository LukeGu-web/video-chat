import { detectIntroducePhrase } from './introducePhrases';

describe('detectIntroducePhrase', () => {
  it('detects introductions', () => {
    ['这是我妹妹', '这位是老王', '给你介绍一下', '跟兰兰打个招呼', '这是我朋友小李'].forEach((t) =>
      expect(detectIntroducePhrase(t, [])).toBe(true)
    );
  });

  it('detects a known name arriving', () => {
    expect(detectIntroducePhrase('小雨来了', ['小雨'])).toBe(true);
    expect(detectIntroducePhrase('小雨又来了', ['小雨'])).toBe(true);
    expect(detectIntroducePhrase('小雨来了', [])).toBe(false);
  });

  it('ignores ordinary sentences', () => {
    ['这是我昨天买的', '这是什么', '我妹妹下个月结婚'].forEach((t) => expect(detectIntroducePhrase(t, [])).toBe(false));
  });
});
