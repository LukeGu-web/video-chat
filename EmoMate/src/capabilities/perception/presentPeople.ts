/**
 * Pure helpers used by usePerception: who is in view, how they are named in events,
 * and which faces the track reducer can follow.
 */
import type { EmotionType } from '../../types/emotion';
import { displayName } from '../people/fields';
import type { Person } from '../people/types';
import type { Track } from './trackReducer';
import type { FaceSample } from './types';

export const STRANGER_NAME = '一个陌生人';

export interface PresentFace {
  faceLabel: string;
  emotion: EmotionType;
}

/** Name of the person bound to a session face label; strangers and unknown labels are a stranger */
export function nameForFace(
  faceLabel: string,
  sessionFaces: { label: string; personId: string | null }[],
  people: Person[]
): string {
  const personId = sessionFaces.find((f) => f.label === faceLabel)?.personId;
  const person = personId ? people.find((p) => p.id === personId) : undefined;
  return person ? displayName(person) : STRANGER_NAME;
}

/** MLKit gives -1 when it has no tracking id: such faces cannot be tracked (they would share one id) */
export function trackableFaces(faces: FaceSample[]): FaceSample[] {
  return faces.filter((f) => f.trackingId !== -1);
}

/** Recognized faces in view (one per label) with their stabilized emotion */
export function presentFacesFromTracks(tracks: Track[]): PresentFace[] {
  const result: PresentFace[] = [];
  for (const t of tracks) {
    if (t.isMe || t.faceLabel === null) continue;
    if (result.some((p) => p.faceLabel === t.faceLabel)) continue;
    result.push({ faceLabel: t.faceLabel, emotion: t.emotion.current });
  }
  return result;
}

/** Stabilized emotion of the user, null when the user is not in view */
export function userEmotionFromTracks(tracks: Track[]): EmotionType | null {
  return tracks.find((t) => t.isMe)?.emotion.current ?? null;
}

/** Exactly one tracked face and it is the user */
export function meAloneInTracks(tracks: Track[]): boolean {
  return tracks.length === 1 && tracks[0].isMe;
}

/**
 * Whether the faces in view keep the camera private from look_at_camera. A lone face may be
 * the user at an awkward angle or not recognized yet; only a second face that is not the user
 * keeps the camera private.
 */
export function lookBlockedByTracks(tracks: Track[]): boolean {
  return tracks.length >= 2 && tracks.some((t) => !t.isMe);
}

/** Tracked faces that are not the user and have no recognized label (failed or pending recognition) */
export function unrecognizedOthersCount(tracks: Track[]): number {
  return tracks.filter((t) => !t.isMe && t.faceLabel === null).length;
}

/** Faces in view plus this turn's photo labels (no emotion known: neutral), one per label */
export function mergePresentFaces(present: PresentFace[], photoLabels: string[] | null): PresentFace[] {
  const result = [...present];
  for (const label of photoLabels ?? []) {
    if (!result.some((p) => p.faceLabel === label)) result.push({ faceLabel: label, emotion: 'neutral' });
  }
  return result;
}
