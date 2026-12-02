export type KeyProvider = 'claude' | 'fish';

type Listener = (provider: KeyProvider) => void;

const listeners = new Set<Listener>();

/** Called by request sites when a provider answers 401 (key invalid or revoked). */
export function reportKeyRejected(provider: KeyProvider): void {
  for (const listener of Array.from(listeners)) {
    try {
      listener(provider);
    } catch {
      // One failing listener must not stop the others.
    }
  }
}

/** Subscribes to key-rejected events. Returns an unsubscribe function. */
export function subscribeKeyRejected(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
