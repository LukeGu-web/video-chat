/**
 * Global constants of the per-turn prompt.
 * Spec: docs/superpowers/specs/2026-12-07-prompt-restructure-design.md
 */

/** "Short term": passive events, the chat window and the short-term memory block all use this span */
export const SHORT_TERM_MS = 30 * 60_000;

/** At most this many recent messages go into the chat window */
export const CHAT_WINDOW_MAX = 10;

/** Extraction fallback: run before messages are about to leave the 30-minute window */
export const EXTRACT_BEFORE_EXPIRY_MS = 25 * 60_000;

/** Extraction fallback: run before messages are about to fall out of the 10-message window */
export const EXTRACT_BEFORE_WINDOW = 9;
