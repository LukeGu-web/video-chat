/** Block 2 of the system prompt: long-term memory (cached) and the RAG section (not cached). */

export function buildLongTermBlock(memory: string): string | undefined {
  if (!memory) return undefined;
  return `# 长期记忆\n这是以前的事;和当前画面不一致时,以当前画面为准。\n${memory}`;
}

const RAG_HEADING = '## 以前聊过的相关内容';

/**
 * Section for the RAG output; adds the heading unless buildRetrievalContext already wrote it
 * (also when a conversation summary precedes the retrieval section)
 */
export function formatRagSection(rag: string): string | undefined {
  if (!rag) return undefined;
  return rag.includes(RAG_HEADING) ? rag : `${RAG_HEADING}\n${rag}`;
}
