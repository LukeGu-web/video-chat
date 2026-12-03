/**
 * Occasional follow-up questions: which missing fields she may ask about, and how often.
 */
import { displayName, FIELD_LABELS, fieldsFor } from './fields';
import { FIELD_ASK_COOLDOWN_MS, FIELD_MAX_ASKS, FOLLOW_UP_MIN_TURNS } from './peopleConfig';
import { recentPeople } from './recentPeople';
import type { Person } from './types';

export type FollowUpState = {
  turnsSinceAsk: number;
  /** Keyed by "<personId>.<field>", e.g. "me.occupation" */
  asks: Record<string, { count: number; lastAt: number }>;
};

export const initialFollowUpState: FollowUpState = { turnsSinceAsk: FOLLOW_UP_MIN_TURNS, asks: {} };

export function canFollowUp(state: FollowUpState): boolean {
  return state.turnsSinceAsk >= FOLLOW_UP_MIN_TURNS;
}

export function listAskable(people: Person[], state: FollowUpState, now: number): { key: string; label: string }[] {
  const me = people.find((p) => p.isMe);
  const candidates = [...(me ? [me] : []), ...recentPeople(people, now)];
  const out: { key: string; label: string }[] = [];
  for (const p of candidates) {
    const owner = p.isMe ? '用户' : displayName(p);
    for (const field of fieldsFor(p)) {
      const entry = p.fields[field];
      const empty = !entry || (entry.value === null && entry.source === 'ai' && entry.state === 'normal');
      if (!empty) continue;
      const key = `${p.id}.${field}`;
      const ask = state.asks[key];
      if (ask && ask.count >= FIELD_MAX_ASKS && now - ask.lastAt < FIELD_ASK_COOLDOWN_MS) continue;
      out.push({ key, label: `${owner}的${FIELD_LABELS[field]}` });
    }
  }
  return out;
}

export function buildFollowUpPrompt(askable: { key: string; label: string }[]): string | undefined {
  if (askable.length === 0) return undefined;
  return `# 你还不知道的事
下面是你还不知道的关于用户的事。只有当前话题刚好相关时,才像朋友一样顺口问一句,不相关就别问,一次最多问一个,不要像填表。问了的话,在回复最后另起一行写 <asked>编号</asked>,这一行不会被读出来。
${askable.map((a) => `${a.key}(${a.label})`).join('\n')}`;
}

export function recordTurn(state: FollowUpState, askedKeys: string[], now: number): FollowUpState {
  if (askedKeys.length === 0) return { ...state, turnsSinceAsk: state.turnsSinceAsk + 1 };
  const asks = { ...state.asks };
  askedKeys.forEach((key) => {
    const prev = asks[key];
    // A cooled-down field starts counting again
    const fresh = !prev || now - prev.lastAt >= FIELD_ASK_COOLDOWN_MS;
    asks[key] = { count: fresh ? 1 : prev.count + 1, lastAt: now };
  });
  return { turnsSinceAsk: 0, asks };
}
