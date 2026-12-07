/**
 * When to try taking an avatar of the main user: the confirmed user is alone in view, at most one saved
 * per day, a few attempts per day, until MAX_PHOTOS_PER_PERSON photos exist.
 */
import { MAX_PHOTOS_PER_PERSON, SELF_AVATAR_MAX_ATTEMPTS_PER_DAY } from './peopleConfig';

export type SelfAvatarState = { day: string; attempts: number; savedToday: boolean };

/**
 * How a self-avatar try ended: saved; a photo was taken but nothing saved; or no photo was
 * taken at all (no target, no longer alone, camera off, a user photo first), which is not
 * counted as an attempt
 */
export type SelfAvatarOutcome = 'saved' | 'not-saved' | 'no-photo';

export function shouldTrySelfAvatar(args: {
  /** Exactly one face in view and its track is the user */
  meAlone: boolean;
  photoCount: number;
  state: SelfAvatarState;
  today: string;
}): boolean {
  if (!args.meAlone || args.photoCount >= MAX_PHOTOS_PER_PERSON) return false;
  if (args.state.day !== args.today) return true;
  return !args.state.savedToday && args.state.attempts < SELF_AVATAR_MAX_ATTEMPTS_PER_DAY;
}

export function recordSelfAvatarAttempt(
  state: SelfAvatarState,
  today: string,
  outcome: SelfAvatarOutcome
): SelfAvatarState {
  if (outcome === 'no-photo') return state;
  const base = state.day === today ? state : { day: today, attempts: 0, savedToday: false };
  return { day: today, attempts: base.attempts + 1, savedToday: base.savedToday || outcome === 'saved' };
}

/** Local calendar day, e.g. 2026-12-03 */
export function localDay(now: number): string {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
