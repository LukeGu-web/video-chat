/**
 * Tunable constants for people memory.
 * Values come from docs/superpowers/specs/2026-12-03-person-memory-design.md.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

export const MAX_PHOTOS_PER_PERSON = 5;
/** User turns that must pass after a follow-up question before the next one */
export const FOLLOW_UP_MIN_TURNS = 10;
/** A field asked this many times without an answer is paused */
export const FIELD_MAX_ASKS = 2;
export const FIELD_ASK_COOLDOWN_MS = 7 * DAY_MS;
/** People mentioned or updated within this period go into the prompt */
export const RECENT_PEOPLE_MS = 7 * DAY_MS;
export const MAX_PROMPT_PEOPLE = 15;
export const MAX_PROMPT_NOTES = 10;
export const SELF_AVATAR_MAX_ATTEMPTS_PER_DAY = 3;
/** A face must be at least this share of the photo width to count as clear */
export const CLEAR_FACE_MIN_WIDTH_RATIO = 0.2;
/** A face turned further than this is not clear */
export const CLEAR_FACE_MAX_YAW_DEG = 25;
/** Messages looked at by one extraction */
export const MAX_EXTRACTION_MESSAGES = 60;

/** A photo without a description younger than this may still get one, so extraction waits for it */
export const PENDING_PHOTO_GRACE_MS = 5 * 60_000;

/** One extraction reads at most this many of the newest observation lines */
export const MAX_EXTRACTION_OBSERVATION_LINES = 50;

/** First meeting: the stranger face must be in view this long before its photo is taken as the main user */
export const FIRST_MEET_STABLE_MS = 2000;
/**
 * First meeting: wait before the next silent photo of the same face, by failed tries so far
 * (1st, 2nd, 3rd and later); starts over when the face leaves or the chat session changes
 */
export const FIRST_MEET_CAPTURE_BACKOFF_MS = [10_000, 30_000, 120_000];
