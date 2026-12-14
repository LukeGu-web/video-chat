import type { ApiMessage, ParsedTurn, ToolCall, ToolRunResult } from './types';

export const MAX_TOOL_ROUNDS = 5;

export function buildToolResultMessage(calls: ToolCall[], results: ToolRunResult[]): ApiMessage {
  return {
    role: 'user',
    content: calls.map((call, i) => ({
      type: 'tool_result',
      tool_use_id: call.id,
      content: results[i].content,
      ...(results[i].isError ? { is_error: true } : {}),
    })),
  };
}

export async function runToolLoop(args: {
  messages: ApiMessage[];
  /** Streams one request; lastRound = send tool_choice none */
  request: (messages: ApiMessage[], lastRound: boolean) => Promise<ParsedTurn>;
  execute: (call: ToolCall) => Promise<ToolRunResult>;
  /** Before a round's tools run; hadSpoken = she said something in this reply so far (this or an earlier round) */
  onToolsStart?: (names: string[], hadSpoken: boolean) => void;
  /** After a round's tools ran (the reply keeps them in the chat history) */
  onToolsDone?: (calls: ToolCall[], results: ToolRunResult[]) => void;
  /** Whether the request that just ended spoke a sentence */
  spokeInRound: () => boolean;
  /** The user stopped the reply: no more tools and no more requests */
  aborted?: () => boolean;
}): Promise<{ rounds: number }> {
  const aborted = () => args.aborted?.() ?? false;
  let messages = args.messages;
  let hadSpoken = false;
  for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
    if (aborted()) return { rounds: round };
    const lastRound = round === MAX_TOOL_ROUNDS;
    const turn = await args.request(messages, lastRound);
    if (turn.stopReason !== 'tool_use' || turn.toolCalls.length === 0 || lastRound || aborted()) {
      return { rounds: round };
    }
    // Earlier speech may still be playing: a filler now would cut into it
    hadSpoken = args.spokeInRound() || hadSpoken;
    args.onToolsStart?.(
      turn.toolCalls.map((c) => c.name),
      hadSpoken
    );
    const results = await Promise.all(turn.toolCalls.map((c) => args.execute(c)));
    args.onToolsDone?.(turn.toolCalls, results);
    messages = [
      ...messages,
      { role: 'assistant', content: turn.content },
      buildToolResultMessage(turn.toolCalls, results),
    ];
  }
  return { rounds: MAX_TOOL_ROUNDS };
}
