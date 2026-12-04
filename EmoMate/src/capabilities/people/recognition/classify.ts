/**
 * Scores a face against the gallery and sorts it into sure / maybe / stranger.
 */
import { ME_ID } from '../types';
import { isSure, type GalleryFace } from './gallery';
import { RECOGNIZE_MAYBE } from './recognitionConfig';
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

/**
 * Verdicts for the clear faces of one photo. On the front camera the user is assumed
 * to be in the picture: when no face is recognized as the user, the face most like
 * the user (or the largest one, without any avatar of the user) is taken as the user.
 */
export function assignFaces(
  faces: { embedding: Float32Array; clear: boolean }[],
  gallery: GalleryFace[],
  position: 'front' | 'back'
): FaceVerdict[] {
  const verdicts: FaceVerdict[] = faces
    .map((f, index) => ({ f, index }))
    .filter(({ f }) => f.clear)
    .map(({ f, index }) => {
      const scores = scorePeople(f.embedding, gallery);
      const verdict = classifyScores(scores);
      return { ...verdict, index, scores, isMe: verdict.kind === 'sure' && verdict.personId === ME_ID };
    });
  if (position === 'front' && verdicts.length > 0 && !verdicts.some((v) => v.isMe)) {
    // Faces recognized as someone else cannot be the user
    const candidates = verdicts.filter((v) => !(v.kind === 'sure' && v.personId !== ME_ID));
    const meScore = (v: FaceVerdict) => v.scores.find((s) => s.personId === ME_ID)?.score;
    const withScore = candidates.filter((v) => meScore(v) !== undefined);
    const pick = withScore.length
      ? withScore.reduce((a, b) => (meScore(b)! > meScore(a)! ? b : a))
      : candidates[0];
    if (pick) pick.isMe = true;
  }
  return verdicts;
}
