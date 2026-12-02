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
});
