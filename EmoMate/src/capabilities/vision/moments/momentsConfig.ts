/**
 * Tunable constants for visual moments.
 * Values come from docs/superpowers/specs/2026-12-02-visual-moments-design.md
 * and are meant to be tuned on a real device.
 */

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
