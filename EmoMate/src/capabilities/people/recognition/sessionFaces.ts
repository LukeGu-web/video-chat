/**
 * Who has been seen in this chat session, and what the character has already said
 * about them. Pure: the recognition store keeps one of these per session.
 */
import { SHORT_TERM_MS } from '../../prompt/promptConfig';
import { MAX_PHOTOS_PER_PERSON } from '../peopleConfig';
import type { FaceVerdict } from './classify';
import { AUTO_AVATAR_MAX_SIMILARITY, GREET_SILENCE_MS, STRANGER_MATCH } from './recognitionConfig';
import { cosine } from './vectors';

/** cropUri is missing for faces recognized on camera frames (no photo) */
export type RecognizedFace = FaceVerdict & { embedding: Float32Array; cropUri?: string };

export interface SessionFace {
  /** Temporary id used in the prompt and in tags: f1, f2, ... */
  label: string;
  kind: 'sure' | 'maybe' | 'stranger';
  personId: string | null;
  score: number;
  embedding: Float32Array;
  /** Face crop from a photo; missing when the face was only recognized on camera frames */
  cropUri?: string;
  seenAt: number;
  /** Last time the face was in front of a camera */
  lastInViewAt: number;
  /** The 30 minutes count from here: in view, or talked about */
  refreshedAt: number;
}

export interface SessionState {
  sessionId: string;
  nextLabel: number;
  faces: SessionFace[];
  /** Labels the character mentioned or asked about */
  mentioned: string[];
  /** People the character mentioned this session */
  mentionedPeople: string[];
  greeted: string[];
  /** People who got an automatic avatar this session */
  autoSaved: string[];
  /** label -> id of the avatar saved automatically from that face */
  autoPhotoByLabel: Record<string, string>;
}

export function newSession(sessionId: string): SessionState {
  return { sessionId, nextLabel: 1, faces: [], mentioned: [], mentionedPeople: [], greeted: [], autoSaved: [], autoPhotoByLabel: {} };
}

/** Adds the faces of one recognition; results of another session are ignored */
export function mergeRecognition(state: SessionState, sessionId: string, verdicts: RecognizedFace[], now: number): SessionState {
  return mergeRecognitionWithLabels(state, sessionId, verdicts, now).state;
}

/** mergeRecognition that also returns the labels of the faces in this photo (the user left out) */
export function mergeRecognitionWithLabels(
  state: SessionState,
  sessionId: string,
  verdicts: RecognizedFace[],
  now: number
): { state: SessionState; labels: string[] } {
  if (sessionId !== state.sessionId) return { state, labels: [] };
  let nextLabel = state.nextLabel;
  const faces = [...state.faces];
  const labels: string[] = [];
  for (const v of verdicts) {
    if (v.isMe) continue;
    const same = faces.findIndex((f) =>
      v.personId !== null ? f.personId === v.personId : f.personId === null && cosine(f.embedding, v.embedding) >= STRANGER_MATCH
    );
    const entry = {
      kind: v.kind,
      personId: v.personId,
      score: v.score,
      embedding: v.embedding,
      // A frame verdict has no crop: an earlier photo's crop of the same face is kept
      ...(v.cropUri !== undefined ? { cropUri: v.cropUri } : {}),
      seenAt: now,
      lastInViewAt: now,
      refreshedAt: now,
    };
    if (same >= 0) {
      faces[same] = { ...faces[same], ...entry };
      labels.push(faces[same].label);
    } else {
      const label = `f${nextLabel++}`;
      faces.push({ label, ...entry });
      labels.push(label);
    }
  }
  return { state: { ...state, nextLabel, faces }, labels };
}

/** Faces the trackers see right now keep both clocks at `now` */
export function touchInView(state: SessionState, presentLabels: string[], now: number): SessionState {
  if (!state.faces.some((f) => presentLabels.includes(f.label))) return state;
  return {
    ...state,
    faces: state.faces.map((f) => (presentLabels.includes(f.label) ? { ...f, lastInViewAt: now, refreshedAt: now } : f)),
  };
}

/** The people talked about get 30 more minutes; when they were last in view stays */
export function refreshMentioned(state: SessionState, personIds: string[], now: number): SessionState {
  if (!state.faces.some((f) => f.personId !== null && personIds.includes(f.personId))) return state;
  return {
    ...state,
    faces: state.faces.map((f) => (f.personId !== null && personIds.includes(f.personId) ? { ...f, refreshedAt: now } : f)),
  };
}

const alreadyTalkedAbout = (f: SessionFace, state: SessionState) =>
  state.mentioned.includes(f.label) || (f.personId !== null && state.mentionedPeople.includes(f.personId));

/**
 * Faces in view, flagged when the character already talked about them and when they
 * are present right now (in this turn's photo or in front of the front camera). Mentioned faces stay listed so the user can still correct
 * or introduce them by label.
 */
export function facesInView(
  state: SessionState,
  now: number,
  presentLabels: string[] = []
): (SessionFace & { mentioned: boolean; presentNow: boolean })[] {
  return state.faces
    // A face the tracker still sees stays listed even when its recognition is old
    .filter((f) => presentLabels.includes(f.label) || now - f.refreshedAt <= SHORT_TERM_MS)
    .map((f) => ({ ...f, mentioned: alreadyTalkedAbout(f, state), presentNow: presentLabels.includes(f.label) }));
}

/**
 * A recognized person (sure or maybe, not a stranger) of this session is in view right now.
 * A tracker label that belongs to no face of this session (e.g. a new session) does not count.
 */
export function hasRecognizedPresent(state: SessionState, now: number, presentLabels: string[]): boolean {
  return facesInView(state, now, presentLabels).some((f) => f.presentNow && f.kind !== 'stranger' && !!f.personId);
}

/** Person ids of this session's faces surely recognized and in view right now */
export function recognizedPresentPeople(state: SessionState, now: number, presentLabels: string[]): string[] {
  return facesInView(state, now, presentLabels)
    .filter((f) => f.presentNow && f.kind === 'sure' && !!f.personId)
    .map((f) => f.personId as string);
}

/** Records the labels from a <seen> tag; unknown labels are ignored */
export function markSeen(state: SessionState, labels: string[]): SessionState {
  const known = state.faces.filter((f) => labels.includes(f.label));
  if (known.length === 0) return state;
  const people = known.map((f) => f.personId).filter((id): id is string => id !== null);
  return {
    ...state,
    mentioned: [...new Set([...state.mentioned, ...known.map((f) => f.label)])],
    mentionedPeople: [...new Set([...state.mentionedPeople, ...people])],
  };
}

/** A recognized face worth keeping as a new avatar of that person */
export function shouldAutoSave(
  face: SessionFace,
  state: SessionState,
  personPhotos: { singleFace: boolean; embedding?: Float32Array }[]
): boolean {
  if (face.kind !== 'sure' || !face.personId || state.autoSaved.includes(face.personId)) return false;
  if (personPhotos.filter((p) => p.singleFace).length >= MAX_PHOTOS_PER_PERSON) return false;
  return personPhotos.every((p) => !p.embedding || cosine(face.embedding, p.embedding) < AUTO_AVATAR_MAX_SIMILARITY);
}

/**
 * The face an automatic avatar was started for, if it is still the same sure person of the
 * same chat session (a photo takes a while; a correction or a new session may come meanwhile)
 */
export function autoSaveTarget(
  state: SessionState,
  label: string,
  expected: { sessionId: string; personId: string }
): SessionFace | null {
  if (state.sessionId !== expected.sessionId) return null;
  const face = state.faces.find((f) => f.label === label);
  if (!face || face.kind !== 'sure' || face.personId !== expected.personId) return null;
  return face;
}

/**
 * Gives a face crop taken for `label` to that face, only in the session it was taken for
 * (labels restart in a new session) and only when the face has no crop yet
 */
export function attachCrop(
  state: SessionState,
  sessionId: string,
  label: string,
  cropUri: string
): { state: SessionState; kept: boolean } {
  if (state.sessionId !== sessionId) return { state, kept: false };
  const face = state.faces.find((f) => f.label === label);
  if (!face || face.cropUri) return { state, kept: false };
  return { state: { ...state, faces: state.faces.map((f) => (f === face ? { ...f, cropUri } : f)) }, kept: true };
}

export function recordAutoSave(state: SessionState, label: string, personId: string, photoId: string): SessionState {
  return {
    ...state,
    autoSaved: [...state.autoSaved, personId],
    autoPhotoByLabel: { ...state.autoPhotoByLabel, [label]: photoId },
  };
}

/** A recognized person in view right now (`presentLabels`) to greet after a quiet moment, or null */
export function pickGreeting(
  state: SessionState,
  now: number,
  lastActivityAt: number,
  busy: boolean,
  presentLabels: string[]
): SessionFace | null {
  if (busy) return null;
  return (
    state.faces.find(
      (f) =>
        f.kind === 'sure' &&
        presentLabels.includes(f.label) &&
        !state.greeted.includes(f.label) &&
        !alreadyTalkedAbout(f, state) &&
        now - Math.max(f.seenAt, lastActivityAt) >= GREET_SILENCE_MS
    ) ?? null
  );
}

/**
 * Drops a session face and every mark of its label (first meeting: the stranger's photo became
 * the main user's first avatar, and the main user is never a session face). The label is not reused.
 */
export function removeFace(state: SessionState, label: string): SessionState {
  if (!state.faces.some((f) => f.label === label)) return state;
  const { [label]: _dropped, ...autoPhotoByLabel } = state.autoPhotoByLabel;
  return {
    ...state,
    faces: state.faces.filter((f) => f.label !== label),
    mentioned: state.mentioned.filter((l) => l !== label),
    greeted: state.greeted.filter((l) => l !== label),
    autoPhotoByLabel,
  };
}

export function markGreeted(state: SessionState, label: string): SessionState {
  return markSeen({ ...state, greeted: [...state.greeted, label] }, [label]);
}

const GREETINGS = ['{name}来啦!', '嗨,{name}~', '哎,{name}也在呀'];

export function greetingText(name: string, index: number): string {
  return GREETINGS[index % GREETINGS.length].replace('{name}', name);
}
