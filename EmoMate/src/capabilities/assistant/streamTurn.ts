/**
 * Rebuilds a whole assistant turn (text, thinking with signatures, tool_use
 * with parsed input) from a complete SSE responseText. Works on the whole
 * text so it does not depend on chunk boundaries.
 */
import type { ContentBlock, ParsedTurn, ToolCall } from './types';

interface Acc {
  type: string;
  text: string;
  thinking: string;
  signature: string;
  data: string;
  id: string;
  name: string;
  json: string;
}

function finalize(a: Acc): ContentBlock | null {
  switch (a.type) {
    case 'text':
      // The API rejects whitespace-only text blocks when they are sent back
      return a.text.trim() ? { type: 'text', text: a.text } : null;
    case 'thinking':
      return { type: 'thinking', thinking: a.thinking, signature: a.signature };
    case 'redacted_thinking':
      return { type: 'redacted_thinking', data: a.data };
    case 'tool_use': {
      let input: Record<string, unknown> = {};
      if (a.json.trim()) {
        try {
          const parsed = JSON.parse(a.json);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) input = parsed;
        } catch {
          // Bad JSON: keep {} so the executor can report the invalid input
        }
      }
      return { type: 'tool_use', id: a.id, name: a.name, input };
    }
    default:
      return null;
  }
}

export function parseToolTurn(responseText: string): ParsedTurn {
  let stopReason: string | null = null;
  const blocks = new Map<number, Acc>();

  for (const line of responseText.split('\n')) {
    if (!line.startsWith('data: ')) continue;
    let event: any;
    try {
      event = JSON.parse(line.slice(6));
    } catch {
      continue;
    }
    if (!event || typeof event !== 'object') continue;

    const index: number = event.index;
    if (event.type === 'content_block_start' && event.content_block) {
      const b = event.content_block;
      blocks.set(index, {
        type: b.type,
        text: typeof b.text === 'string' ? b.text : '',
        thinking: typeof b.thinking === 'string' ? b.thinking : '',
        signature: typeof b.signature === 'string' ? b.signature : '',
        data: typeof b.data === 'string' ? b.data : '',
        id: b.id ?? '',
        name: b.name ?? '',
        json: '',
      });
    } else if (event.type === 'content_block_delta') {
      const a = blocks.get(index);
      const d = event.delta;
      if (!a || !d) continue;
      if (d.type === 'text_delta') a.text += d.text ?? '';
      else if (d.type === 'thinking_delta') a.thinking += d.thinking ?? '';
      else if (d.type === 'signature_delta') a.signature += d.signature ?? '';
      else if (d.type === 'input_json_delta') a.json += d.partial_json ?? '';
    } else if (event.type === 'message_delta' && event.delta?.stop_reason) {
      stopReason = event.delta.stop_reason;
    }
  }

  const content: ContentBlock[] = [];
  const toolCalls: ToolCall[] = [];
  for (const index of [...blocks.keys()].sort((x, y) => x - y)) {
    const block = finalize(blocks.get(index)!);
    if (!block) continue;
    content.push(block);
    if (block.type === 'tool_use') {
      toolCalls.push({ id: block.id, name: block.name, input: block.input });
    }
  }
  return { stopReason, content, toolCalls };
}
