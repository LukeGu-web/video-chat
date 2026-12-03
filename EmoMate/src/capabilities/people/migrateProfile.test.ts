import { migrateProfile } from './migrateProfile';

describe('migrateProfile', () => {
  it('moves name and occupation into fields and tags into notes', () => {
    const { me, notes } = migrateProfile(
      { name: 'Luke', occupation: '设计师', tags: ['夜猫子'], preferredLanguage: 'zh' },
      100
    );
    expect(me.id).toBe('me');
    expect(me.isMe).toBe(true);
    expect(me.fields.name).toEqual({ value: 'Luke', source: 'ai', state: 'normal', updatedAt: 100 });
    expect(me.fields.occupation?.value).toBe('设计师');
    expect(notes).toEqual(['夜猫子']);
  });

  it('creates an empty me when the old profile is empty', () => {
    const { me, notes } = migrateProfile({ tags: [], preferredLanguage: 'zh' }, 1);
    expect(me.fields).toEqual({});
    expect(notes).toEqual([]);
  });
});
