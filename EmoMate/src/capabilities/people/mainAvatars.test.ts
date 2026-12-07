import type { PersonPhoto } from './types';
import { ME_ID } from './types';

const mockKV = new Map<string, unknown>();
jest.mock('./peopleKV', () => ({
  loadKV: (key: string, fallback: unknown) => (mockKV.has(key) ? mockKV.get(key) : fallback),
  saveKV: (key: string, value: unknown) => void mockKV.set(key, value),
}));

let mockGallery: { photoId: string; faceIndex: number; personId: string | null; embedding: Float32Array }[] = [];
let mockNoFace = new Set<string>();
jest.mock('./recognition/gallerySync', () => ({
  getGallery: () => mockGallery,
  hasNoFace: (id: string) => mockNoFace.has(id),
}));

let mockPhotos: PersonPhoto[] = [];
jest.mock('../../store/peopleStore', () => ({
  usePeopleStore: { getState: () => ({ photos: mockPhotos }) },
}));

import {
  MAIN_AVATAR_CHECK_KEY,
  canDeletePhoto,
  findOutlierAvatars,
  runMainAvatarCheckOnce,
} from './mainAvatars';

const photo = (id: string, personId: string): PersonPhoto => ({
  id,
  personId,
  uri: `file://${id}.jpg`,
  faceUris: [],
  singleFace: true,
  sourceMomentId: null,
  createdAt: 0,
});
const emb = (photoId: string, v: number[]) => ({ photoId, embedding: new Float32Array(v) });
const face = (photoId: string, v: number[], personId: string | null = ME_ID) => ({
  photoId,
  faceIndex: 0,
  personId,
  embedding: new Float32Array(v),
});

beforeEach(() => {
  mockKV.clear();
  mockGallery = [];
  mockPhotos = [];
  mockNoFace = new Set();
});

describe('canDeletePhoto', () => {
  it('the main user keeps the last avatar', () => {
    expect(canDeletePhoto(photo('a', ME_ID), [photo('a', ME_ID)])).toBe(false);
    expect(canDeletePhoto(photo('a', ME_ID), [photo('a', ME_ID), photo('b', ME_ID)])).toBe(true);
    expect(canDeletePhoto(photo('c', 'p1'), [photo('c', 'p1')])).toBe(true);
  });
  it('only counts the main user\'s own photos', () => {
    expect(canDeletePhoto(photo('a', ME_ID), [photo('a', ME_ID), photo('c', 'p1')])).toBe(false);
  });
});

describe('findOutlierAvatars', () => {
  it('flags an avatar unlike all the others, needs at least 3', () => {
    const me = [emb('a', [1, 0]), emb('b', [0.95, 0.1]), emb('c', [0, 1])];
    expect(findOutlierAvatars(me)).toEqual(['c']);
    expect(findOutlierAvatars(me.slice(1))).toEqual([]);
  });
  it('flags nothing when all look alike', () => {
    expect(findOutlierAvatars([emb('a', [1, 0]), emb('b', [0.9, 0.1]), emb('c', [1, 0.1])])).toEqual([]);
  });
});

describe('runMainAvatarCheckOnce', () => {
  it('completes when a photo is known to have no face, checking the embedded ones', () => {
    mockPhotos = [photo('a', ME_ID), photo('b', ME_ID), photo('c', ME_ID), photo('d', ME_ID)];
    mockNoFace = new Set(['d']);
    mockGallery = [face('a', [1, 0]), face('b', [0.95, 0.1]), face('c', [0, 1])];
    expect(runMainAvatarCheckOnce()).toEqual({ flagged: ['c'] });
    expect(mockKV.get(MAIN_AVATAR_CHECK_KEY)).toEqual({ done: true, flagged: ['c'] });
  });
  it('does not complete when every photo is face-less', () => {
    mockPhotos = [photo('a', ME_ID)];
    mockNoFace = new Set(['a']);
    runMainAvatarCheckOnce();
    expect(mockKV.has(MAIN_AVATAR_CHECK_KEY)).toBe(false);
  });
  it('does not mark the check done while the gallery is empty or incomplete', () => {
    mockPhotos = [photo('a', ME_ID), photo('b', ME_ID), photo('c', ME_ID)];
    expect(runMainAvatarCheckOnce()).toEqual({ flagged: [] });
    expect(mockKV.has(MAIN_AVATAR_CHECK_KEY)).toBe(false);
    mockGallery = [face('a', [1, 0]), face('b', [0.95, 0.1])];
    expect(runMainAvatarCheckOnce()).toEqual({ flagged: [] });
    expect(mockKV.has(MAIN_AVATAR_CHECK_KEY)).toBe(false);
  });
  it('runs once, stores the result and later returns it minus deleted photos', () => {
    mockPhotos = [photo('a', ME_ID), photo('b', ME_ID), photo('c', ME_ID)];
    mockGallery = [face('a', [1, 0]), face('b', [0.95, 0.1]), face('c', [0, 1]), face('x', [0, 1], 'p1')];
    expect(runMainAvatarCheckOnce()).toEqual({ flagged: ['c'] });
    expect(mockKV.get(MAIN_AVATAR_CHECK_KEY)).toEqual({ done: true, flagged: ['c'] });
    // Not re-run: a changed gallery does not change the result
    mockGallery = [];
    expect(runMainAvatarCheckOnce()).toEqual({ flagged: ['c'] });
    mockPhotos = [photo('a', ME_ID), photo('b', ME_ID)];
    expect(runMainAvatarCheckOnce()).toEqual({ flagged: [] });
  });
});
