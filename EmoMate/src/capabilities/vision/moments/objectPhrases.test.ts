import { detectObjectPhrase } from './objectPhrases';

describe('detectObjectPhrase', () => {
  it('detects explicit Chinese show-and-ask phrases', () => {
    expect(detectObjectPhrase('你看这个杯子')).toBe('看这个');
    expect(detectObjectPhrase('这是什么呀')).toBe('这是什么');
  });

  it('detects explicit English phrases', () => {
    expect(detectObjectPhrase('what is this?')).toBe('what is this');
  });

  it('no longer triggers on the old broad scene keywords', () => {
    expect(detectObjectPhrase('这个周末去哪里玩')).toBeNull();
  });

  it('drops over-broad English phrases', () => {
    expect(detectObjectPhrase('this is great')).toBeNull();
    expect(detectObjectPhrase('that is fine')).toBeNull();
  });

  it('detects questions about what the user is holding', () => {
    for (const text of [
      '我手里拿的是什么',
      '你看我手上这个',
      '猜猜我拿着什么',
      '你知道我举着的是啥吗',
    ]) {
      expect(detectObjectPhrase(text)).not.toBeNull();
    }
  });

  it('detects short what-is-it questions', () => {
    for (const text of ['这是啥', '这个是啥呀', '这叫什么', '这啥']) {
      expect(detectObjectPhrase(text)).not.toBeNull();
    }
  });

  it('detects can-you-see questions', () => {
    for (const text of ['你看得到吗', '你能看见这个吗', '看得清吗']) {
      expect(detectObjectPhrase(text)).not.toBeNull();
    }
  });

  it('detects English holding and seeing questions', () => {
    for (const text of ['what am I holding', "what's in my hand", 'can you see this?', 'guess what I have']) {
      expect(detectObjectPhrase(text)).not.toBeNull();
    }
  });

  it('ignores ordinary questions that do not ask to look', () => {
    for (const text of [
      '你在干什么',
      '今天吃什么',
      '我们聊点什么吧',
      '你喜欢什么颜色',
      '这周末干什么',
      '我手上有点疼',
      'what do you think',
      'I am holding up okay',
    ]) {
      expect(detectObjectPhrase(text)).toBeNull();
    }
  });
});
