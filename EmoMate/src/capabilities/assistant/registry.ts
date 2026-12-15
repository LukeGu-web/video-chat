import { debugLog } from '../../utils/debug';
import { useWorkStore } from './workStore';
import { LOOK_ASSISTANT_TOOL } from './lookAssistantTool';
import { CALENDAR_TOOLS } from './calendar/calendarTools';
import { REMINDER_TOOLS } from './calendar/reminderTools';
import { EMAIL_TOOLS } from './gmail/emailTools';
import { gmailEnabled } from './gmail/gmailConfig';
import type { AssistantTool, ToolCall, ToolContext, ToolDefinition, ToolRunResult } from './types';

/** Fixed order: every user turn sends all definitions in this order (stable cache prefix) */
export const ASSISTANT_TOOLS: AssistantTool[] = [
  LOOK_ASSISTANT_TOOL,
  ...CALENDAR_TOOLS,
  ...REMINDER_TOOLS,
  ...(gmailEnabled() ? EMAIL_TOOLS : []),
];

export function toolDefinitions(): ToolDefinition[] {
  return ASSISTANT_TOOLS.map((t) => t.definition);
}

/** Whether a tool handles private data; an unknown name counts as private */
export function isPrivateTool(name: string): boolean {
  return ASSISTANT_TOOLS.find((t) => t.definition.name === name)?.private ?? true;
}

/** Debug-only trace: input keys (never values), error flag, short error text */
function logToolCall(call: ToolCall, isError: boolean, result: ToolRunResult): void {
  const first = result.content[0];
  const errorText = isError && first && first.type === 'text' ? first.text.slice(0, 60) : undefined;
  const input = call.input && typeof call.input === 'object' ? Object.keys(call.input as object) : [];
  debugLog('Assistant', `tool ${call.name}`, { inputKeys: input, isError, ...(errorText ? { errorText } : {}) });
}

export async function runToolCall(call: ToolCall, ctx: ToolContext): Promise<ToolRunResult> {
  const tool = ASSISTANT_TOOLS.find((t) => t.definition.name === call.name);
  if (!tool) {
    return { isError: true, content: [{ type: 'text', text: `工具出错了:没有这个工具 ${call.name}` }] };
  }
  try {
    const result = await tool.run(call.input, ctx);
    logToolCall(call, result.isError === true, result);
    if (result.work && !result.isError) {
      useWorkStore.getState().add({ at: Date.now(), ...result.work });
    }
    return result;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    debugLog('Assistant', `tool ${call.name} threw`, { error: msg.slice(0, 60) });
    return { isError: true, content: [{ type: 'text', text: `工具出错了:${msg}` }] };
  }
}
