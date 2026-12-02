/**
 * Tunable constants for visual moments.
 * Values come from docs/superpowers/specs/2026-12-02-visual-moments-design.md
 * and are meant to be tuned on a real device.
 */

/** Wait for the picture to settle before taking a photo after a flip or occlusion */
export const SETTLE_MS = 1000;

/** A face must have been visible this long before its disappearance counts as an occlusion */
export const FACE_PRESENT_BEFORE_OCCLUSION_MS = 3000;

/** The face must stay gone this long (covered by SETTLE_MS) */
export const OCCLUSION_MS = SETTLE_MS;

/** A moment this long before the user started talking still belongs to the utterance */
export const UTTERANCE_LOOKBACK_MS = 3000;

/** An unused moment is observed in the background after this long */
export const BACKGROUND_OBSERVE_DELAY_MS = 8000;

/** The same trigger fires at most once per this period */
export const MOMENT_COOLDOWN_MS = 5000;

/** Maximum background observations per chat session */
export const MAX_BACKGROUND_OBSERVATIONS = 20;

/** Moments kept in memory by the state machine */
export const MAX_KEPT_MOMENTS = 10;

/** Photos are resized to this height (the app is portrait only) */
export const PHOTO_HEIGHT_PX = 768;

/** JPEG quality of stored photos */
export const PHOTO_QUALITY = 0.7;

/** A chat session ends after this long without conversation */
export const SESSION_IDLE_MS = 30 * 60 * 1000;

/** Observations and photos are kept this long */
export const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

/** At most this many observations go into a prompt */
export const MAX_PROMPT_OBSERVATIONS = 10;

/** Give up on an on-demand photo after this long */
export const CAPTURE_TIMEOUT_MS = 3000;

/** Assumed utterance length when the start time is unknown (manual debug mode) */
export const DEFAULT_UTTERANCE_MS = 5000;
