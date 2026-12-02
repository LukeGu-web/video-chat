/**
 * Stores observation photos as small JPEG files in the app's document directory.
 */

import { Directory, File, Paths } from 'expo-file-system';
import * as ImageManipulator from 'expo-image-manipulator';
import { ensureDirectoryExists, safeDeleteFile } from '../../../utils/fileSystemHelpers';
import { PHOTO_HEIGHT_PX, PHOTO_QUALITY } from './momentsConfig';

const photoDir = new Directory(Paths.document, 'observations');

/** Resizes a captured photo, moves it into the observations folder and returns it as base64 too */
export async function savePhoto(
  tempUri: string,
  id: string
): Promise<{ uri: string; base64: string }> {
  const result = await ImageManipulator.manipulateAsync(
    tempUri,
    [{ resize: { height: PHOTO_HEIGHT_PX } }],
    { compress: PHOTO_QUALITY, format: ImageManipulator.SaveFormat.JPEG, base64: true }
  );
  ensureDirectoryExists(photoDir);
  const dest = new File(photoDir, `${id}.jpg`);
  await new File(result.uri).move(dest);
  // The camera's temporary file is no longer needed
  void safeDeleteFile(tempUri);
  return { uri: dest.uri, base64: result.base64 ?? (await dest.base64()) };
}

export async function readPhotoBase64(uri: string): Promise<string> {
  return new File(uri).base64();
}

/** Deletes a stored photo; a missing file is not an error */
export function deletePhoto(uri: string): void {
  void safeDeleteFile(uri);
}
