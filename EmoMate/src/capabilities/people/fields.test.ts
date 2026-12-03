import { ME_FIELDS, OTHER_FIELDS, FIELD_LABELS, displayName } from './fields';

describe('fields', () => {
  it('lists nine fields for me and five for others', () => {
    expect(ME_FIELDS).toEqual(['name', 'gender', 'age', 'birthday', 'city', 'occupation', 'maritalStatus', 'likes', 'dislikes']);
    expect(OTHER_FIELDS).toEqual(['name', 'relation', 'gender', 'age', 'occupation']);
    expect(FIELD_LABELS.maritalStatus).toBe('婚姻状况');
  });

  it('displayName falls back to the first alias, then 未命名', () => {
    const base = { id: 'p1', isMe: false, fields: {}, createdAt: 0, updatedAt: 0, lastMentionedAt: null };
    expect(displayName({ ...base, aliases: ['我妹'] })).toBe('我妹');
    expect(displayName({ ...base, aliases: [] })).toBe('未命名');
    expect(
      displayName({
        ...base,
        aliases: ['我妹'],
        fields: { name: { value: '小雨', source: 'ai', state: 'normal', updatedAt: 1 } },
      })
    ).toBe('小雨');
  });
});
