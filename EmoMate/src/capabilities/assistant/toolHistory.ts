/**
 * Tool calls kept in the chat history. Without them the model sees only what she said
 * ("删好啦~") and no call behind it, then copies replies that claim actions without tools,
 * or takes back real ones. Results are reduced to one line without personal details;
 * the full results are never stored. Inputs of private tools (calendar, reminders, email)
 * keep only ids and flags: titles, times, queries, recipients and draft text stay out of the
 * stored history, which is replayed even while someone else is in view.
 */

import type { ApiMessage, ToolCall, ToolRunResult } from './types';

export interface StoredToolCall {
  id: string;
  name: string;
  input: Record<string, unknown>;
  /** One short line: "成功:删了 1 个日程 E1", "成功" or the error text */
  result: string;
  isError?: true;
}

export interface ToolTrace {
  /** Each round: what she said before the calls, then the calls */
  rounds: { text: string; calls: StoredToolCall[] }[];
  /** What she said after the last round */
  finalText: string;
}

const INPUT_MAX = 200;
const ERROR_MAX = 80;
const REDACTED = '…';

// Ids ("event_id", "message_id") and booleans ("reply_all", "confirmed_by_user") are not private
const KEPT_KEY = /(^|_)id$/;

// Long strings (draft bodies) only cost tokens in the history
function trimInput(input: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input)) {
    out[k] = typeof v === 'string' && v.length > INPUT_MAX ? `${v.slice(0, INPUT_MAX)}…` : v;
  }
  return out;
}

// Keeps the input's shape (the replayed tool_use still looks like a call) without the details
function redactValue(v: unknown): unknown {
  if (typeof v === 'string') return REDACTED;
  if (Array.isArray(v)) return v.map(redactValue);
  if (v && typeof v === 'object') return redactInput(v as Record<string, unknown>);
  return v;
}

function redactInput(input: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input)) {
    out[k] = KEPT_KEY.test(k) && typeof v === 'string' ? v : redactValue(v);
  }
  return out;
}

function summarize(r: ToolRunResult): string {
  if (r.isError) {
    const first = r.content[0];
    return first && first.type === 'text' ? first.text.slice(0, ERROR_MAX) : '出错了';
  }
  return r.work ? `成功:${r.work.privateLine}` : '成功';
}

/**
 * @param roundTexts - Text spoken in each request of the reply, in order (one more than the executed rounds when the reply ended normally)
 * @param executed - Calls and results of each round whose tools ran
 * @param isPrivate - Whether a tool handles private data (its input is redacted)
 */
export function buildToolTrace(
  roundTexts: string[],
  executed: { calls: ToolCall[]; results: ToolRunResult[] }[],
  isPrivate: (toolName: string) => boolean = () => true
): ToolTrace | undefined {
  if (executed.length === 0) return undefined;
  return {
    rounds: executed.map((round, i) => ({
      text: roundTexts[i] ?? '',
      calls: round.calls.map((c, j) => ({
        id: c.id,
        name: c.name,
        input: isPrivate(c.name) ? redactInput(c.input) : trimInput(c.input),
        result: summarize(round.results[j]),
        ...(round.results[j].isError ? { isError: true as const } : {}),
      })),
    })),
    finalText: roundTexts.slice(executed.length).join(''),
  };
}

/** One stored assistant message as API messages; the time prefix goes on its first text */
export function expandAssistantMessage(prefix: string, content: string, trace: ToolTrace | undefined): ApiMessage[] {
  if (!trace) return [{ role: 'assistant', content: `${prefix}${content}` }];
  const out: ApiMessage[] = [];
  trace.rounds.forEach((round, i) => {
    const text = i === 0 ? `${prefix}${round.text}` : round.text;
    out.push({
      role: 'assistant',
      content: [
        ...(text ? [{ type: 'text', text }] : []),
        ...round.calls.map((c) => ({ type: 'tool_use', id: c.id, name: c.name, input: c.input })),
      ],
    });
    out.push({
      role: 'user',
      content: round.calls.map((c) => ({
        type: 'tool_result',
        tool_use_id: c.id,
        content: c.result,
        ...(c.isError ? { is_error: true } : {}),
      })),
    });
  });
  // Always close with an assistant turn: a history ending on tool results would look like
  // an unfinished tool loop to the next request
  out.push({ role: 'assistant', content: trace.finalText || '…' });
  return out;
}

/**
 * A reply that failed after some tools ran still has to keep those calls in the history:
 * the trace rides on the thrown error.
 */
export function withToolTrace(error: unknown, trace: ToolTrace | undefined): unknown {
  if (!trace || !error || typeof error !== 'object') return error;
  (error as { toolTrace?: ToolTrace }).toolTrace = trace;
  return error;
}

export function toolTraceOf(error: unknown): ToolTrace | undefined {
  return error && typeof error === 'object' ? (error as { toolTrace?: ToolTrace }).toolTrace : undefined;
}

/** Shown for a reply whose request failed */
export const REPLY_FAILED_TEXT = '抱歉，我现在无法回复。请稍后重试。';

/**
 * What a reply leaves in the chat history; null = no message. A reply stopped before any
 * word leaves nothing, unless tools already ran: then "…" carries the calls.
 */
export function replyContentToSave(args: { text: string; aborted: boolean; hasTrace: boolean }): string | null {
  if (args.text.trim()) return args.text;
  if (args.hasTrace) return '…';
  return args.aborted ? null : args.text;
}

/** The same for a reply whose request failed: the error line, or "…" for calls of a stopped reply */
export function failedReplyContent(args: { aborted: boolean; hasTrace: boolean }): string | null {
  if (!args.aborted) return REPLY_FAILED_TEXT;
  return args.hasTrace ? '…' : null;
}
