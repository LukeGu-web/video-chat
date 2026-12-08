const mockMoveSync = jest.fn();
let mockMoveSyncThrows = false;

jest.mock('expo-file-system', () => {
  class File {
    uri: string;
    name: string;
    constructor(...parts: any[]) {
      const joined = parts.map((p) => (typeof p === 'string' ? p : p.uri)).join('/');
      this.uri = joined;
      this.name = joined.split('/').pop() as string;
    }
    // Async move never settles: code that does not use moveSync cannot finish the move
    move() {
      return new Promise(() => {});
    }
    moveSync(dest: File) {
      if (mockMoveSyncThrows) throw new Error('boom');
      mockMoveSync(this.uri, dest.uri);
    }
  }
  class Directory {
    uri: string;
    constructor(...parts: any[]) {
      this.uri = parts.map((p) => (typeof p === 'string' ? p : p.uri)).join('/');
    }
  }
  return { File, Directory, Paths: { document: { uri: 'file:///doc' } } };
});
jest.mock('../../utils/fileSystemHelpers', () => ({
  ensureDirectoryExists: jest.fn(),
  safeDeleteFile: jest.fn(),
}));

import { movePhotoFiles } from './personFiles';
import type { PersonPhoto } from './types';

const photo: PersonPhoto = {
  id: 'p1',
  personId: 'a',
  uri: 'file:///doc/people/a/p1.jpg',
  faceUris: ['file:///doc/people/a/p1_face0.jpg', 'file:///doc/people/a/p1_face1.jpg'],
  singleFace: false,
  sourceMomentId: 'm',
  createdAt: 1,
};

describe('movePhotoFiles', () => {
  beforeEach(() => {
    mockMoveSync.mockClear();
    mockMoveSyncThrows = false;
  });

  it('moves the photo and every face crop synchronously into the target folder', () => {
    const moved = movePhotoFiles(photo, 'b');
    expect(mockMoveSync).toHaveBeenCalledTimes(3);
    expect(mockMoveSync).toHaveBeenCalledWith(photo.uri, 'file:///doc/people/b/p1.jpg');
    expect(moved.personId).toBe('b');
    expect(moved.uri).toBe('file:///doc/people/b/p1.jpg');
    expect(moved.faceUris).toEqual(['file:///doc/people/b/p1_face0.jpg', 'file:///doc/people/b/p1_face1.jpg']);
  });

  it('keeps the old uri when a move throws', () => {
    mockMoveSyncThrows = true;
    const moved = movePhotoFiles(photo, 'b');
    expect(moved.uri).toBe(photo.uri);
    expect(moved.faceUris).toEqual(photo.faceUris);
  });
});
