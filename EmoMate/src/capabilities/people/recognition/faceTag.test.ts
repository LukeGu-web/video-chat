import { photoOverridden, resolveFaceTags } from './faceTag';

describe('resolveFaceTags', () => {
  it('assigns a face to an existing person', () => {
    expect(resolveFaceTags(['p3.face=f2'], {}, ['f1', 'f2'], [])).toEqual([{ personId: 'p3', label: 'f2' }]);
  });

  it('assigns a face to a person created in the same reply', () => {
    expect(resolveFaceTags(['new.name=老王', 'new.face=f3'], { new: 'p9' }, ['f3'], ['f3'])).toEqual([
      { personId: 'p9', label: 'f3' },
    ]);
  });

  it('ignores labels that were not in the prompt', () => {
    expect(resolveFaceTags(['p3.face=f7'], {}, ['f1'], [])).toEqual([]);
  });

  it('ignores a new person that was not created', () => {
    expect(resolveFaceTags(['new2.face=f1'], {}, ['f1'], ['f1'])).toEqual([]);
  });

  it('gives the only stranger to a new person whose photo is marked', () => {
    expect(resolveFaceTags(['new.name=老王', 'new.photo=1'], { new: 'p9' }, ['f1', 'f2'], ['f2'])).toEqual([
      { personId: 'p9', label: 'f2' },
    ]);
  });

  it('does not guess between two strangers', () => {
    expect(resolveFaceTags(['new.photo=1'], { new: 'p9' }, ['f1', 'f2'], ['f1', 'f2'])).toEqual([]);
  });

  it('gives a face to one person only', () => {
    expect(resolveFaceTags(['p1.face=f1', 'p2.face=f1'], {}, ['f1'], [])).toEqual([{ personId: 'p1', label: 'f1' }]);
  });
});

describe('photoOverridden', () => {
  it('is true for a person who got a face crop', () => {
    expect(photoOverridden([{ personId: 'p9', label: 'f2' }], 'p9')).toBe(true);
    expect(photoOverridden([{ personId: 'p9', label: 'f2' }], 'p1')).toBe(false);
  });
});

describe('resolveFaceTags and the main user', () => {
  it('me.face is ignored and does not block the face for others', () => {
    expect(resolveFaceTags(['me.face=f1'], {}, ['f1'], ['f1'])).toEqual([]);
    expect(resolveFaceTags(['me.face=f1', 'p3.face=f1'], {}, ['f1'], [])).toEqual([{ personId: 'p3', label: 'f1' }]);
  });
});
