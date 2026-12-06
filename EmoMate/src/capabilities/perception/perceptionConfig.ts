export const FACE_INTERVAL_MS = 200;
export const OBJECT_INTERVAL_MS = 2000;
/** Not used by the frame output any more: frames arrive upright at the camera's own size (768x1024) */
export const FRAME_TARGET = { width: 640, height: 480 };

export const TRACK_STABLE_MS = 1000;
export const TRACK_LOST_MS = 1500;
export const PERSON_LEFT_CONFIRM_MS = 10_000;
export const MAX_RECOGNIZE_ATTEMPTS = 2;
/** Minimum gap between recognition attempts of one track */
export const RECOGNIZE_RETRY_MS = 2000;
export const MATCH_MAX_DISTANCE = 0.25;

/** Facial emotion is confirmed by a vote over the samples of the last EMOTION_WINDOW_MS */
export const EMOTION_WINDOW_MS = 1000;
/** When the 1 s window has too few samples (several faces share the model), look back this far */
export const EMOTION_MAX_WINDOW_MS = 2000;
export const EMOTION_MIN_SAMPLES = 3;
/** Share of the window one emotion needs to be confirmed */
export const EMOTION_AGREE_RATIO = 0.75;

// Facial emotion model thresholds, from the 2026-12-06 device data (front camera):
// smiles scored 0.92-1.0, surprise 0.63-0.87 (calm faces leak up to 0.5),
// sadness with open eyes 0.43-0.67. A frowning sad face reads as closed eyes to MLKit
// (eye-open 0.01-0.02) with sadness 0.61-0.91, while squinting / half-closed eyes scored
// sadness <= 0.34 and looking down at the phone about 0.05.
export const EMOTION_JOY_MIN = 0.6;
export const EMOTION_SURPRISE_MIN = 0.6;
export const EMOTION_SAD_MIN = 0.4;
/** Below this MLKit eye-open probability the eyes count as closed */
export const EMOTION_SAD_MIN_EYE_OPEN = 0.35;
/** With closed eyes, sadness needs this score; weaker sadness counts as neutral */
export const EMOTION_SAD_MIN_EYES_CLOSED = 0.6;
/** Beyond this head yaw (degrees), a frame is not trusted */
export const EMOTION_MAX_YAW = 25;

export const OBJECT_MIN_SCORE = 0.5;
export const OBJECT_APPEAR_WINDOW_MS = 4000;
export const OBJECT_GONE_MS = 10_000;

export const MAX_EVENTS_PER_SESSION = 60;
export const DEBUG_OVERLAY_INTERVAL_MS = 200;
