import { profileEntriesToOps, withoutMainUserEntries } from './profileTag';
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

describe('profileEntriesToOps: new people and photos', () => {
  it('creates a new person before setting its fields', () => {
    expect(profileEntriesToOps(['new.name=小美', 'new.relation=妻子', 'new.age=35'], people)).toEqual([
      { op: 'add_person', tempId: 'new', name: '小美', relation: '妻子' },
      { op: 'set_field', personId: 'new', field: 'age', value: '35' },
    ]);
  });

  it('uses the relation as the name when no name is given', () => {
    expect(profileEntriesToOps(['new.relation=妻子'], people)).toEqual([
      { op: 'add_person', tempId: 'new', name: '妻子', relation: '妻子' },
    ]);
  });

  it('keeps numbered new people apart', () => {
    const ops = profileEntriesToOps(['new.name=老婆', 'new2.name=妈妈'], people);
    expect(ops).toEqual([
      { op: 'add_person', tempId: 'new', name: '老婆' },
      { op: 'add_person', tempId: 'new2', name: '妈妈' },
    ]);
  });

  it('attaches the photo to the one person marked in it', () => {
    expect(profileEntriesToOps(['new.name=老婆', 'new.photo=1'], people, 'm1')).toEqual([
      { op: 'add_person', tempId: 'new', name: '老婆' },
      { op: 'attach_photo', personId: 'new', momentId: 'm1' },
    ]);
    expect(profileEntriesToOps(['p1.photo=1'], people, 'm1')).toEqual([
      { op: 'attach_photo', personId: 'p1', momentId: 'm1' },
    ]);
  });

  it('does not attach a photo without a photo, for two people, or for the user', () => {
    expect(profileEntriesToOps(['p1.photo=1'], people)).toEqual([]);
    expect(profileEntriesToOps(['p1.photo=1', 'new.name=老婆', 'new.photo=1'], people, 'm1')).toEqual([
      { op: 'add_person', tempId: 'new', name: '老婆' },
    ]);
    expect(profileEntriesToOps(['me.photo=1'], people, 'm1')).toEqual([]);
  });
});

describe('withoutMainUserEntries', () => {
  const entries = ['me.name=小王', 'me.hobbies+=画画', '[p3].face=f2', 'new.name=Tracy', 'meow.name=x'];
  it('drops me.* entries when someone else is the speaker', () => {
    expect(withoutMainUserEntries(entries, true)).toEqual(['[p3].face=f2', 'new.name=Tracy', 'meow.name=x']);
  });
  it('keeps everything when the main user may be the speaker', () => {
    expect(withoutMainUserEntries(entries, false)).toEqual(entries);
  });
  it('tolerates spaces before the id', () => {
    expect(withoutMainUserEntries([' me.name=小王'], true)).toEqual([]);
  });
});
