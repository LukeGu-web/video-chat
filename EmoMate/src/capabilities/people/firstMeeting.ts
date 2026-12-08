/**
 * First meeting (spec 1.5, revised 2026-12-08):
 * - the main user is set up in the background: with no avatar of the main user and one stable
 *   stranger face on the front camera, a silent photo gives the first avatar and the track
 *   becomes the main user
 * - asking the name happens inside a reply, only for the confirmed main user, once per session
 * Pure rules; the timer and the photo live in useFaceRecognition, the prompt part in
 * useAIConversationFlow.
 */
import type { CameraPosition } from '../perception/types';
import { fieldText } from './fields';
import { FIRST_MEET_CAPTURE_BACKOFF_MS, FIRST_MEET_STABLE_MS } from './peopleConfig';
import { ME_ID, type Person } from './types';

export interface FirstMeetFace {
  /** Session face label of the track (null while it has none) */
  label: string | null;
  isMe: boolean;
  /** The track is bound as a stranger */
  stranger: boolean;
  /** How long the face has been in view */
  sinceMs: number;
}

/** Tries of the background main-user photo for one face of one chat session */
export interface CaptureTries {
  label: string;
  sessionId: string;
  /** Tries that took a photo but saved nothing */
  failures: number;
  lastTryAt: number;
}

/** Wait before the next try after `failures` failed ones (the first wait also follows a try without a photo) */
export function captureRetryMs(failures: number): number {
  const i = Math.min(Math.max(failures - 1, 0), FIRST_MEET_CAPTURE_BACKOFF_MS.length - 1);
  return FIRST_MEET_CAPTURE_BACKOFF_MS[i];
}

/** Records a try; `failed` is a photo that saved nothing. Another face or session starts over */
export function recordCaptureTry(
  tries: CaptureTries | null,
  label: string,
  sessionId: string,
  now: number,
  failed: boolean
): CaptureTries {
  const same = tries !== null && tries.label === label && tries.sessionId === sessionId;
  return { label, sessionId, failures: (same ? tries.failures : 0) + (failed ? 1 : 0), lastTryAt: now };
}

/** The tries start over (null) once their face is out of view or the chat session changed */
export function keepCaptureTries(
  tries: CaptureTries | null,
  labelsInView: (string | null)[],
  sessionId: string
): CaptureTries | null {
  if (!tries || tries.sessionId !== sessionId || !labelsInView.includes(tries.label)) return null;
  return tries;
}

/**
 * The label of the face to take as the main user's first avatar when every condition holds,
 * else null: no avatar of the main user, front camera, exactly one face, bound as a stranger,
 * in view at least FIRST_MEET_STABLE_MS, and the backoff after earlier tries of that face
 * passed. She does not need to be idle (the photo is silent).
 */
export function shouldCaptureMainUser(args: {
  mePhotoCount: number;
  position: CameraPosition | null;
  faces: FirstMeetFace[];
  tries: CaptureTries | null;
  now: number;
}): string | null {
  if (args.mePhotoCount > 0 || args.position !== 'front' || args.faces.length !== 1) return null;
  const [face] = args.faces;
  if (face.isMe || !face.stranger || face.label === null || face.sinceMs < FIRST_MEET_STABLE_MS) return null;
  const { tries } = args;
  if (tries && tries.label === face.label && args.now - tries.lastTryAt < captureRetryMs(tries.failures)) return null;
  return face.label;
}

/**
 * This turn's frame block asks the main user's name: a track confirmed as the main user is in
 * view, the main user has no name, and no prompt of this chat session asked yet
 * (`askedSessionId` is the session of the last prompt that asked)
 */
export function shouldAskName(args: {
  meInView: boolean;
  meName: string | null;
  sessionId: string;
  askedSessionId: string | null;
}): boolean {
  return args.meInView && !args.meName && args.askedSessionId !== args.sessionId;
}

/** How the main user is called (name field, else the first alias); null without one */
export function mainUserName(people: Person[]): string | null {
  const me = people.find((p) => p.id === ME_ID);
  if (!me) return null;
  return fieldText(me.fields.name?.value).trim() || me.aliases[0] || null;
}
