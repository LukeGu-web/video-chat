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

/** First meeting: the stranger face must be in view this long before she asks */
export const FIRST_MEET_STABLE_MS = 2000;
/** First meeting: wait this long before asking again */
export const FIRST_MEET_RETRY_MS = 3 * 60_000;
/**
 * First meeting: the asked-about face must be out of view this long before the first meeting
 * ends (leaning in can change the tracking id, and the new track has no label for a moment)
 */
export const FIRST_MEET_GONE_GRACE_MS = 5000;
/** First meeting: asked at most this many times per local day */
export const FIRST_MEET_MAX_PER_DAY = 2;
/** MMKV key (people KV) of FirstMeetState: { day, asked, lastAskedAt } */
export const FIRST_MEET_KEY = 'first_meeting_v1';
