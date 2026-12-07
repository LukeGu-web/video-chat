import { photoOverridden, resolveFaceTags } from './faceTag';

describe('resolveFaceTags', () => {
  it('assigns a face to an existing person', () => {
    expect(resolveFaceTags(['p3.face=f2'], {}, ['f1', 'f2'], [], null)).toEqual([{ personId: 'p3', label: 'f2' }]);
  });

  it('assigns a face to a person created in the same reply', () => {
    expect(resolveFaceTags(['new.name=老王', 'new.face=f3'], { new: 'p9' }, ['f3'], ['f3'], null)).toEqual([
      { personId: 'p9', label: 'f3' },
    ]);
  });

  it('ignores labels that were not in the prompt', () => {
    expect(resolveFaceTags(['p3.face=f7'], {}, ['f1'], [], null)).toEqual([]);
  });

  it('ignores a new person that was not created', () => {
    expect(resolveFaceTags(['new2.face=f1'], {}, ['f1'], ['f1'], null)).toEqual([]);
  });

  it('gives the only stranger to a new person whose photo is marked', () => {
    expect(resolveFaceTags(['new.name=老王', 'new.photo=1'], { new: 'p9' }, ['f1', 'f2'], ['f2'], null)).toEqual([
      { personId: 'p9', label: 'f2' },
    ]);
  });

  it('does not guess between two strangers', () => {
    expect(resolveFaceTags(['new.photo=1'], { new: 'p9' }, ['f1', 'f2'], ['f1', 'f2'], null)).toEqual([]);
  });

  it('gives a face to one person only', () => {
    expect(resolveFaceTags(['p1.face=f1', 'p2.face=f1'], {}, ['f1'], [], null)).toEqual([{ personId: 'p1', label: 'f1' }]);
  });
});

describe('photoOverridden', () => {
  it('is true for a person who got a face crop', () => {
    expect(photoOverridden([{ personId: 'p9', label: 'f2' }], 'p9')).toBe(true);
    expect(photoOverridden([{ personId: 'p9', label: 'f2' }], 'p1')).toBe(false);
  });
});

describe('resolveFaceTags with a first meeting', () => {
  it('me.face resolves for the first-meeting face even though it is not offered as a person', () => {
    expect(resolveFaceTags(['me.face=f1'], {}, [], [], 'f1')).toEqual([{ personId: 'me', label: 'f1' }]);
  });
  it('nobody but the main user can take the first-meeting face', () => {
    expect(resolveFaceTags(['p3.face=f1'], {}, ['f1'], [], 'f1')).toEqual([]);
    expect(resolveFaceTags(['new.name=老王', 'new.face=f1'], { new: 'p9' }, ['f1'], ['f1'], 'f1')).toEqual([]);
    expect(resolveFaceTags(['new.photo=1'], { new: 'p9' }, ['f1'], ['f1'], 'f1')).toEqual([]);
  });
});
