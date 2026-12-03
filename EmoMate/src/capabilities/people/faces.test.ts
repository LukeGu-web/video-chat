import { choosePhotoSlot, pickClearFaces } from './faces';
import type { PersonPhoto } from './types';

const face = (width: number, yawAngle = 0) => ({ bounds: { x: 10, y: 10, width, height: width }, yawAngle });

describe('pickClearFaces', () => {
  it('keeps large frontal faces', () => {
    expect(pickClearFaces([face(250, 10)], 1000)).toEqual([{ x: 10, y: 10, width: 250, height: 250 }]);
  });

  it('drops small or turned faces', () => {
    expect(pickClearFaces([face(150), face(300, 40)], 1000)).toEqual([]);
  });

  it('keeps both faces of a two-person photo', () => {
    expect(pickClearFaces([face(250), face(300, -20)], 1000)).toHaveLength(2);
  });
});

const photo = (id: string, singleFace: boolean, createdAt: number): PersonPhoto => ({
  id,
  personId: 'p1',
  uri: `${id}.jpg`,
  faceUris: [],
  singleFace,
  sourceMomentId: null,
  createdAt,
});

describe('choosePhotoSlot', () => {
  it('adds while there are fewer than five photos', () => {
    expect(choosePhotoSlot([photo('a', true, 1)], true)).toEqual({ action: 'add' });
  });

  it('skips when five single-face photos are stored', () => {
    const full = [1, 2, 3, 4, 5].map((i) => photo(`p${i}`, true, i));
    expect(choosePhotoSlot(full, true)).toEqual({ action: 'skip' });
  });

  it('replaces the oldest group photo with a single-face photo', () => {
    const full = [photo('a', true, 1), photo('b', false, 3), photo('c', false, 2), photo('d', true, 4), photo('e', true, 5)];
    expect(choosePhotoSlot(full, true)).toEqual({ action: 'replace', photoId: 'c' });
  });

  it('skips a group photo when full', () => {
    const full = [photo('a', false, 1), photo('b', false, 2), photo('c', true, 3), photo('d', true, 4), photo('e', true, 5)];
    expect(choosePhotoSlot(full, false)).toEqual({ action: 'skip' });
  });
});

describe('namesNeedingPhoto', () => {
  const { namesNeedingPhoto } = require('./faces');
  const { person, entry } = require('./testPeople');

  it('lists names and aliases of people without a single-face photo, never me', () => {
    const people = [
      person('me', { name: entry('Luke') }),
      person('p1', { name: entry('小雨') }, ['我妹']),
      person('p2', { name: entry('老王') }),
    ];
    const photos = [photo('a', true, 1), { ...photo('b', false, 2), personId: 'p2' }];
    photos[0].personId = 'p2';
    expect(namesNeedingPhoto(people, photos)).toEqual(['小雨', '我妹']);
  });

  it('a person with only group photos still needs one', () => {
    const people = [person('p1', { name: entry('小雨') })];
    expect(namesNeedingPhoto(people, [photo('a', false, 1)])).toEqual(['小雨']);
  });
});
