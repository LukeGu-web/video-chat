/**
 * Reads the stop reason and the first tool call out of a complete SSE response.
 * Works on the whole responseText so it does not depend on chunk boundaries.
 */

export interface StreamOutcome {
  stopReason: string | null;
  toolUse: { id: string; name: string } | null;
}

export function parseStreamOutcome(responseText: string): StreamOutcome {
  let stopReason: string | null = null;
  let toolUse: StreamOutcome['toolUse'] = null;

  for (const line of responseText.split('\n')) {
    if (!line.startsWith('data: ')) continue;
    let event: any;
    try {
      event = JSON.parse(line.slice(6));
    } catch {
      continue;
    }
    if (!event || typeof event !== 'object') continue;

    if (
      event.type === 'content_block_start' &&
      event.content_block?.type === 'tool_use' &&
      !toolUse
    ) {
      toolUse = { id: event.content_block.id, name: event.content_block.name };
    } else if (event.type === 'message_delta' && event.delta?.stop_reason) {
      stopReason = event.delta.stop_reason;
    }
  }

  return { stopReason, toolUse };
}
