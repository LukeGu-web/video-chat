/**
 * First meeting: the main user has no avatar and one stranger face sits on the front camera,
 * so she introduces herself and asks the owner's name (or confirms a name she already has).
 * Pure rules; the timer and the bookkeeping live in useFaceRecognition.
 */
import type { CameraPosition } from '../perception/types';
import {
  FIRST_MEET_GONE_GRACE_MS,
  FIRST_MEET_MAX_PER_DAY,
  FIRST_MEET_RETRY_MS,
  FIRST_MEET_STABLE_MS,
} from './peopleConfig';

export type FirstMeetState = { day: string; asked: number; lastAskedAt: number };

export const initialFirstMeetState: FirstMeetState = { day: '', asked: 0, lastAskedAt: 0 };

export interface FirstMeetFace {
  /** Session face label of the track (null while it has none) */
  label: string | null;
  isMe: boolean;
  /** The track is bound as a stranger */
  stranger: boolean;
  /** How long the face has been in view */
  sinceMs: number;
}

/** The label of the face to ask about when every condition holds, else null */
export function shouldStartFirstMeeting(args: {
  mePhotoCount: number;
  position: CameraPosition | null;
  faces: FirstMeetFace[];
  idle: boolean;
  state: FirstMeetState;
  today: string;
  now: number;
}): string | null {
  const { state } = args;
  if (args.mePhotoCount > 0 || args.position !== 'front' || !args.idle) return null;
  if (args.faces.length !== 1) return null;
  const [face] = args.faces;
  if (face.isMe || !face.stranger || face.label === null || face.sinceMs < FIRST_MEET_STABLE_MS) return null;
  const askedToday = state.day === args.today ? state.asked : 0;
  if (askedToday >= FIRST_MEET_MAX_PER_DAY) return null;
  if (state.asked > 0 && args.now - state.lastAskedAt < FIRST_MEET_RETRY_MS) return null;
  return face.label;
}

export function recordFirstMeetingAsked(state: FirstMeetState, today: string, now: number): FirstMeetState {
  const asked = state.day === today ? state.asked : 0;
  return { day: today, asked: asked + 1, lastAskedAt: now };
}

/**
 * A first meeting in progress is over: the retry time passed, the main user has an avatar, or
 * the face has been out of view for FIRST_MEET_GONE_GRACE_MS (`lastInViewAt` is when its label
 * was last held by a track)
 */
export function firstMeetingOver(args: {
  now: number;
  askedAt: number;
  mePhotoCount: number;
  inView: boolean;
  lastInViewAt: number;
}): boolean {
  if (args.now - args.askedAt >= FIRST_MEET_RETRY_MS || args.mePhotoCount > 0) return true;
  return !args.inView && args.now - args.lastInViewAt >= FIRST_MEET_GONE_GRACE_MS;
}

/** What she says to start the first meeting */
export function firstMeetingLine(name: string | null): string {
  return name ? `是${name}吗?好像还没好好看过你的样子~` : '你好呀,我是兰兰~第一次见面,我该怎么称呼你呀?';
}

/** The faces without the first-meeting face (it is the owner, not listed as a stranger) */
export function withoutFirstMeetFace<T extends { label: string }>(faces: T[], label: string | null): T[] {
  return label === null ? faces : faces.filter((f) => f.label !== label);
}

/** She asked and is waiting for the answer (until the retry time) */
export function firstMeetingWaiting(meet: { askedAt: number } | null, now: number): boolean {
  return meet !== null && now - meet.askedAt < FIRST_MEET_RETRY_MS;
}

// The first meeting being waited on, read by the silence topics (spec 2.3: a higher one waiting
// keeps the lower ones quiet). Module state: the two hooks live in different trees of the screen.
let heldBy: { askedAt: number } | null = null;

/** Set while a first meeting is asked and waiting; null when it is over */
export function holdSilenceTopics(meet: { askedAt: number } | null): void {
  heldBy = meet;
}

/** The silence topics must not speak now */
export function silenceTopicsHeld(now: number): boolean {
  return firstMeetingWaiting(heldBy, now);
}
