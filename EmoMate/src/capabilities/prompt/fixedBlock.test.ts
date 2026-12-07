import { buildFixedBlock, formatCapabilities, REPLY_FORMAT } from './fixedBlock';

describe('fixed block', () => {
  it('describes real abilities only', () => {
    const text = formatCapabilities({ canSpeak: true });
    expect(text).toContain('你平时看不到画面');
    expect(text).not.toMatch(/语调|生气|Claude Vision/);
    expect(formatCapabilities({ canSpeak: false })).not.toContain('你说的话会被读出来');
  });
  it('fixed block: personality, abilities, story, reply format in order', () => {
    const t = buildFixedBlock({ personality: 'P', canSpeak: true, backgroundStory: 'S' });
    expect(t.indexOf('P')).toBeLessThan(t.indexOf('# 你能做什么'));
    expect(t.indexOf('# 你能做什么')).toBeLessThan(t.indexOf('S'));
    expect(t.indexOf('S')).toBeLessThan(t.indexOf('# 回复里的隐藏标签'));
  });
  it('reply format holds every hidden tag once', () => {
    for (const tag of ['<observation>', '<mentioned>', '<seen>', '<asked>', '.face=', '<profile>']) {
      expect(REPLY_FORMAT).toContain(tag);
    }
    expect(REPLY_FORMAT).not.toContain('# 记下资料');
  });
});
