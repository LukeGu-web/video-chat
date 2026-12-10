export type ContentBlock =
  | { type: 'text'; text: string }
  | { type: 'thinking'; thinking: string; signature: string }
  | { type: 'redacted_thinking'; data: string }
  | { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> };

export interface ToolCall {
  id: string;
  name: string;
  input: Record<string, unknown>;
}

export interface ParsedTurn {
  stopReason: string | null;
  content: ContentBlock[];
  toolCalls: ToolCall[];
}
