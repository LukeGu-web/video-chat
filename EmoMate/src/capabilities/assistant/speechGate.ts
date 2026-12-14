/**
 * Text written before a tool call is the model's plan ("Let me update the event…",
 * "先查一下明天的日程,再帮你改。"), in any language: it is not spoken. While a request may
 * end in a tool call, its sentences are held; a tool call drops them (the filler line
 * covers the wait), a plain end releases them in order. Plain chat is not held, so its
 * first sentence is not delayed.
 */

export function shouldHoldSpeech(args: {
  /** 0 for the first request of the reply */
  round: number;
  /** The utterance looks like a calendar / reminder / email request */
  assistantUtterance: boolean;
  /** Her previous reply used tools (follow-ups such as "确定" or "11:00") */
  lastReplyUsedTools: boolean;
}): boolean {
  return args.round > 0 || args.assistantUtterance || args.lastReplyUsedTools;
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
