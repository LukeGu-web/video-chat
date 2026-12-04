/**
 * The recognition gallery: one embedding per face of every avatar photo.
 * Pure planning here; gallerySync.ts does the IO.
 */
import type { PersonPhoto } from '../types';
import { RECOGNIZE_MARGIN, RECOGNIZE_SURE } from './recognitionConfig';

export interface GalleryFace {
  photoId: string;
  faceIndex: number;
  /** null: a face of a group photo nobody could be matched to */
  personId: string | null;
  embedding: Float32Array;
}

export interface StoredFaceKey {
  photoId: string;
  faceIndex: number;
  modelVersion: string;
}

/** A best score that is high enough and clearly ahead of the runner-up */
export function isSure(score: number, second: number): boolean {
  return score >= RECOGNIZE_SURE && score - second >= RECOGNIZE_MARGIN;
}

/** Which photos need embeddings and which stored embeddings are stale or orphaned */
export function syncPlan(
  photos: PersonPhoto[],
  stored: StoredFaceKey[],
  version: string
): { toCompute: string[]; toDelete: { photoId: string; faceIndex: number }[] } {
  const ids = new Set(photos.map((p) => p.id));
  const current = new Set(stored.filter((s) => s.modelVersion === version).map((s) => s.photoId));
  return {
    toCompute: photos.filter((p) => !current.has(p.id)).map((p) => p.id),
    toDelete: stored
      .filter((s) => !ids.has(s.photoId) || s.modelVersion !== version)
      .map(({ photoId, faceIndex }) => ({ photoId, faceIndex })),
  };
}

/**
 * Owners of the faces in a group photo: recognized faces go to their people; when
 * exactly one face is left and the photo's person has none yet, it is theirs.
 */
export function assignGroupFaces(
  photoPersonId: string,
  faceBest: ({ personId: string; score: number; second: number } | null)[]
): (string | null)[] {
  const owners = faceBest.map((b) => (b && isSure(b.score, b.second) ? b.personId : null));
  const left = owners.map((o, i) => (o === null ? i : -1)).filter((i) => i >= 0);
  if (left.length === 1 && !owners.includes(photoPersonId)) owners[left[0]] = photoPersonId;
  return owners;
}
