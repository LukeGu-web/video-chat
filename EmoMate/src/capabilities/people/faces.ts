/**
 * Which detected faces are clear enough to keep, and where a new avatar photo goes.
 */
import { CLEAR_FACE_MAX_YAW_DEG, CLEAR_FACE_MIN_WIDTH_RATIO, MAX_PHOTOS_PER_PERSON } from './peopleConfig';
import { fieldText } from './fields';
import type { Person, PersonPhoto } from './types';

export interface FaceBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Big enough and turned towards the camera */
export function isClearFace(face: { bounds: FaceBox; yawAngle: number }, imageWidth: number): boolean {
  return face.bounds.width >= imageWidth * CLEAR_FACE_MIN_WIDTH_RATIO && Math.abs(face.yawAngle) <= CLEAR_FACE_MAX_YAW_DEG;
}

export function pickClearFaces(faces: { bounds: FaceBox; yawAngle: number }[], imageWidth: number): FaceBox[] {
  return faces.filter((f) => isClearFace(f, imageWidth)).map((f) => f.bounds);
}

export type PhotoSlot = { action: 'add' } | { action: 'replace'; photoId: string } | { action: 'skip' };

/** When full, a single-face photo replaces the oldest group photo; otherwise the new photo is skipped */
export function choosePhotoSlot(existing: PersonPhoto[], newSingleFace: boolean): PhotoSlot {
  if (existing.length < MAX_PHOTOS_PER_PERSON) return { action: 'add' };
  if (!newSingleFace) return { action: 'skip' };
  const group = existing.filter((p) => !p.singleFace).sort((a, b) => a.createdAt - b.createdAt);
  return group.length > 0 ? { action: 'replace', photoId: group[0].id } : { action: 'skip' };
}

/** Names and aliases of people (not me) who have no single-face avatar yet */
export function namesNeedingPhoto(people: Person[], photos: PersonPhoto[]): string[] {
  const hasClear = new Set(photos.filter((p) => p.singleFace).map((p) => p.personId));
  return people
    .filter((p) => !p.isMe && !hasClear.has(p.id))
    .flatMap((p) => [fieldText(p.fields.name?.value), ...p.aliases])
    .map((n) => n.trim())
    .filter(Boolean);
}
