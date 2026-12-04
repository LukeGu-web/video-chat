/**
 * Picks one library photo, lets the user crop a square around a face with the system
 * editor (pinch to zoom, drag to move), and saves the crop as an avatar under the usual
 * rules (clear face; main user single face only).
 */
import * as ImagePicker from 'expo-image-picker';
import { albumAddMessage } from './albumAvatar';
import { savePersonPhoto } from './personPhotos';
import { ME_ID } from './types';
import { safeDeleteFile } from '../../utils/fileSystemHelpers';

/** Uri of the cropped photo; null when the picker or the editor is cancelled */
export async function pickAlbumPhoto(): Promise<string | null> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    // iOS always crops to a square; aspect matters on Android only
    allowsEditing: true,
    aspect: [1, 1],
    quality: 1,
  });
  if (result.canceled || result.assets.length === 0) return null;
  return result.assets[0].uri;
}

/** Picks, crops and saves a photo; resolves to the message to show, or null when cancelled */
export async function addAlbumPhoto(personId: string): Promise<string | null> {
  const uri = await pickAlbumPhoto();
  if (!uri) return null;
  const photo = await savePersonPhoto(personId, uri, null, { requireSingleFace: personId === ME_ID });
  // The picker's copy in the cache folder is no longer needed
  void safeDeleteFile(uri);
  return albumAddMessage(photo !== null);
}
