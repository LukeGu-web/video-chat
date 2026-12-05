import { applyMemoryOps } from './applyMemoryOps';
import { entry, person } from './testPeople';
import type { PersonNote } from './types';

const NOW = 1000;
let n = 0;
const newId = () => `new${++n}`;
beforeEach(() => {
  n = 0;
});

describe('applyMemoryOps', () => {
  it('sets an empty field and marks it ai', () => {
    const out = applyMemoryOps([person('me')], [], [{ op: 'set_field', personId: 'me', field: 'occupation', value: '设计师' }], NOW, newId);
    expect(out.people).toHaveLength(1);
    expect(out.people[0].fields.occupation).toEqual({ value: '设计师', source: 'ai', state: 'normal', updatedAt: NOW });
    expect(out.people[0].lastMentionedAt).toBe(NOW);
  });

  it('never overwrites a user field or a declined field', () => {
    const me = person('me', {
      occupation: entry('老师', { source: 'user' }),
      age: entry(null, { source: 'user', state: 'declined' }),
    });
    const out = applyMemoryOps(
      [me],
      [],
      [
        { op: 'set_field', personId: 'me', field: 'occupation', value: '设计师' },
        { op: 'set_field', personId: 'me', field: 'age', value: '30' },
      ],
      NOW,
      newId
    );
    expect(out.people).toEqual([]);
  });

  it('skips a set_field whose value is unchanged', () => {
    const me = person('me', { occupation: entry('设计师') });
    const out = applyMemoryOps([me], [], [{ op: 'set_field', personId: 'me', field: 'occupation', value: '设计师' }], NOW, newId);
    expect(out.people).toEqual([]);
  });

  it('resolves temp ids and drops unknown ids', () => {
    const out = applyMemoryOps(
      [person('me')],
      [],
      [
        { op: 'add_person', tempId: 't1', name: '小雨', relation: '妹妹' },
        { op: 'add_note', personId: 't1', text: '下个月结婚' },
        { op: 'add_note', personId: 'nope', text: '不该出现' },
      ],
      NOW,
      newId
    );
    expect(out.people).toHaveLength(1);
    const yu = out.people[0];
    expect(yu.id).toBe('new1');
    expect(yu.isMe).toBe(false);
    expect(yu.fields.name?.value).toBe('小雨');
    expect(yu.fields.relation?.value).toBe('妹妹');
    expect(out.notes).toEqual([{ personId: 'new1', text: '下个月结婚', source: 'ai', createdAt: NOW }]);
  });

  it('add_person merges into an existing alias', () => {
    const yu = person('p1', { name: entry('小雨') }, ['我妹']);
    const out = applyMemoryOps(
      [person('me'), yu],
      [],
      [
        { op: 'add_person', tempId: 't1', name: '我妹' },
        { op: 'add_note', personId: 't1', text: '喜欢猫' },
      ],
      NOW,
      newId
    );
    expect(out.people.every((p) => p.id !== 'new1')).toBe(true);
    expect(out.notes).toEqual([{ personId: 'p1', text: '喜欢猫', source: 'ai', createdAt: NOW }]);
  });

  it('add_person with the same name but a different relation creates a new person', () => {
    const girl = person('p1', { name: entry('女儿'), relation: entry('女儿') }, ['老婆']);
    const out = applyMemoryOps(
      [person('me'), girl],
      [],
      [
        { op: 'add_person', tempId: 't1', name: '老婆', relation: '妻子' },
        { op: 'attach_photo', personId: 't1', momentId: 'm1' },
      ],
      NOW,
      newId
    );
    expect(out.people.map((p) => p.id)).toEqual(['new1']);
    expect(out.photos).toEqual([{ personId: 'new1', momentId: 'm1' }]);
  });

  it('add_person with a new name for nobody creates one person', () => {
    const out = applyMemoryOps([person('me')], [], [{ op: 'add_person', tempId: 't1', name: '老王' }], NOW, newId);
    expect(out.people.map((p) => p.id)).toEqual(['new1']);
  });

  it('add_alias ignores an alias the person already has or that equals the name', () => {
    const yu = person('p1', { name: entry('小雨') }, ['我妹']);
    const out = applyMemoryOps(
      [yu],
      [],
      [
        { op: 'add_alias', personId: 'p1', alias: '我妹' },
        { op: 'add_alias', personId: 'p1', alias: ' 小雨 ' },
      ],
      NOW,
      newId
    );
    expect(out.people).toEqual([]);
    const added = applyMemoryOps([yu], [], [{ op: 'add_alias', personId: 'p1', alias: '雨雨' }], NOW, newId);
    expect(added.people[0].aliases).toEqual(['我妹', '雨雨']);
  });

  it('skips a note equal to an existing note of that person', () => {
    const notes: PersonNote[] = [{ id: 1, personId: 'me', text: '喜欢吉他', source: 'ai', createdAt: 1 }];
    const out = applyMemoryOps([person('me')], notes, [{ op: 'add_note', personId: 'me', text: ' 喜欢吉他 ' }], NOW, newId);
    expect(out.notes).toEqual([]);
  });

  it('passes attach_photo through with the resolved id', () => {
    const out = applyMemoryOps(
      [person('me')],
      [],
      [
        { op: 'add_person', tempId: 't1', name: '小雨' },
        { op: 'attach_photo', personId: 't1', momentId: 'm1' },
      ],
      NOW,
      newId
    );
    expect(out.photos).toEqual([{ personId: 'new1', momentId: 'm1' }]);
  });

  it('returns each changed person once with all changes applied', () => {
    const out = applyMemoryOps(
      [person('me')],
      [],
      [
        { op: 'set_field', personId: 'me', field: 'occupation', value: '设计师' },
        { op: 'set_field', personId: 'me', field: 'city', value: '悉尼' },
      ],
      NOW,
      newId
    );
    expect(out.people).toHaveLength(1);
    expect(out.people[0].fields.city?.value).toBe('悉尼');
    expect(out.people[0].fields.occupation?.value).toBe('设计师');
  });

  it('reports which person each temp id became', () => {
    const out = applyMemoryOps(
      [person('me'), person('p1', { name: entry('小雨') })],
      [],
      [
        { op: 'add_person', tempId: 'new', name: '老王', relation: '同事' },
        { op: 'add_person', tempId: 'new2', name: '小雨' },
      ],
      NOW,
      newId
    );
    expect(out.createdIds).toEqual({ new: 'new1', new2: 'p1' });
  });
});
