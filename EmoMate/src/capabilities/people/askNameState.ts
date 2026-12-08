/**
 * The chat session whose prompt last asked the main user's name (asked once per session).
 * Module state, so an account reset can clear it and a screen remount keeps it.
 */
let askedSessionId: string | null = null;

export function askedNameSession(): string | null {
  return askedSessionId;
}

export function markNameAsked(sessionId: string): void {
  askedSessionId = sessionId;
}

/** Account reset: the name is asked again */
export function clearAskedName(): void {
  askedSessionId = null;
}
