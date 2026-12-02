/**
 * Pure helpers for the per-session observation log: session boundaries,
 * labels, prompt formatting and retention.
 */

import { MAX_PROMPT_OBSERVATIONS, RETENTION_MS, SESSION_IDLE_MS } from './momentsConfig';
import type { MomentTrigger } from './types';

export interface ObservationEntry {
  /** Same as the moment id */
  id: string;
  sessionId: string;
  /** "o1", "o2"... per session; used in prompts and <mentioned> tags */
  label: string;
  trigger: MomentTrigger;
  photoUri: string;
  createdAt: number;
  observation: string | null;
  observedBy: 'reply' | 'background' | null;
  userText?: string;
  replyText?: string;
  mentioned: boolean;
}

export interface SessionState {
  sessionId: string;
  lastActivityAt: number;
}

/** Records activity; a long idle gap starts a new session */
export function touchSession(session: SessionState, now: number): SessionState {
  if (now - session.lastActivityAt > SESSION_IDLE_MS) {
    return { sessionId: `s${now}`, lastActivityAt: now };
  }
  return { ...session, lastActivityAt: now };
}

export function nextLabel(entries: ObservationEntry[], sessionId: string): string {
  const count = entries.filter((e) => e.sessionId === sessionId).length;
  return `o${count + 1}`;
}

function formatTime(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** One line per observation of the session, newest 10, oldest first; '' when none */
export function formatObservationsForPrompt(entries: ObservationEntry[], sessionId: string): string {
  return entries
    .filter((e) => e.sessionId === sessionId && e.observation !== null)
    .sort((a, b) => a.createdAt - b.createdAt)
    .slice(-MAX_PROMPT_OBSERVATIONS)
    .map(
      (e) =>
        `[${e.label}] ${formatTime(e.createdAt)} ${e.observation}${e.mentioned ? '(已提过)' : '(还没提过)'}`
    )
    .join('\n');
}

export function selectExpired(entries: ObservationEntry[], now: number): ObservationEntry[] {
  return entries.filter((e) => now - e.createdAt > RETENTION_MS);
}
