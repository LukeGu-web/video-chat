/**
 * Pure helpers for the per-session observation log: session boundaries,
 * labels, prompt formatting and retention.
 */

import { MAX_PROMPT_OBSERVATIONS, RETENTION_MS, SESSION_IDLE_MS } from './momentsConfig';
import { SHORT_TERM_MS } from '../../prompt/promptConfig';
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

export type ObservationLevel = 5 | 4 | 3 | 2 | 1;

/** Importance of an entry: photo 5, people 4, objects 3, emotion 2, camera flip 1 */
export function levelOf(e: ObservationEntry): ObservationLevel {
  if (e.kind !== 'event') return 5;
  switch (e.eventType) {
    case 'person-appeared':
    case 'person-left':
      return 4;
    case 'object-appeared':
    case 'object-gone':
      return 3;
    case 'emotion-changed':
      return 2;
    default:
      return 1;
  }
}

/**
 * Whether a new event is logged. At the session cap the earliest already-analyzed
 * entry of the lowest level below the new event's level is evicted; with no
 * such entry the new event is dropped. A repeated emotion is never added.
 */
export function addEventDecision(
  entries: ObservationEntry[],
  sessionId: string,
  input: EventInput,
  analyzedAt: number
): { add: boolean; evictId: string | null } {
  const inSession = entries.filter((e) => e.sessionId === sessionId);
  if (
    input.type === 'emotion-changed' &&
    inSession.some(
      (e) =>
        e.kind === 'event' &&
        e.eventType === 'emotion-changed' &&
        e.subjectKey === input.subjectKey &&
        e.text === input.text
    )
  ) {
    return { add: false, evictId: null };
  }
  if (inSession.length < MAX_EVENTS_PER_SESSION) return { add: true, evictId: null };

  const newLevel = levelOf({ kind: 'event', eventType: input.type } as ObservationEntry);
  let victim: ObservationEntry | null = null;
  for (const e of inSession) {
    const level = levelOf(e);
    if (level >= newLevel || e.createdAt >= analyzedAt) continue;
    if (!victim || level < levelOf(victim) || (level === levelOf(victim) && e.createdAt < victim.createdAt)) {
      victim = e;
    }
  }
  return victim ? { add: true, evictId: victim.id } : { add: false, evictId: null };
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

/**
 * Observations of the session within the short-term span: the top 10 by level,
 * then newest, printed oldest first; '' when none
 */
export function formatObservationsForPrompt(entries: ObservationEntry[], sessionId: string, now: number): string {
  return entries
    .filter((e) => e.sessionId === sessionId && lineText(e) != null && now - e.createdAt <= SHORT_TERM_MS)
    .sort((a, b) => levelOf(b) - levelOf(a) || b.createdAt - a.createdAt)
    .slice(0, MAX_PROMPT_OBSERVATIONS)
    .sort((a, b) => a.createdAt - b.createdAt)
    .map(
      (e) =>
        `[${e.label}] ${formatTime(e.createdAt)} ${lineText(e)}${e.mentioned ? '(已提过)' : '(还没提过)'}`
    )
    .join('\n');
}

/**
 * Events expire after the short-term span, but only once memory extraction has
 * read them (createdAt < analyzedAt); photos expire after the retention period
 */
export function selectExpired(entries: ObservationEntry[], now: number, analyzedAt: number): ObservationEntry[] {
  return entries.filter((e) =>
    e.kind === 'event' ? now - e.createdAt > SHORT_TERM_MS && e.createdAt < analyzedAt : now - e.createdAt > RETENTION_MS
  );
}
