/**
 * Tunable constants for continuous listening.
 * Values come from docs/superpowers/specs/2026-12-02-continuous-listening-design.md.
 */

/** Short replies ("好", "yeah") count as meaningful this long after the AI finishes a turn. */
export const SHORT_REPLY_WINDOW_MS = 8000;

/** Pause after the AI stops speaking, to let the speaker tail die out before listening again. */
export const COOLDOWN_MS = 500;

/** Restart delays after consecutive failed sessions (too short or ended by an error); the last value is the cap. */
export const BACKOFF_STEPS_MS: readonly number[] = [500, 1000, 2000, 4000, 8000, 10000];

/**
 * A session that ran at least this long and ended without an error is healthy
 * (the user was just quiet), so it restarts after QUICK_RESTART_MS instead of backing off.
 */
export const MIN_HEALTHY_SESSION_MS = 1000;

/** Restart delay after a healthy session that produced nothing usable. */
export const QUICK_RESTART_MS = 300;

/**
 * Own end-of-speech detection: once the recognizer's transcript stops changing for this long,
 * the session is stopped to get the final result. Without it, iOS waits for its own endpointer
 * (up to ~3s of silence on iOS 17-), which makes replies feel slow.
 */
export const END_OF_SPEECH_SILENCE_MS = 1200;

/** Safety net: a turn that never reports completion is forced to end after this long. */
export const TURN_TIMEOUT_MS = 45000;

/** Minimum meaningful units (Chinese characters or English words) outside the short-reply window. */
export const MIN_MEANINGFUL_CHARS = 2;

/** Interjections that carry no content. Chinese entries are single characters. */
export const FILLER_WORDS: Record<'zh' | 'en', readonly string[]> = {
  zh: ['嗯', '啊', '呃', '哦', '哈', '唉', '额', '噢', '哎'],
  en: ['uh', 'um', 'hmm', 'ah', 'oh', 'er'],
};

/** Whole-utterance replies accepted inside the short-reply window. */
export const SHORT_REPLIES: Record<'zh' | 'en', readonly string[]> = {
  zh: ['好', '好的', '对', '是', '是的', '不', '不是', '嗯', '行', '可以', '没有'],
  en: ['yes', 'yeah', 'yep', 'no', 'nope', 'ok', 'okay', 'sure'],
};
