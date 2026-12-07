import { ME_ID, type PersonPhoto } from '../capabilities/people';

const mockDeletePhotoRow = jest.fn();
const mockDeletePhotoFiles = jest.fn();
let mockPhotoRows: PersonPhoto[] = [];

jest.mock('../capabilities/people/peopleDatabase', () => ({
  deleteNote: jest.fn(),
  deletePersonRows: jest.fn(),
  deletePhotoRow: (id: string) => mockDeletePhotoRow(id),
  insertNote: jest.fn(),
  loadNotes: () => [],
  loadPeople: () => [],
  insertPhoto: jest.fn(),
  loadPhotos: () => mockPhotoRows,
  movePersonData: jest.fn(),
  savePerson: jest.fn(),
}));
jest.mock('../capabilities/people/personFiles', () => ({
  deletePersonDir: jest.fn(),
  deletePhotoFiles: (p: PersonPhoto) => mockDeletePhotoFiles(p),
  movePhotoFiles: jest.fn(),
}));
jest.mock('../capabilities/people/peopleKV', () => ({ loadKV: (_k: string, f: unknown) => f, saveKV: jest.fn() }));
jest.mock('../capabilities/people/recognition/gallerySync', () => ({ getGallery: () => [] }));
// immer is ESM-only here; a mutate-in-place stand-in is enough for these tests
jest.mock('zustand/middleware/immer', () => ({
  immer: (init: any) => (set: any, get: any, api: any) =>
    init(
      (fn: any) => (typeof fn === 'function' ? set((state: any) => { fn(state); return { ...state }; }) : set(fn)),
      get,
      api
    ),
}));
jest.mock('./memoryStore', () => ({ useMemoryStore: { getState: () => ({}) } }));

import { usePeopleStore } from './peopleStore';

const photo = (id: string, personId: string): PersonPhoto => ({
  id,
  personId,
  uri: `file://${id}.jpg`,
  faceUris: [],
  singleFace: true,
  sourceMomentId: null,
  createdAt: 0,
});

describe('peopleStore.removePhoto', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("refuses the main user's last avatar", () => {
    mockPhotoRows = [photo('a', ME_ID), photo('c', 'p1')];
    usePeopleStore.getState().reload();
    usePeopleStore.getState().removePhoto('a');
    expect(mockDeletePhotoRow).not.toHaveBeenCalled();
    expect(mockDeletePhotoFiles).not.toHaveBeenCalled();
    expect(usePeopleStore.getState().photos.map((p) => p.id)).toContain('a');
  });

  it('deletes a main user avatar when another remains, and other people\'s last photo', () => {
    mockPhotoRows = [photo('a', ME_ID), photo('b', ME_ID), photo('c', 'p1')];
    usePeopleStore.getState().reload();
    usePeopleStore.getState().removePhoto('a');
    usePeopleStore.getState().removePhoto('c');
    expect(mockDeletePhotoRow).toHaveBeenCalledWith('a');
    expect(mockDeletePhotoRow).toHaveBeenCalledWith('c');
  });
});
