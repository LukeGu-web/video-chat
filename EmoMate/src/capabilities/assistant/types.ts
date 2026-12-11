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

// Reuse the API message type the chat already uses
export type { ApiMessage } from '../vision/moments/lookTool';

import type { AttachedMoment } from '../vision/moments/useVisualMoments';

export type ToolCategory = 'read' | 'write' | 'draft';

export interface ToolDefinition {
  name: string;
  description: string;
  strict: true;
  input_schema: object;
}

export interface ToolRunResult {
  content: Array<
    | { type: 'text'; text: string }
    | { type: 'image'; source: { type: 'base64'; media_type: 'image/jpeg'; data: string } }
  >;
  isError?: boolean;
  /** One line for working memory, e.g. "建了日程 E123「和老王吃饭」12/16 15:00" */
  work?: { line: string; privateLine: string };
}

export interface ToolContext {
  now: () => Date;
  canSharePrivate: () => boolean;
  /** The user's utterance this reply answers (used to check recipient addresses) */
  userText: string;
  look: { offered: boolean; capture: () => Promise<AttachedMoment | null>; peopleNote?: string };
  /** Set by the look tool when it took a photo */
  onLookedMoment: (momentId: string) => void;
  /** Shows the default calendar / reminder list card; null = the user dismissed it */
  pickCalendar: (entity: 'event' | 'reminder') => Promise<string | null>;
}

export interface AssistantTool {
  definition: ToolDefinition;
  category: ToolCategory;
  private: boolean;
  run: (input: Record<string, unknown>, ctx: ToolContext) => Promise<ToolRunResult>;
}
