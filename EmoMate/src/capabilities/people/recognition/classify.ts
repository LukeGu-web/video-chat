/**
 * Scores a face against the gallery and sorts it into sure / maybe / stranger.
 */
import { ME_ID } from '../types';
import { isSure, type GalleryFace } from './gallery';
import { RECOGNIZE_MAYBE, SELF_AVATAR_MIN_SCORE } from './recognitionConfig';
import { cosine } from './vectors';

export interface PersonScore {
  personId: string;
  score: number;
}

export interface Verdict {
  kind: 'sure' | 'maybe' | 'stranger';
  personId: string | null;
  score: number;
}

export interface FaceVerdict extends Verdict {
  /** Index of the face in the photo (largest first) */
  index: number;
  /** This face is the user */
  isMe: boolean;
  /** All per-person scores, best first */
  scores: PersonScore[];
}

/** Best similarity per person, best first; faces without an owner are skipped */
export function scorePeople(embedding: Float32Array, gallery: GalleryFace[]): PersonScore[] {
  const best = new Map<string, number>();
  for (const face of gallery) {
    if (!face.personId) continue;
    const score = cosine(embedding, face.embedding);
    if (score > (best.get(face.personId) ?? -Infinity)) best.set(face.personId, score);
  }
  return [...best.entries()].map(([personId, score]) => ({ personId, score })).sort((a, b) => b.score - a.score);
}

export function classifyScores(scores: PersonScore[]): Verdict {
  const [first, second] = scores;
  if (!first || first.score < RECOGNIZE_MAYBE) return { kind: 'stranger', personId: null, score: first?.score ?? 0 };
  const kind = isSure(first.score, second?.score ?? 0) ? 'sure' : 'maybe';
  return { kind, personId: first.personId, score: first.score };
}

/** The face is surely the main user (photo thresholds) */
export function isSureMe(embedding: Float32Array, gallery: GalleryFace[]): boolean {
  const verdict = classifyScores(scorePeople(embedding, gallery));
  return verdict.kind === 'sure' && verdict.personId === ME_ID;
}

/** The gallery holds at least one avatar face of the main user */
export function galleryHasMe(gallery: GalleryFace[]): boolean {
  return gallery.some((g) => g.personId === ME_ID);
}

/**
 * A face picked for a new avatar of the main user may be saved: while the gallery has avatars
 * of them, surely the main user and scoring at least SELF_AVATAR_MIN_SCORE (a single-person
 * gallery has no runner-up, so the margin alone protects nothing); with none, any picked face
 * (it already matched the user track's frame embedding; a track is the user while the gallery
 * has no avatar of them only right after the first meeting saved one, before the gallery sync)
 */
export function acceptSelfAvatarFace(embedding: Float32Array, gallery: GalleryFace[]): boolean {
  if (!galleryHasMe(gallery)) return true;
  const verdict = classifyScores(scorePeople(embedding, gallery));
  return verdict.kind === 'sure' && verdict.personId === ME_ID && verdict.score >= SELF_AVATAR_MIN_SCORE;
}

/**
 * Verdicts for the clear faces of one photo. A face is the user only when it is surely
 * recognized as the user; nobody is assumed to be the user.
 */
export function assignFaces(faces: { embedding: Float32Array; clear: boolean }[], gallery: GalleryFace[]): FaceVerdict[] {
  return faces
    .map((f, index) => ({ f, index }))
    .filter(({ f }) => f.clear)
    .map(({ f, index }) => {
      const scores = scorePeople(f.embedding, gallery);
      const verdict = classifyScores(scores);
      return { ...verdict, index, scores, isMe: verdict.kind === 'sure' && verdict.personId === ME_ID };
    });
}
