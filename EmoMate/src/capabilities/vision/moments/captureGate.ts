/**
 * Minimal coordination between photos the user asked for and silent photos (face crops, the
 * user's own avatar), so "看看这个" is never delayed long or lost (stage 3 brings a full priority
 * channel):
 * - while a user photo is pending or in progress, a silent photo that has not started is dropped
 *   (the caller treats it as "no photo" and tries again the next time its conditions hold)
 * - a user photo waits for a silent photo already in progress (a few hundred ms), then runs
 * Silent photos run one at a time. One shared gate for the app (`captureGate`); the factory is
 * for tests.
 */

export type SilentResult<T> = { dropped: true } | { dropped: false; value: T };

export interface CaptureGate {
  /** Runs a photo the user asked for: pending at once, after any silent photo in progress */
  runUser<T>(capture: () => Promise<T>): Promise<T>;
  /** Runs a silent photo unless a user photo is pending (then dropped, `capture` not called) */
  runSilent<T>(capture: () => Promise<T>): Promise<SilentResult<T>>;
  /** A user photo is waiting or in progress */
  isUserCapturePending(): boolean;
}

export function createCaptureGate(): CaptureGate {
  let userPending = 0;
  // The silent photo in progress; settles (never rejects) and clears itself when it is done
  let silentInFlight: Promise<void> | null = null;

  const waitForSilent = async () => {
    while (silentInFlight) await silentInFlight;
  };

  return {
    async runUser<T>(capture: () => Promise<T>): Promise<T> {
      userPending++;
      try {
        await waitForSilent();
        return await capture();
      } finally {
        userPending--;
      }
    },

    async runSilent<T>(capture: () => Promise<T>): Promise<SilentResult<T>> {
      // Behind another silent photo; with none in progress this starts right away (same tick,
      // so a user photo asked for after this call waits for it instead of dropping it)
      if (silentInFlight) await waitForSilent();
      // Checked right before the photo starts: a user photo goes first
      if (userPending > 0) return { dropped: true };
      const run = (async () => capture())();
      const settled: Promise<void> = run.then(
        () => undefined,
        () => undefined
      ).then(() => {
        if (silentInFlight === settled) silentInFlight = null;
      });
      silentInFlight = settled;
      return { dropped: false, value: await run };
    },

    isUserCapturePending: () => userPending > 0,
  };
}

/** The app's one gate between user photos and silent photos */
export const captureGate = createCaptureGate();
