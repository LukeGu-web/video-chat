/**
 * Tunable constants for face recognition.
 * Values come from docs/superpowers/specs/2026-12-04-face-recognition-design.md
 * (spike results on a real device) and are meant to be tuned further.
 */

/** Best score at least this, and ahead of the runner-up by RECOGNIZE_MARGIN: recognized */
export const RECOGNIZE_SURE = 0.42;
/** Best score at least this (but not sure): "looks like X" */
export const RECOGNIZE_MAYBE = 0.3;
export const RECOGNIZE_MARGIN = 0.1;
/** An unknown face this close to an earlier unknown face is the same stranger */
export const STRANGER_MATCH = 0.42;
/** A face this close to an existing avatar adds nothing as a new avatar */
export const AUTO_AVATAR_MAX_SIMILARITY = 0.85;
/** How long a turn with a photo waits for recognition before it is sent */
export const RECOGNIZE_WAIT_MS = 300;
/** Silence before she may greet a recognized person on her own */
export const GREET_SILENCE_MS = 5000;
/** Stored embeddings with another version are recomputed */
export const EMBEDDING_MODEL_VERSION = 'mobilefacenet-v1';
/** Model input size */
export const MODEL_INPUT_SIZE = 112;

/** Frame recognition: faces turned further than this (degrees of yaw) are not embedded */
export const FRAME_MAX_YAW_DEG = 30;
/** Frame recognition: faces narrower than this (normalized box width) are not embedded */
export const FRAME_MIN_FACE_WIDTH = 0.12;
/** Frame recognition thresholds (from the frame-recognition spike, tuned on device) */
export const FRAME_SURE = 0.42;
export const FRAME_MAYBE = 0.3;
export const FRAME_MARGIN = 0.1;
