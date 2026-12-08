/**
 * The camera writes photos as sensor-landscape pixels plus an EXIF orientation flag. The image
 * face detector hands MLKit the raw pixels without that orientation, so a portrait face lies on
 * its side and is not found. Re-encoding through the image manipulator bakes the orientation
 * into the pixels (turn photos get the same from savePhoto).
 */
import * as ImageManipulator from 'expo-image-manipulator';
import { CROP_PHOTO_HEIGHT_PX } from './recognitionConfig';

/** An upright JPEG copy of a camera photo (a new temporary file the caller deletes) */
export async function uprightPhoto(uri: string): Promise<{ uri: string; width: number; height: number }> {
  const r = await ImageManipulator.manipulateAsync(uri, [{ resize: { height: CROP_PHOTO_HEIGHT_PX } }], {
    compress: 0.9,
    format: ImageManipulator.SaveFormat.JPEG,
  });
  return { uri: r.uri, width: r.width, height: r.height };
}
