/**
 * Picks which face of a photo belongs to a target embedding: the clear face most like
 * the target, if it is close enough to be the same person.
 */
import { STRANGER_MATCH } from './recognitionConfig';
import { cosine } from './vectors';

export function pickCropFor(
  target: Float32Array,
  faces: { embedding: Float32Array; cropUri: string; clear: boolean }[]
): string | null {
  let best: { cropUri: string; score: number } | null = null;
  for (const f of faces) {
    if (!f.clear) continue;
    const score = cosine(target, f.embedding);
    if (score >= STRANGER_MATCH && (!best || score > best.score)) best = { cropUri: f.cropUri, score };
  }
  return best?.cropUri ?? null;
}

/**
 * Like pickCropFor, but only when the photo holds exactly one face (clear or not): for the main
 * user's first avatar nobody else may be in the photo
 */
export function pickSoleCropFor(
  target: Float32Array,
  faces: { embedding: Float32Array; cropUri: string; clear: boolean }[]
): string | null {
  return faces.length === 1 ? pickCropFor(target, faces) : null;
}
