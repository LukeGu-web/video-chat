import { buildFollowUpPrompt, canFollowUp, initialFollowUpState, listAskable, recordTurn } from './followUp';
import { entry, person } from './testPeople';

const DAY = 24 * 60 * 60 * 1000;
const NOW = 100 * DAY;

describe('follow-up questions', () => {
  it('allows a follow-up only after ten turns', () => {
    expect(canFollowUp(initialFollowUpState)).toBe(true);
    expect(canFollowUp({ ...initialFollowUpState, turnsSinceAsk: 9 })).toBe(false);
    expect(canFollowUp({ ...initialFollowUpState, turnsSinceAsk: 10 })).toBe(true);
  });

  it('recordTurn resets the counter when something was asked', () => {
    const asked = recordTurn(initialFollowUpState, ['me.occupation'], NOW);
    expect(asked.turnsSinceAsk).toBe(0);
    expect(asked.asks['me.occupation']).toEqual({ count: 1, lastAt: NOW });
    expect(recordTurn(asked, [], NOW).turnsSinceAsk).toBe(1);
  });

  it('lists empty fields of me and recent people, not declined or user fields', () => {
    const me = person('me', {
      name: entry('Luke'),
      age: entry(null, { source: 'user', state: 'declined' }),
      city: entry(null, { source: 'user' }),
    });
    const yu = person('p1', { name: entry('小雨'), relation: entry('妹妹') }, [], { lastMentionedAt: NOW - DAY });
    const old = person('p2', { name: entry('老王') }, [], { lastMentionedAt: NOW - 30 * DAY, updatedAt: NOW - 30 * DAY });
    const keys = listAskable([me, yu, old], initialFollowUpState, NOW).map((a) => a.key);
    expect(keys).toContain('me.occupation');
    expect(keys).toContain('p1.age');
    expect(keys).not.toContain('me.name');
    expect(keys).not.toContain('me.age');
    expect(keys).not.toContain('me.city');
    expect(keys.some((k) => k.startsWith('p2.'))).toBe(false);
    expect(listAskable([me, yu], initialFollowUpState, NOW).find((a) => a.key === 'p1.age')?.label).toBe('小雨的年龄');
    expect(listAskable([me], initialFollowUpState, NOW).find((a) => a.key === 'me.occupation')?.label).toBe('用户的职业');
  });

  it('stops listing a field asked twice, for seven days', () => {
    const me = person('me');
    const state = { turnsSinceAsk: 10, asks: { 'me.occupation': { count: 2, lastAt: NOW - DAY } } };
    expect(listAskable([me], state, NOW).map((a) => a.key)).not.toContain('me.occupation');
    expect(listAskable([me], state, NOW + 7 * DAY).map((a) => a.key)).toContain('me.occupation');
  });

  it('prompt says to ask only when the topic fits, one at a time, and to write the asked tag', () => {
    const text = buildFollowUpPrompt([{ key: 'me.occupation', label: '你的职业' }])!;
    expect(text).toContain('你的职业');
    expect(text).toContain('me.occupation');
    expect(text).toContain('<asked>');
    expect(text).toContain('不相关就别问');
    expect(text).toContain('一次最多问一个');
    expect(buildFollowUpPrompt([])).toBeUndefined();
  });
});
