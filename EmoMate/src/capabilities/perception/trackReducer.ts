import { classifyFaceEmotion } from './faceEmotion';
import {
  EmotionStabilizer,
  initialEmotionStabilizer,
  sampleEmotion,
} from './emotionStabilizer';
import type { Binding } from '../people/recognition/frameRecognition';
import { PERSON_LEFT_CONFIRM_MS, TRACK_LOST_MS } from './perceptionConfig';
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
  /** Set only by frame recognition or the first meeting; at most one track is the user */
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

/** A track other than `trackingId` that is still kept is already the user */
export function meTakenByOther(s: TrackState, trackingId: number): boolean {
  return s.tracks.some((t) => t.isMe && t.trackingId !== trackingId);
}

/**
 * Frame recognition bound (or rebound) a track. The user: isMe, no label. Anyone else:
 * not the user, with the session label (null when the session gave none). A label the
 * track drops departs (person-left after PERSON_LEFT_CONFIRM_MS); a new one appears.
 * At most one track is the user: binding a second one as the user changes nothing.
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
  if (isMe && meTakenByOther(s, trackingId)) return { state: s, events: [] };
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

/**
 * First meeting: the stranger `label`'s photo became the main user's first avatar. Its track is bound
 * as the user; the label is not a person who left (it is dropped from the session faces), so no
 * person-left follows. trackingId is null when no track holds the label, or another track
 * is already the user.
 */
export function claimTrackAsMe(
  s: TrackState,
  label: string,
  now: number
): { state: TrackState; trackingId: number | null } {
  const t = s.tracks.find((x) => x.faceLabel === label);
  if (!t || meTakenByOther(s, t.trackingId)) return { state: s, trackingId: null };
  const r = applyBinding(s, t.trackingId, { kind: 'me' }, null, now);
  const departed = r.state.departed.filter((d) => d.faceLabel !== label);
  return { state: { ...r.state, departed }, trackingId: t.trackingId };
}

/** The chat session changed: labels of the old session mean nothing now (no events) */
export function clearFaceLabels(s: TrackState): TrackState {
  return { ...s, tracks: s.tracks.map((t) => (t.faceLabel === null ? t : { ...t, faceLabel: null })), departed: [] };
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
