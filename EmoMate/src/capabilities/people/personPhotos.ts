/**
 * Saves avatar photos: copies the photo into Documents/people/<personId>/, finds clear
 * faces with the face detector's still-image API and stores a crop of each.
 * Photos without a clear face are not kept (the next appearance tries again).
 */
import { File } from 'expo-file-system';
import * as ImageManipulator from 'expo-image-manipulator';
import { createImageFaceDetector, type ImageFaceDetector } from 'react-native-vision-camera-face-detector';
import { useObservationStore } from '../../store/observationStore';
import { usePeopleStore } from '../../store/peopleStore';
import { ensureDirectoryExists, safeDeleteFile } from '../../utils/fileSystemHelpers';
import { debugLog } from '../../utils/debug';
import { PHOTO_HEIGHT_PX, PHOTO_QUALITY } from '../vision/moments/momentsConfig';
import { choosePhotoSlot, pickClearFaces, type FaceBox } from './faces';
import { deletePhotoRow, insertPhoto } from './peopleDatabase';
import { deletePhotoFiles, personDir } from './personFiles';
import { ME_ID, type PersonPhoto } from './types';
import { loadKV, saveKV } from './peopleKV';
import {
  localDay,
  recordSelfAvatarAttempt,
  shouldTrySelfAvatar,
  type SelfAvatarOutcome,
  type SelfAvatarState,
} from './selfAvatar';

/** Extra margin around a face crop, as a share of the face size */
const CROP_PADDING = 0.25;

let detector: ImageFaceDetector | null = null;
function getDetector(): ImageFaceDetector {
  if (!detector) detector = createImageFaceDetector({ performanceMode: 'accurate' });
  return detector;
}

function padBox(box: FaceBox, width: number, height: number) {
  const padX = box.width * CROP_PADDING;
  const padY = box.height * CROP_PADDING;
  const originX = Math.max(0, Math.round(box.x - padX));
  const originY = Math.max(0, Math.round(box.y - padY));
  return {
    originX,
    originY,
    width: Math.min(width - originX, Math.round(box.width + 2 * padX)),
    height: Math.min(height - originY, Math.round(box.height + 2 * padY)),
  };
}

export async function savePersonPhoto(
  personId: string,
  sourceUri: string,
  momentId: string | null,
  opts: { requireSingleFace?: boolean; source?: 'auto' } = {}
): Promise<PersonPhoto | null> {
  const photoId = `ph${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const dir = personDir(personId);
  try {
    // Normalized copy: same size as observation photos, so face bounds are in its pixels
    const image = await ImageManipulator.manipulateAsync(sourceUri, [{ resize: { height: PHOTO_HEIGHT_PX } }], {
      compress: PHOTO_QUALITY,
      format: ImageManipulator.SaveFormat.JPEG,
    });
    const detected = getDetector().detectFaces(image.uri);
    const faces = pickClearFaces(detected, image.width);
    debugLog(
      'personPhotos',
      `${personId}: image ${image.width}x${image.height}, detected ${detected.length}, clear ${faces.length}`,
      detected.map((f) => ({ w: Math.round(f.bounds.width), yaw: Math.round(f.yawAngle) }))
    );
    if (faces.length === 0 || (opts.requireSingleFace && faces.length !== 1)) {
      void safeDeleteFile(image.uri);
      return null;
    }

    const existing = usePeopleStore.getState().photos.filter((p) => p.personId === personId);
    const slot = choosePhotoSlot(existing, faces.length === 1);
    if (slot.action === 'skip') {
      void safeDeleteFile(image.uri);
      return null;
    }

    ensureDirectoryExists(dir);
    const dest = new File(dir, `${photoId}.jpg`);
    // moveSync: File.move is async and the crop below reads dest right away
    new File(image.uri).moveSync(dest);

    const faceUris: string[] = [];
    for (const [i, box] of faces.entries()) {
      const crop = await ImageManipulator.manipulateAsync(dest.uri, [{ crop: padBox(box, image.width, image.height) }], {
        compress: PHOTO_QUALITY,
        format: ImageManipulator.SaveFormat.JPEG,
      });
      const faceFile = new File(dir, `${photoId}_face${i}.jpg`);
      new File(crop.uri).moveSync(faceFile);
      faceUris.push(faceFile.uri);
    }

    const photo: PersonPhoto = {
      id: photoId,
      personId,
      uri: dest.uri,
      faceUris,
      singleFace: faces.length === 1,
      sourceMomentId: momentId,
      createdAt: Date.now(),
      ...(opts.source ? { source: opts.source } : {}),
    };
    if (slot.action === 'replace') {
      const old = existing.find((p) => p.id === slot.photoId);
      deletePhotoRow(slot.photoId);
      if (old) deletePhotoFiles(old);
    }
    insertPhoto(photo);
    usePeopleStore.getState().reload();
    return photo;
  } catch (error) {
    console.warn('[PersonPhoto] Failed to save avatar photo', error);
    return null;
  }
}

/** Uses the photo of a visual moment (found in the observation log) as an avatar */
export async function attachMomentPhoto(personId: string, momentId: string): Promise<void> {
  const entry = useObservationStore.getState().entries.find((e) => e.id === momentId);
  if (!entry) return; // expired or deleted
  // A photo belongs to one person: once attached it is not given to anyone else
  const already = usePeopleStore.getState().photos.some((p) => p.sourceMomentId === momentId);
  if (already) return;
  await savePersonPhoto(personId, entry.photoUri, momentId);
}

/** Avatar of the main user: kept only with exactly one clear face */
export async function saveSelfAvatar(tempUri: string): Promise<boolean> {
  return (await savePersonPhoto(ME_ID, tempUri, null, { requireSingleFace: true })) !== null;
}

// v3: resets the attempt count used up while the avatar folder could not be created
const SELF_AVATAR_KEY = 'self_avatar_state_v3';

/**
 * After a turn without any photo: maybe take an avatar of the main user (alone in view, limited
 * per day). A try that took no photo is not counted.
 */
export async function maybeCaptureSelfAvatar(
  meAlone: boolean,
  capture: () => Promise<SelfAvatarOutcome>
): Promise<void> {
  const now = Date.now();
  const today = localDay(now);
  const state = loadKV<SelfAvatarState>(SELF_AVATAR_KEY, { day: today, attempts: 0, savedToday: false });
  const photoCount = usePeopleStore.getState().photos.filter((p) => p.personId === ME_ID).length;
  if (!shouldTrySelfAvatar({ meAlone, photoCount, state, today })) {
    debugLog('selfAvatar', 'skipped', { meAlone, photoCount, state, today });
    return;
  }
  const outcome = await capture();
  const next = recordSelfAvatarAttempt(state, today, outcome);
  if (next !== state) saveKV(SELF_AVATAR_KEY, next);
  debugLog('selfAvatar', 'attempt', { outcome, ...next });
}
