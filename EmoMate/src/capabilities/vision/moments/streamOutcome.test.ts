import { parseStreamOutcome } from './streamOutcome';

const sse = (...events: object[]) =>
  events.map((e) => `event: x\ndata: ${JSON.stringify(e)}\n\n`).join('');

describe('parseStreamOutcome', () => {
  it('finds a tool call and the tool_use stop reason', () => {
    const text = sse(
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: '我看看~' } },
      { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'toolu_1', name: 'look_at_camera', input: {} } },
      { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '{}' } },
      { type: 'message_delta', delta: { stop_reason: 'tool_use' } }
    );
    expect(parseStreamOutcome(text)).toEqual({
      stopReason: 'tool_use',
      toolUse: { id: 'toolu_1', name: 'look_at_camera' },
    });
  });

  it('returns no tool call for a plain reply', () => {
    const text = sse(
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: '好呀' } },
      { type: 'message_delta', delta: { stop_reason: 'end_turn' } }
    );
    expect(parseStreamOutcome(text)).toEqual({ stopReason: 'end_turn', toolUse: null });
  });

  it('works on text that arrived in arbitrary chunks once concatenated', () => {
    const full = sse(
      { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'toolu_2', name: 'look_at_camera', input: {} } },
      { type: 'message_delta', delta: { stop_reason: 'tool_use' } }
    );
    const chunks = [full.slice(0, 37), full.slice(37, 90), full.slice(90)];
    expect(parseStreamOutcome(chunks.join('')).toolUse?.id).toBe('toolu_2');
  });

  it('ignores malformed lines', () => {
    expect(parseStreamOutcome('data: {not json\n\n')).toEqual({ stopReason: null, toolUse: null });
  });
});
