/**
 * Assembles the per-turn system prompt from its four blocks:
 * fixed (cached), long-term (cached) + RAG, short-term, current frame.
 */

export interface CacheableSystemBlock {
  type: 'text';
  text: string;
  cache_control?: { type: 'ephemeral' };
}

export function buildSystemBlocks(args: {
  fixed: string;
  longTerm?: string;
  rag?: string;
  shortTerm?: string;
  frame: string;
}): CacheableSystemBlock[] {
  const parts: { text?: string; cache: boolean }[] = [
    { text: args.fixed, cache: true },
    { text: args.longTerm, cache: true },
    { text: args.rag, cache: false },
    { text: args.shortTerm, cache: false },
    { text: args.frame, cache: false },
  ];
  // Cache points are set regardless of size: the API skips caching blocks that are too short
  return parts
    .filter((p): p is { text: string; cache: boolean } => !!p.text)
    .map((p) =>
      p.cache
        ? { type: 'text' as const, text: p.text, cache_control: { type: 'ephemeral' as const } }
        : { type: 'text' as const, text: p.text }
    );
}
