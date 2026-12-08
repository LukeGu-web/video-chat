import { isHealthyEndCode } from './speechErrors';

/** What one finished recognition session reports (without its id). */
export interface SessionReport {
  transcript: string;
  fatalError: boolean;
  /** From the `start` event to the `end` event; 0 if the session never started */
  durationMs: number;
  /** Non-fatal error code reported during the session, or null */
  errorCode: string | null;
}

export interface SessionTracker {
  /** Call before asking the recognizer to start: clears everything from the previous session */
  begin(): void;
  onStart(now: number): void;
  onResult(transcript: string): void;
  onError(code: string, fatal: boolean): void;
  /** Returns the session's report and clears the per-session values */
  onEnd(now: number): SessionReport;
}

/**
 * Per-session bookkeeping for useSpeechToText, kept apart from React so it can be tested.
 * Values are reset in begin() and onEnd(), never in onStart(): an error can arrive before `start`.
 */
export function createSessionTracker(): SessionTracker {
  let transcript = '';
  let fatalError = false;
  let startedAt: number | null = null;
  let errorCode: string | null = null;

  const reset = () => {
    transcript = '';
    fatalError = false;
    startedAt = null;
    errorCode = null;
  };

  return {
    begin: reset,
    onStart(now) {
      startedAt = now;
    },
    onResult(text) {
      transcript = text;
    },
    onError(code, fatal) {
      if (fatal) {
        fatalError = true;
        return;
      }
      // A failure code wins over a silence code, so a later no-speech cannot hide a real failure
      if (errorCode === null || isHealthyEndCode(errorCode)) {
        errorCode = code;
      }
    },
    onEnd(now) {
      const report: SessionReport = {
        transcript,
        fatalError,
        durationMs: startedAt === null ? 0 : now - startedAt,
        errorCode,
      };
      reset();
      return report;
    },
  };
}
