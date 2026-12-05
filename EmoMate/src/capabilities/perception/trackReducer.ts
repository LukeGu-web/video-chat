import { detectEmotionFromFace } from '../vision/faceDetection/emotionAlgorithm';
import {
  EmotionStabilizer,
  initialEmotionStabilizer,
  sampleEmotion,
} from './emotionStabilizer';
import {
  MATCH_MAX_DISTANCE,
  MAX_RECOGNIZE_ATTEMPTS,
  PERSON_LEFT_CONFIRM_MS,
  RECOGNIZE_RETRY_MS,
  TRACK_LOST_MS,
  TRACK_STABLE_MS,
} from './perceptionConfig';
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
  isMe: boolean;
  /** session face label from sessionFaces ('f1'…), null until recognized */
  faceLabel: string | null;
  recognizeAttempts: number;
  /** Time of the last finished attempt (success or failure), -Infinity before the first */
  lastAttemptAt: number;
  recognizing: boolean;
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
    recognizeAttempts: 0,
    lastAttemptAt: -Infinity,
    recognizing: false,
    emotion: initialEmotionStabilizer,
  };
}

/** Process one face snapshot from the frame processor. */
export function onFaces(
  s: TrackState,
  faces: FaceSample[],
  now: number
): { state: TrackState; events: PerceptionEventDraft[]; recognize: number[] } {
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

  // Lone face on the front camera is the user; isMe moves to it from tracks no longer in view
  if (
    s.position === 'front' &&
    faces.length === 1 &&
    !tracks.some((t) => t.isMe && byId.has(t.trackingId))
  ) {
    const i = tracks.findIndex((t) => t.trackingId === faces[0].trackingId);
    if (i >= 0 && tracks[i].faceLabel === null) {
      for (let j = 0; j < tracks.length; j++) {
        if (tracks[j].isMe) tracks[j] = { ...tracks[j], isMe: false };
      }
      tracks[i] = { ...tracks[i], isMe: true };
    }
  }

  // Facial emotion per visible track
  for (let i = 0; i < tracks.length; i++) {
    const f = byId.get(tracks[i].trackingId);
    if (!f) continue;
    const t = tracks[i];
    const sample = detectEmotionFromFace({
      smilingProbability: f.smilingProbability,
      avgEyeOpen: f.avgEyeOpen,
      mouthAspectRatio: f.mouthAspectRatio,
      pitchAngle: f.pitch,
      yawAngle: f.yaw,
    });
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

  // Only faces in this snapshot can be photographed
  const recognize = tracks
    .filter(
      (t) =>
        byId.has(t.trackingId) &&
        !t.isMe &&
        t.faceLabel === null &&
        !t.recognizing &&
        t.recognizeAttempts < MAX_RECOGNIZE_ATTEMPTS &&
        now - t.lastAttemptAt >= RECOGNIZE_RETRY_MS &&
        now - t.firstSeenAt >= TRACK_STABLE_MS
    )
    .map((t) => t.trackingId);

  return { state: { ...s, tracks, departed }, events, recognize };
}

/** Mark tracks as having a recognition request in flight. */
export function onRecognitionStarted(s: TrackState, trackingIds: number[]): TrackState {
  const ids = new Set(trackingIds);
  return {
    ...s,
    tracks: s.tracks.map((t) => (ids.has(t.trackingId) ? { ...t, recognizing: true } : t)),
  };
}

/** The request was not taken (recognizer busy, camera not ready): clear the flag, no attempt used. */
export function onRecognitionSkipped(s: TrackState, trackingIds: number[]): TrackState {
  const ids = new Set(trackingIds);
  return {
    ...s,
    tracks: s.tracks.map((t) => (ids.has(t.trackingId) ? { ...t, recognizing: false } : t)),
  };
}

/**
 * Apply a recognition result for the given tracks. faces === null means the
 * request failed: the attempt still counts, nothing is bound.
 */
export function onRecognized(
  s: TrackState,
  trackingIds: number[],
  faces: RecognizedFace[] | null,
  now: number
): { state: TrackState; events: PerceptionEventDraft[] } {
  const ids = new Set(trackingIds);
  let tracks = s.tracks.map((t) =>
    ids.has(t.trackingId)
      ? { ...t, recognizeAttempts: t.recognizeAttempts + 1, lastAttemptAt: now, recognizing: false }
      : t
  );
  if (faces === null) return { state: { ...s, tracks }, events: [] };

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
