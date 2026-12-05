import { freshCaptureTrigger } from './pickMoment';

describe('freshCaptureTrigger', () => {
  it('takes no photo for ordinary talk', () => {
    expect(freshCaptureTrigger({ text: '今天好累' })).toBeNull();
    expect(freshCaptureTrigger({ text: '天好蓝' })).toBeNull();
  });

  it('takes a keyword photo when the user asks her to look', () => {
    expect(freshCaptureTrigger({ text: '你看这是什么' })).toBe('keyword');
    expect(freshCaptureTrigger({ text: '这是什么' })).toBe('keyword');
  });

  it('returns introduce for an introduction', () => {
    expect(freshCaptureTrigger({ text: '这是我妹妹' })).toBe('introduce');
    expect(freshCaptureTrigger({ text: '小雨来了', namesNeedingPhoto: ['小雨'] })).toBe('introduce');
  });

  it('prefers introduce over keyword', () => {
    expect(freshCaptureTrigger({ text: '看看这个,这是我朋友小李' })).toBe('introduce');
  });
});
