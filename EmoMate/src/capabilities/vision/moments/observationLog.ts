/**
 * Pure helpers for the per-session observation log: session boundaries,
 * labels, prompt formatting and retention.
 */

import { MAX_PROMPT_OBSERVATIONS, RETENTION_MS, SESSION_IDLE_MS } from './momentsConfig';
import type { PerceptionEventType } from '../../perception/types';
import { MAX_EVENTS_PER_SESSION } from '../../perception/perceptionConfig';
import type { MomentTrigger } from './types';

export interface ObservationEntry {
  /** Same as the moment id */
  id: string;
  sessionId: string;
  /** "e1", "e2"... per session (photos and events share the counter); used in prompts and <mentioned> tags */
  label: string;
  /** Photos only; events have no trigger */
  trigger?: MomentTrigger;
  photoUri: string;
  createdAt: number;
  observation: string | null;
  observedBy: 'reply' | 'background' | null;
  userText?: string;
  replyText?: string;
  mentioned: boolean;
  /** Absent = photo (entries persisted before events existed) */
  kind?: 'photo' | 'event';
  eventType?: PerceptionEventType;
  subjectKey?: string;
  /** Event description; events have photoUri '' and observation null */
  text?: string;
}

export interface EventInput {
  type: PerceptionEventType;
  subjectKey: string;
  text: string;
  at: number;
}

/** False when the session is at the event cap or the same emotion was already logged for that subject */
export function shouldAddEvent(entries: ObservationEntry[], sessionId: string, input: EventInput): boolean {
  const events = entries.filter((e) => e.sessionId === sessionId && e.kind === 'event');
  if (events.length >= MAX_EVENTS_PER_SESSION) return false;
  if (
    input.type === 'emotion-changed' &&
    events.some((e) => e.eventType === 'emotion-changed' && e.subjectKey === input.subjectKey && e.text === input.text)
  ) {
    return false;
  }
  return true;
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
  // Max suffix + 1, so a label freed by deletion is never reused within the session
  let max = 0;
  for (const e of entries) {
    if (e.sessionId !== sessionId) continue;
    const m = /^e(\d+)$/.exec(e.label);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `e${max + 1}`;
}

export function formatTime(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function lineText(e: ObservationEntry): string | null | undefined {
  return e.kind === 'event' ? e.text : e.observation;
}

/** One line per observation of the session, newest 10, oldest first; '' when none */
export function formatObservationsForPrompt(entries: ObservationEntry[], sessionId: string): string {
  return entries
    .filter((e) => e.sessionId === sessionId && lineText(e) != null)
    .sort((a, b) => a.createdAt - b.createdAt)
    .slice(-MAX_PROMPT_OBSERVATIONS)
    .map(
      (e) =>
        `[${e.label}] ${formatTime(e.createdAt)} ${lineText(e)}${e.mentioned ? '(已提过)' : '(还没提过)'}`
    )
    .join('\n');
}

export function selectExpired(entries: ObservationEntry[], now: number): ObservationEntry[] {
  return entries.filter((e) => now - e.createdAt > RETENTION_MS);
}
