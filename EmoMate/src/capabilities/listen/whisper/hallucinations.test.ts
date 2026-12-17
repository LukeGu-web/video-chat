import { isLikelyHallucination } from './hallucinations';

describe('isLikelyHallucination', () => {
  it.each([
    '请不吝点赞 订阅 转发 打赏 支持明镜与点点栏目',
    '欢迎订阅我们的频道!',
    '字幕by索兰娅',
    '感谢观看',
    'Thanks for watching!',
    '点赞订阅',
  ])('drops outro boilerplate: %s', (text) => {
    expect(isLikelyHallucination(text)).toBe(true);
  });

  it.each([
    '我订阅了一个新的播客',
    'Slack上同事一直在找我',
    '昨天我问了ChatGPT一个问题。',
    '给这个视频点个赞吧',
    '你看我刚关注了一个频道',
    '',
  ])('keeps ordinary sentences: %s', (text) => {
    expect(isLikelyHallucination(text)).toBe(false);
  });
});
