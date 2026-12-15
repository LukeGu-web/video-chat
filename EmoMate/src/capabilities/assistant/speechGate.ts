/**
 * Text written before a tool call is the model's plan ("Let me update the event…",
 * "先查一下明天的日程,再帮你改。"), in any language: it is not spoken. While a request may
 * end in a tool call, its sentences are held; a tool call drops them (the filler line
 * covers the wait), a plain end releases them in order. Plain chat is not held, so its
 * first sentence is not delayed.
 */

import { SHORT_TERM_MS } from '../prompt/promptConfig';

export function shouldHoldSpeech(args: {
  /** 0 for the first request of the reply */
  round: number;
  /** The utterance looks like a calendar / reminder / email request */
  assistantUtterance: boolean;
  /** One of her last replies used tools (follow-ups such as "确定", "是的" or "11:00") */
  recentRepliesUsedTools: boolean;
}): boolean {
  return args.round > 0 || args.assistantUtterance || args.recentRepliesUsedTools;
}

/** Her replies checked for follow-ups: a tool reply, then her question, then the user's "是的" */
const RECENT_REPLIES = 2;

// Only replies inside the chat window count: a tool reply from yesterday says nothing about today

/** Whether one of her last two replies in the last 30 minutes used tools */
export function recentRepliesUsedTools(
  messages: ReadonlyArray<{ role: string; timestamp?: number; toolTrace?: unknown }>,
  now: number = Date.now()
): boolean {
  return messages
    .filter((m) => m.role === 'assistant')
    .slice(-RECENT_REPLIES)
    .some((m) => !!m.toolTrace && (m.timestamp === undefined || now - m.timestamp <= SHORT_TERM_MS));
}

export function createSpeechGate<T>(emit: (item: T) => void) {
  let holding = false;
  let held: T[] = [];
  return {
    /** Start of a request */
    begin(hold: boolean) {
      holding = hold;
      held = [];
    },
    push(item: T) {
      if (holding) held.push(item);
      else emit(item);
    },
    /** End of a request; returns how many held sentences were dropped */
    end(calledTools: boolean): number {
      const items = held;
      held = [];
      holding = false;
      if (calledTools) return items.length;
      items.forEach(emit);
      return 0;
    },
  };
}
