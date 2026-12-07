/**
 * Keeps the face embeddings in step with the avatar photos: computes missing ones,
 * drops stale or orphaned ones, and works out who is who in group photos.
 */
import { usePeopleStore } from '../../../store/peopleStore';
import { debugLog } from '../../../utils/debug';
import { safeDeleteFile } from '../../../utils/fileSystemHelpers';
import {
  deleteFaceEmbedding,
  insertFaceEmbedding,
  loadFaceEmbeddingKeys,
  loadFaceEmbeddings,
} from '../peopleDatabase';
import { scorePeople } from './classify';
import { embedFacesInPhoto } from './faceEmbedder';
import { assignGroupFaces, syncPlan, type GalleryFace } from './gallery';
import { EMBEDDING_MODEL_VERSION } from './recognitionConfig';

let cache: GalleryFace[] | null = null;
/** Photos where no face was found this run of the app (not retried until restart) */
const noFace = new Set<string>();
let running: Promise<void> | null = null;
let again = false;

/** Account reset: forget the in-memory gallery and the no-face memo */
export function resetGalleryCache(): void {
  cache = null;
  noFace.clear();
}

/** Current gallery (from memory once loaded) */
export function getGallery(): GalleryFace[] {
  if (!cache) cache = loadFaceEmbeddings(EMBEDDING_MODEL_VERSION);
  return cache;
}

/** True when the last sync found no face in this photo (so it will never have an embedding) */
export function hasNoFace(photoId: string): boolean {
  return noFace.has(photoId);
}

async function syncOnce(): Promise<void> {
  const photos = usePeopleStore.getState().photos;
  const plan = syncPlan(photos, loadFaceEmbeddingKeys(), EMBEDDING_MODEL_VERSION);
  plan.toDelete.forEach((d) => deleteFaceEmbedding(d.photoId, d.faceIndex));
  const todo = photos
    .filter((p) => plan.toCompute.includes(p.id) && !noFace.has(p.id))
    // Single-face photos first: group photos are matched against them
    .sort((a, b) => Number(b.singleFace) - Number(a.singleFace));

  for (const photo of todo) {
    const faces = await embedFacesInPhoto(photo.uri);
    faces.forEach((f) => void safeDeleteFile(f.cropUri));
    if (faces.length === 0) {
      noFace.add(photo.id);
      continue;
    }
    if (photo.singleFace) {
      insertFaceEmbedding({ photoId: photo.id, faceIndex: 0, personId: photo.personId, embedding: faces[0].embedding }, EMBEDDING_MODEL_VERSION);
      continue;
    }
    const gallery = loadFaceEmbeddings(EMBEDDING_MODEL_VERSION);
    const best = faces.map((f) => {
      const scores = scorePeople(f.embedding, gallery);
      return scores[0] ? { personId: scores[0].personId, score: scores[0].score, second: scores[1]?.score ?? 0 } : null;
    });
    const owners = assignGroupFaces(photo.personId, best);
    faces.forEach((f, i) =>
      insertFaceEmbedding({ photoId: photo.id, faceIndex: i, personId: owners[i], embedding: f.embedding }, EMBEDDING_MODEL_VERSION)
    );
  }
  cache = loadFaceEmbeddings(EMBEDDING_MODEL_VERSION);
  const perPerson: Record<string, number> = {};
  cache.forEach((f) => (perPerson[f.personId ?? '?'] = (perPerson[f.personId ?? '?'] ?? 0) + 1));
  debugLog('FaceDiag',
    `gallery synced: ${photos.length} avatar photos, ${todo.length} computed, ${plan.toDelete.length} removed, ${noFace.size} without face, faces per person ${JSON.stringify(perPerson)}`
  );
}

/** Brings the embeddings up to date; overlapping calls run once more after the current one */
export function syncGallery(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      try {
        await syncOnce();
      } catch (error) {
        console.warn('[FaceGallery] Sync failed', error);
      }
    } while (again);
  })().finally(() => {
    running = null;
  });
  return running;
}
