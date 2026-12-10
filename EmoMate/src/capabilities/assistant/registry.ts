import { LOOK_ASSISTANT_TOOL } from './lookAssistantTool';
import type { AssistantTool, ToolCall, ToolContext, ToolDefinition, ToolRunResult } from './types';

/** Fixed order: every user turn sends all definitions in this order (stable cache prefix) */
export const ASSISTANT_TOOLS: AssistantTool[] = [LOOK_ASSISTANT_TOOL];

export function toolDefinitions(): ToolDefinition[] {
  return ASSISTANT_TOOLS.map((t) => t.definition);
}

export async function runToolCall(call: ToolCall, ctx: ToolContext): Promise<ToolRunResult> {
  const tool = ASSISTANT_TOOLS.find((t) => t.definition.name === call.name);
  if (!tool) {
    return { isError: true, content: [{ type: 'text', text: `工具出错了:没有这个工具 ${call.name}` }] };
  }
  try {
    return await tool.run(call.input, ctx);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { isError: true, content: [{ type: 'text', text: `工具出错了:${msg}` }] };
  }
}
