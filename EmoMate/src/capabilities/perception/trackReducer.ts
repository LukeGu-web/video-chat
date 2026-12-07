import { classifyFaceEmotion } from './faceEmotion';
import {
  EmotionStabilizer,
  initialEmotionStabilizer,
  sampleEmotion,
} from './emotionStabilizer';
import type { Binding } from '../people/recognition/frameRecognition';
import { MATCH_MAX_DISTANCE, PERSON_LEFT_CONFIRM_MS, TRACK_LOST_MS } from './perceptionConfig';
import type {
  CameraPosition,
  FaceSample,
  NormBox,
  PerceptionEventDraft,
} from './types';

export interface Track {
  trackingId: number;
  box: NormBox;
  firstSeenAt: number;
  lastSeenAt: number;
  /** Set only by recognition (frame recognition, or a photo sure to show the user) */
  isMe: boolean;
  /** session face label from sessionFaces ('f1'…), null until recognized */
  faceLabel: string | null;
  emotion: EmotionStabilizer;
}

export interface DepartedFace {
  faceLabel: string;
  lostAt: number;
  /** person-left already emitted */
  logged: boolean;
}

export interface TrackState {
  position: CameraPosition;
  tracks: Track[];
  departed: DepartedFace[];
}

export const initialTrackState: TrackState = {
  position: 'front',
  tracks: [],
  departed: [],
};

/** One face returned by the recognizer, center in the same normalized space as track boxes */
export interface RecognizedFace {
  faceLabel: string | null;
  isMe: boolean;
  center: { x: number; y: number };
}

function boxCenter(box: NormBox): { x: number; y: number } {
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/**
 * Greedy nearest-center matching: closest (face, track) pairs are bound first,
 * each face and track used at most once, pairs farther than MATCH_MAX_DISTANCE ignored.
 */
export function matchFacesToTracks(
  faces: RecognizedFace[],
  tracks: Pick<Track, 'trackingId' | 'box'>[]
): Map<number, RecognizedFace> {
  const pairs: { face: number; track: number; dist: number }[] = [];
  faces.forEach((f, fi) => {
    tracks.forEach((t, ti) => {
      const c = boxCenter(t.box);
      const dist = Math.hypot(c.x - f.center.x, c.y - f.center.y);
      if (dist <= MATCH_MAX_DISTANCE) pairs.push({ face: fi, track: ti, dist });
    });
  });
  pairs.sort((a, b) => a.dist - b.dist);

  const usedFaces = new Set<number>();
  const result = new Map<number, RecognizedFace>();
  for (const p of pairs) {
    const trackingId = tracks[p.track].trackingId;
    if (usedFaces.has(p.face) || result.has(trackingId)) continue;
    usedFaces.add(p.face);
    result.set(trackingId, faces[p.face]);
  }
  return result;
}

function newTrack(face: FaceSample, now: number): Track {
  return {
    trackingId: face.trackingId,
    box: face.box,
    firstSeenAt: now,
    lastSeenAt: now,
    isMe: false,
    faceLabel: null,
    emotion: initialEmotionStabilizer,
  };
}

/** Process one face snapshot from the frame processor. */
export function onFaces(
  s: TrackState,
  faces: FaceSample[],
  now: number
): { state: TrackState; events: PerceptionEventDraft[] } {
  const events: PerceptionEventDraft[] = [];
  const byId = new Map(faces.map((f) => [f.trackingId, f]));

  // Update seen tracks, drop tracks lost for TRACK_LOST_MS
  const departed = [...s.departed];
  const tracks: Track[] = [];
  const dropped: Track[] = [];
  for (const t of s.tracks) {
    const f = byId.get(t.trackingId);
    if (f) {
      tracks.push({ ...t, box: f.box, lastSeenAt: now });
    } else if (now - t.lastSeenAt >= TRACK_LOST_MS) {
      dropped.push(t);
    } else {
      tracks.push(t);
    }
  }
  const known = new Set(s.tracks.map((t) => t.trackingId));
  for (const f of faces) {
    if (!known.has(f.trackingId)) tracks.push(newTrack(f, now));
  }
  // A dropped label still held by a live track (new tracking id, same person) has not left
  for (const t of dropped) {
    if (t.faceLabel !== null && !tracks.some((o) => o.faceLabel === t.faceLabel)) {
      departed.push({ faceLabel: t.faceLabel, lostAt: now, logged: false });
    }
  }

  // Facial emotion per visible track
  for (let i = 0; i < tracks.length; i++) {
    const f = byId.get(tracks[i].trackingId);
    // Only the face the emotion model ran on this frame carries scores
    if (!f || f.emotionScores == null) continue;
    const t = tracks[i];
    const sample = classifyFaceEmotion(f.emotionScores, f.avgEyeOpen, f.yaw);
    if (sample == null) continue;
    const r = sampleEmotion(t.emotion, sample, now);
    tracks[i] = { ...t, emotion: r.state };
    if (!r.changed || r.state.current === 'neutral') continue;
    if (t.isMe) {
      events.push({ type: 'emotion-changed', at: now, subjectKey: 'me', emotion: r.state.current });
    } else if (t.faceLabel !== null) {
      events.push({
        type: 'emotion-changed',
        at: now,
        subjectKey: t.faceLabel,
        faceLabel: t.faceLabel,
        emotion: r.state.current,
      });
    }
  }

  // Confirm departures
  for (let i = 0; i < departed.length; i++) {
    const d = departed[i];
    if (!d.logged && now - d.lostAt >= PERSON_LEFT_CONFIRM_MS) {
      departed[i] = { ...d, logged: true };
      events.push({ type: 'person-left', at: now, subjectKey: d.faceLabel, faceLabel: d.faceLabel });
    }
  }

  return { state: { ...s, tracks, departed }, events };
}

/** A label no longer held by `trackingId`: it departs unless another track still holds it */
function releaseLabel(
  tracks: Track[],
  departed: DepartedFace[],
  trackingId: number,
  label: string,
  now: number
): DepartedFace[] {
  if (tracks.some((o) => o.trackingId !== trackingId && o.faceLabel === label)) return departed;
  return [...departed.filter((d) => d.faceLabel !== label), { faceLabel: label, lostAt: now, logged: false }];
}

/** A label newly held by `trackingId`: person-appeared unless it is the same visit */
function takeLabel(
  tracks: Track[],
  departed: DepartedFace[],
  trackingId: number,
  label: string,
  now: number,
  events: PerceptionEventDraft[]
): DepartedFace[] {
  // Same person under a new tracking id while the old track is still kept: continuation
  if (tracks.some((o) => o.trackingId !== trackingId && o.faceLabel === label)) return departed;
  const prior = departed.find((d) => d.faceLabel === label);
  // Back before person-left was confirmed: same visit, no event
  if (!prior || prior.logged) {
    events.push({ type: 'person-appeared', at: now, subjectKey: label, faceLabel: label });
  }
  return prior ? departed.filter((d) => d !== prior) : departed;
}

/**
 * Frame recognition bound (or rebound) a track. The user: isMe, no label. Anyone else:
 * not the user, with the session label (null when the session gave none). A label the
 * track drops departs (person-left after PERSON_LEFT_CONFIRM_MS); a new one appears.
 */
export function applyBinding(
  s: TrackState,
  trackingId: number,
  binding: Binding,
  faceLabel: string | null,
  now: number
): { state: TrackState; events: PerceptionEventDraft[] } {
  const t = s.tracks.find((x) => x.trackingId === trackingId);
  if (!t) return { state: s, events: [] };
  const isMe = binding.kind === 'me';
  const label = isMe ? null : faceLabel;
  if (t.isMe === isMe && t.faceLabel === label) return { state: s, events: [] };

  const events: PerceptionEventDraft[] = [];
  let departed = s.departed;
  if (t.faceLabel !== null && t.faceLabel !== label) {
    departed = releaseLabel(s.tracks, departed, trackingId, t.faceLabel, now);
  }
  if (label !== null && label !== t.faceLabel) {
    departed = takeLabel(s.tracks, departed, trackingId, label, now, events);
  }
  const tracks = s.tracks.map((x) => (x.trackingId === trackingId ? { ...x, isMe, faceLabel: label } : x));
  return { state: { ...s, tracks, departed }, events };
}

/** The chat session changed: labels of the old session mean nothing now (no events) */
export function clearFaceLabels(s: TrackState): TrackState {
  return { ...s, tracks: s.tracks.map((t) => (t.faceLabel === null ? t : { ...t, faceLabel: null })), departed: [] };
}

/**
 * Apply the recognition result of a photo the user asked for to the given tracks,
 * matched by position. face.isMe is true only when the photo was sure it shows the user.
 * faces === null means the recognition failed: nothing changes.
 */
export function onRecognized(
  s: TrackState,
  trackingIds: number[],
  faces: RecognizedFace[] | null,
  now: number
): { state: TrackState; events: PerceptionEventDraft[] } {
  if (faces === null) return { state: s, events: [] };
  const ids = new Set(trackingIds);
  let tracks = s.tracks;

  const matches = matchFacesToTracks(
    faces,
    tracks.filter((t) => ids.has(t.trackingId))
  );
  const events: PerceptionEventDraft[] = [];
  let departed = s.departed;

  tracks = tracks.map((t) => {
    const face = matches.get(t.trackingId);
    if (!face) return t;
    if (face.isMe) {
      return t.faceLabel === null ? { ...t, isMe: true } : t;
    }
    if (face.faceLabel === null || t.isMe || t.faceLabel !== null) return t;

    const label = face.faceLabel;
    // Same person under a new tracking id while the old track is still kept: continuation
    if (s.tracks.some((o) => o.trackingId !== t.trackingId && o.faceLabel === label)) {
      return { ...t, faceLabel: label };
    }
    const prior = departed.find((d) => d.faceLabel === label);
    if (prior) departed = departed.filter((d) => d !== prior);
    // Back before person-left was confirmed: same visit, no event
    if (!prior || prior.logged) {
      events.push({ type: 'person-appeared', at: now, subjectKey: label, faceLabel: label });
    }
    return { ...t, faceLabel: label };
  });

  return { state: { ...s, tracks, departed }, events };
}

/** Camera switched: everyone in view is forgotten without person-left events. */
export function onCameraFlipped(
  s: TrackState,
  position: CameraPosition,
  now: number
): { state: TrackState; events: PerceptionEventDraft[] } {
  return {
    state: { ...s, position, tracks: [], departed: [] },
    events: [{ type: 'camera-flipped', at: now, subjectKey: 'camera', position }],
  };
}
