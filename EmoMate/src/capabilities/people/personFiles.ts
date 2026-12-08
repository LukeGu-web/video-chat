/**
 * Avatar photo files live in Documents/people/<personId>/ and never expire.
 */
import { Directory, File, Paths } from 'expo-file-system';
import { ensureDirectoryExists } from '../../utils/fileSystemHelpers';
import { safeDeleteFile } from '../../utils/fileSystemHelpers';
import type { PersonPhoto } from './types';

export function personDir(personId: string): Directory {
  return new Directory(Paths.document, 'people', personId);
}

export function deletePhotoFiles(photo: PersonPhoto): void {
  void safeDeleteFile(photo.uri);
  photo.faceUris.forEach((uri) => void safeDeleteFile(uri));
}

export function deletePersonDir(personId: string): void {
  try {
    const dir = personDir(personId);
    if (dir.exists) dir.delete();
  } catch {
    // A missing folder is not an error
  }
}

/** Moves a photo's files into another person's folder and returns the photo with new uris */
export function movePhotoFiles(photo: PersonPhoto, toPersonId: string): PersonPhoto {
  const dir = personDir(toPersonId);
  ensureDirectoryExists(dir);
  const move = (uri: string): string => {
    try {
      const file = new File(uri);
      const dest = new File(dir, file.name);
      // moveSync: File.move is async in expo-file-system 58 and would race later reads
      file.moveSync(dest);
      return dest.uri;
    } catch {
      return uri;
    }
  };
  return { ...photo, personId: toPersonId, uri: move(photo.uri), faceUris: photo.faceUris.map(move) };
}
