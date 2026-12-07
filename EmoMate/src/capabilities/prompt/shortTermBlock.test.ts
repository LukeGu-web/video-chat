import { buildShortTermBlock } from './shortTermBlock';

describe('buildShortTermBlock', () => {
  it('is left out when there is nothing short-term', () => {
    expect(buildShortTermBlock({ observations: '' })).toBeUndefined();
  });
  it('shows only the sections that have content', () => {
    const t = buildShortTermBlock({ observations: '[e1] 14:02 Tracy出现了(已提过)' })!;
    expect(t).toContain('## 最近的变化');
    expect(t).not.toContain('## 刚才见过的人');
    expect(t).not.toContain('## 你还不知道的事');
  });
  it('writes all three sections in order', () => {
    const t = buildShortTermBlock({ recentLines: '- [f2] A', observations: 'O', followUp: 'me.age(你的年龄)' })!;
    expect(t.indexOf('## 刚才见过的人')).toBeLessThan(t.indexOf('## 最近的变化'));
    expect(t.indexOf('## 最近的变化')).toBeLessThan(t.indexOf('## 你还不知道的事'));
    expect(t).toContain('最近 30 分钟');
    expect(t).toContain('me.age(你的年龄)');
  });
});
