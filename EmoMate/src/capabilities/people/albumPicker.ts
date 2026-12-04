/**
 * Picks photos from the library (system PHPicker: no library permission prompt) and
 * saves each as an avatar under the usual rules (clear face; main user single face only).
 */
import * as ImagePicker from 'expo-image-picker';
import { albumAddSummary } from './albumAvatar';
import { savePersonPhoto } from './personPhotos';
import { ME_ID } from './types';
import { safeDeleteFile } from '../../utils/fileSystemHelpers';

/** Uris of the picked photos; empty when the picker is cancelled */
export async function pickAlbumPhotos(limit: number): Promise<string[]> {
  if (limit <= 0) return [];
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsMultipleSelection: limit > 1,
    selectionLimit: limit,
    quality: 1,
  });
  if (result.canceled) return [];
  return result.assets.map((a) => a.uri);
}

/** Picks and saves photos; resolves to the message to show, or null when nothing was picked */
export async function addAlbumPhotos(personId: string, limit: number): Promise<string | null> {
  const uris = await pickAlbumPhotos(limit);
  if (uris.length === 0) return null;
  let saved = 0;
  // One at a time: each save reads the current photos to choose a slot
  for (const uri of uris) {
    const photo = await savePersonPhoto(personId, uri, null, { requireSingleFace: personId === ME_ID });
    if (photo) saved += 1;
    // The picker's copy in the cache folder is no longer needed
    void safeDeleteFile(uri);
  }
  return albumAddSummary(saved, uris.length - saved);
}
