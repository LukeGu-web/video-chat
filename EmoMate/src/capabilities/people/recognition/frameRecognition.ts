/**
 * Per-track face recognition on camera frames: accumulate embeddings per tracking id,
 * average them, judge, recheck on a cadence and rebind only when rechecks agree.
 * Pure functions; the caller (usePerception) owns the state.
 */
import { ME_ID } from '../types';
import { scorePeople, type Verdict } from './classify';
import type { GalleryFace } from './gallery';
import {
  FRAME_AVG_SAMPLES,
  FRAME_FIRST_SAMPLES,
  FRAME_MARGIN,
  FRAME_MAYBE,
  FRAME_REBIND_CONFIRMATIONS,
  FRAME_RECHECK_MS,
  FRAME_RECHECK_SINGLE_MS,
  FRAME_SURE,
} from './recognitionConfig';
import { l2normalize } from './vectors';

export type Binding = { kind: 'me' } | { kind: 'person'; personId: string } | { kind: 'stranger' };

export interface TrackRecognition {
  samples: Float32Array[];
  decided: Binding | null;
  /** Time of the last check (not only of the last change) */
  decidedAt: number;
  pending: { binding: Binding; count: number } | null;
}

export type FrameRecState = { epoch: number; byTrack: Record<number, TrackRecognition> };

export function resetFrameRec(epoch: number): FrameRecState {
  return { epoch, byTrack: {} };
}

/**
 * First meeting: the track is decided as `binding` (its photo became the user's first avatar), no pending rebind;
 * stamped as checked now, so the next recheck waits a full interval
 */
export function setDecided(s: FrameRecState, trackingId: number, binding: Binding, now: number): FrameRecState {
  const t = s.byTrack[trackingId];
  if (!t) return s;
  return { ...s, byTrack: { ...s.byTrack, [trackingId]: { ...t, decided: binding, decidedAt: now, pending: null } } };
}

/** Sort an embedding against the gallery with the frame thresholds */
export function classifyFrame(embedding: Float32Array, gallery: GalleryFace[]): Verdict {
  const [first, second] = scorePeople(embedding, gallery);
  if (!first || first.score < FRAME_MAYBE) return { kind: 'stranger', personId: null, score: first?.score ?? 0 };
  const sure = first.score >= FRAME_SURE && first.score - (second?.score ?? 0) >= FRAME_MARGIN;
  return { kind: sure ? 'sure' : 'maybe', personId: first.personId, score: first.score };
}

/** A maybe draws no conclusion */
export function bindingOf(v: Verdict): Binding | null {
  if (v.kind === 'maybe') return null;
  if (v.kind === 'stranger' || !v.personId) return { kind: 'stranger' };
  return v.personId === ME_ID ? { kind: 'me' } : { kind: 'person', personId: v.personId };
}

function sameBinding(a: Binding | null, b: Binding | null): boolean {
  if (!a || !b || a.kind !== b.kind) return false;
  return a.kind !== 'person' || a.personId === (b as { personId: string }).personId;
}

/** Sum the samples, then L2-normalize */
export function averageSamples(t: TrackRecognition): Float32Array {
  const dim = t.samples[0]?.length ?? 0;
  const sum = new Float32Array(dim);
  for (const s of t.samples) for (let i = 0; i < dim; i++) sum[i] += s[i];
  return l2normalize(sum);
}

/** Add this frame's embeddings (newest FRAME_AVG_SAMPLES kept); tracks not in liveIds are dropped */
export function addSamples(
  s: FrameRecState,
  faces: { trackingId: number; embedding?: number[] }[],
  liveIds: number[]
): FrameRecState {
  const byTrack: Record<number, TrackRecognition> = {};
  for (const id of liveIds) if (s.byTrack[id]) byTrack[id] = s.byTrack[id];
  for (const f of faces) {
    if (!f.embedding || !liveIds.includes(f.trackingId)) continue;
    const t = byTrack[f.trackingId] ?? { samples: [], decided: null, decidedAt: 0, pending: null };
    byTrack[f.trackingId] = {
      ...t,
      samples: [...t.samples, Float32Array.from(f.embedding)].slice(-FRAME_AVG_SAMPLES),
    };
  }
  return { epoch: s.epoch, byTrack };
}

/** At most one track to judge now: the one checked longest ago */
export function dueTracks(s: FrameRecState, faceCount: number, now: number): number[] {
  const interval = faceCount === 1 ? FRAME_RECHECK_SINGLE_MS : FRAME_RECHECK_MS;
  const due = Object.entries(s.byTrack)
    .filter(([, t]) => t.samples.length >= FRAME_FIRST_SAMPLES && (!t.decided || now - t.decidedAt >= interval))
    .map(([id, t]) => ({ id: Number(id), at: t.decidedAt }))
    .sort((a, b) => a.at - b.at || a.id - b.id);
  return due.length ? [due[0].id] : [];
}

export interface DecideOptions {
  /**
   * The gallery has no avatar of the main user yet: a track decided as the user (bound at the
   * first meeting right after its avatar was saved, before the gallery holds it) cannot be
   * judged against it, so verdicts other than the user draw no conclusion for it
   */
  protectMe?: boolean;
  /**
   * Another track still kept is already the user: at most one track is the user, so a verdict
   * of the user for this track draws no conclusion (like a maybe)
   */
  meTaken?: boolean;
}

/** The binding a verdict means for a track, after the options; null draws no conclusion */
function effectiveBinding(t: TrackRecognition, verdict: Verdict, opts: DecideOptions): Binding | null {
  const binding = bindingOf(verdict);
  if (!binding) return null;
  if (opts.meTaken && binding.kind === 'me') return null;
  if (opts.protectMe && t.decided?.kind === 'me' && binding.kind !== 'me') return null;
  return binding;
}

/** Apply a verdict to a track; changed is the new binding when the track is bound or rebound */
export function decide(
  s: FrameRecState,
  trackingId: number,
  verdict: Verdict,
  now: number,
  opts: DecideOptions = {}
): { state: FrameRecState; changed: Binding | null } {
  const t = s.byTrack[trackingId];
  if (!t) return { state: s, changed: null };
  const binding = effectiveBinding(t, verdict, opts);
  let decided = t.decided;
  let pending = t.pending;
  let changed: Binding | null = null;

  if (!binding) {
    // A maybe (or a verdict ignored by the options) breaks any run of agreeing rechecks
    pending = null;
  } else if (!decided) {
    decided = binding;
    changed = binding;
  } else if (sameBinding(decided, binding)) {
    pending = null;
  } else {
    const count = pending && sameBinding(pending.binding, binding) ? pending.count + 1 : 1;
    if (count >= FRAME_REBIND_CONFIRMATIONS) {
      decided = binding;
      changed = binding;
      pending = null;
    } else {
      pending = { binding, count };
    }
  }

  return {
    state: { ...s, byTrack: { ...s.byTrack, [trackingId]: { samples: [], decided, decidedAt: now, pending } } },
    changed,
  };
}
