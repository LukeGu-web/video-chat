/**
 * Avatar photo files live in Documents/people/<personId>/ and never expire.
 */
import { Directory, Paths } from 'expo-file-system';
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
