import { buildProfileTagRules, formatPeopleBlock } from './peoplePrompt';
import { entry, person } from './testPeople';
import type { PersonNote } from './types';

const DAY = 24 * 60 * 60 * 1000;
const NOW = 100 * DAY;

describe('formatPeopleBlock', () => {
  it('lists my filled fields and recent notes', () => {
    const me = person('me', { name: entry('Luke'), occupation: entry('设计师'), likes: entry(['吉他', '猫']) });
    const notes: PersonNote[] = [{ id: 1, personId: 'me', text: '最近在学吉他', source: 'ai', createdAt: 1 }];
    const text = formatPeopleBlock([me], notes, NOW);
    expect(text).toContain('## 关于用户');
    expect(text).toContain('称呼: Luke');
    expect(text).toContain('职业: 设计师');
    expect(text).toContain('喜欢的: 吉他、猫');
    expect(text).toContain('最近在学吉他');
  });

  it('lists recent people with aliases and relation', () => {
    const yu = person('p1', { name: entry('小雨'), relation: entry('妹妹'), gender: entry('女'), age: entry('25') }, ['我妹'], {
      lastMentionedAt: NOW - DAY,
    });
    const text = formatPeopleBlock([person('me'), yu], [], NOW);
    expect(text).toContain('## 用户身边的人');
    expect(text).toContain('小雨(我妹)[p1]— 妹妹,女,25');
  });

  it('leaves out people not mentioned for over seven days', () => {
    const old = person('p1', { name: entry('老王') }, [], { lastMentionedAt: NOW - 8 * DAY, updatedAt: NOW - 8 * DAY });
    expect(formatPeopleBlock([person('me'), old], [], NOW)).not.toContain('老王');
  });

  it('caps people at fifteen', () => {
    const many = Array.from({ length: 20 }, (_, i) =>
      person(`p${i}`, { name: entry(`人${i}`) }, [], { lastMentionedAt: NOW - i })
    );
    const lines = formatPeopleBlock(many, [], NOW).split('\n').filter((l) => l.startsWith('- 人'));
    expect(lines).toHaveLength(15);
  });

  it('lists declined fields under 不要问', () => {
    const me = person('me', { age: entry(null, { source: 'user', state: 'declined' }) });
    const text = formatPeopleBlock([me], [], NOW);
    expect(text).toContain('## 不要问');
    expect(text).toContain('用户的年龄');
  });

  it('returns empty when nothing is known', () => {
    expect(formatPeopleBlock([person('me')], [], NOW)).toBe('');
  });
});

describe('buildProfileTagRules', () => {
  it('explains the profile tag with field keys and the append form', () => {
    const text = buildProfileTagRules();
    expect(text).toContain('<profile>');
    expect(text).toContain('me.name');
    expect(text).toContain('me.maritalStatus');
    expect(text).toContain('+=');
    expect(text).toContain('只记用户这句话里明确说出的');
    expect(text).not.toContain('# 记下资料');
  });

  it('explains how to create an introduced person and mark who is in the photo', () => {
    const text = buildProfileTagRules();
    expect(text).toContain('new.name=');
    expect(text).toContain('new.relation=');
    expect(text).toContain('.photo=1');
  });
});
