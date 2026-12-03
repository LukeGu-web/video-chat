import { profileEntriesToOps } from './profileTag';
import { entry, person } from './testPeople';

const people = [person('me', { likes: entry(['吉他']) }), person('p1', { name: entry('小雨') })];

describe('profileEntriesToOps', () => {
  it('turns single values into set_field ops', () => {
    expect(profileEntriesToOps(['me.name=Luke', 'p1.age = 25 '], people)).toEqual([
      { op: 'set_field', personId: 'me', field: 'name', value: 'Luke' },
      { op: 'set_field', personId: 'p1', field: 'age', value: '25' },
    ]);
  });

  it('appends to a list field with += and keeps existing items', () => {
    expect(profileEntriesToOps(['me.likes+=猫', 'me.likes+=吉他'], people)).toEqual([
      { op: 'set_field', personId: 'me', field: 'likes', value: ['吉他', '猫'] },
    ]);
  });

  it('splits a list field set with =', () => {
    expect(profileEntriesToOps(['me.dislikes=香菜、榴莲, 堵车'], people)).toEqual([
      { op: 'set_field', personId: 'me', field: 'dislikes', value: ['香菜', '榴莲', '堵车'] },
    ]);
  });

  it('drops unknown fields, unparsable entries and empty values', () => {
    expect(profileEntriesToOps(['me.height=180', 'name=Luke', 'me.name=', 'garbage', 'me.name+=Luke'], people)).toEqual([]);
  });
});
