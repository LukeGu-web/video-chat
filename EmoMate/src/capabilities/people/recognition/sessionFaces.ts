/**
 * Who has been seen in this chat session, and what the character has already said
 * about them. Pure: the recognition store keeps one of these per session.
 */
import { MAX_PHOTOS_PER_PERSON } from '../peopleConfig';
import type { FaceVerdict } from './classify';
import { AUTO_AVATAR_MAX_SIMILARITY, FACE_IN_VIEW_MS, GREET_SILENCE_MS, STRANGER_MATCH } from './recognitionConfig';
import { cosine } from './vectors';

export type RecognizedFace = FaceVerdict & { embedding: Float32Array; cropUri: string };

export interface SessionFace {
  /** Temporary id used in the prompt and in tags: f1, f2, ... */
  label: string;
  kind: 'sure' | 'maybe' | 'stranger';
  personId: string | null;
  score: number;
  embedding: Float32Array;
  cropUri: string;
  seenAt: number;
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
    const entry = { kind: v.kind, personId: v.personId, score: v.score, embedding: v.embedding, cropUri: v.cropUri, seenAt: now };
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

const inView = (f: SessionFace, now: number) => now - f.seenAt <= FACE_IN_VIEW_MS;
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
    .filter((f) => inView(f, now) || presentLabels.includes(f.label))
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

export function markGreeted(state: SessionState, label: string): SessionState {
  return markSeen({ ...state, greeted: [...state.greeted, label] }, [label]);
}

const GREETINGS = ['{name}来啦!', '嗨,{name}~', '哎,{name}也在呀'];

export function greetingText(name: string, index: number): string {
  return GREETINGS[index % GREETINGS.length].replace('{name}', name);
}
