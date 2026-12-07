/**
 * The main user always keeps at least one avatar, and a one-time check flags old
 * avatars that look unlike the rest (old auto-capture may have stored someone else's face).
 */
import { usePeopleStore } from '../../store/peopleStore';
import { loadKV, saveKV } from './peopleKV';
import { getGallery, hasNoFace } from './recognition/gallerySync';
import { cosine, l2normalize } from './recognition/vectors';
import { ME_ID, type PersonPhoto } from './types';

export const MAIN_AVATAR_CHECK_KEY = 'main_avatar_check_v1';

/** The main user's last avatar cannot be deleted; everything else can */
export function canDeletePhoto(photo: PersonPhoto, photos: PersonPhoto[]): boolean {
  if (photo.personId !== ME_ID) return true;
  return photos.filter((p) => p.personId === ME_ID).length > 1;
}

/** Photos whose face is below minSimilarity to every other photo's face; needs at least 3 */
export function findOutlierAvatars(
  faces: { photoId: string; embedding: Float32Array }[],
  minSimilarity = 0.42
): string[] {
  if (faces.length < 3) return [];
  const vectors = faces.map((f) => l2normalize(f.embedding));
  return faces
    .filter((face, i) => vectors.every((v, j) => j === i || cosine(vectors[i], v) < minSimilarity))
    .map((f) => f.photoId);
}

interface CheckState {
  done: boolean;
  flagged: string[];
}

/**
 * Runs the check once, then returns the stored result (minus deleted photos). While an
 * avatar of the main user is neither embedded nor known to be face-less the check is not marked
 * done, so it runs again once the gallery sync has caught up.
 */
export function runMainAvatarCheckOnce(): { flagged: string[] } {
  const photos = usePeopleStore.getState().photos;
  const stored = loadKV<CheckState>(MAIN_AVATAR_CHECK_KEY, { done: false, flagged: [] });
  if (stored.done) {
    const ids = new Set(photos.map((p) => p.id));
    return { flagged: stored.flagged.filter((id) => ids.has(id)) };
  }
  const mePhotoIds = photos.filter((p) => p.personId === ME_ID).map((p) => p.id);
  const faces = getGallery().filter((f) => f.personId === ME_ID);
  const embedded = new Set(faces.map((f) => f.photoId));
  // Ready: embedded, or known to have no face; wait for the rest, and for at least one face
  if (embedded.size === 0 || mePhotoIds.some((id) => !embedded.has(id) && !hasNoFace(id))) return { flagged: [] };
  const flagged = findOutlierAvatars(faces);
  saveKV<CheckState>(MAIN_AVATAR_CHECK_KEY, { done: true, flagged });
  return { flagged };
}
