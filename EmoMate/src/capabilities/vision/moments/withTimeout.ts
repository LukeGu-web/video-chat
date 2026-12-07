/**
 * Resolves with the promise's value, or with null if it rejects or takes longer than `ms`.
 * Used so a stuck camera never blocks a conversation turn. A value that arrives after the
 * timeout goes to `onLate` (e.g. to delete a temporary photo nobody will use).
 */
export function withTimeout<T>(promise: Promise<T>, ms: number, onLate?: (value: T) => void): Promise<T | null> {
  return new Promise<T | null>((resolve) => {
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      resolve(null);
    }, ms);
    promise.then(
      (value) => {
        if (timedOut) {
          onLate?.(value);
          return;
        }
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(null);
      }
    );
  });
}
