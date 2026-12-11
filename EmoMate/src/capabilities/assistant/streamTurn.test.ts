import { parseToolTurn } from './streamTurn';

const sse = (events: object[]) =>
  events.map((e) => `event: x\ndata: ${JSON.stringify(e)}\n\n`).join('');

describe('parseToolTurn', () => {
  test('rebuilds text and a tool_use with streamed JSON input', () => {
    const t = parseToolTurn(sse([
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: '我查一下' } },
      { type: 'content_block_stop', index: 0 },
      { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'tu1', name: 'calendar_search', input: {} } },
      { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '{"start":"2026-' } },
      { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '12-16T00:00:00+08:00"}' } },
      { type: 'content_block_stop', index: 1 },
      { type: 'message_delta', delta: { stop_reason: 'tool_use' } },
    ]));
    expect(t.stopReason).toBe('tool_use');
    expect(t.content).toEqual([
      { type: 'text', text: '我查一下' },
      { type: 'tool_use', id: 'tu1', name: 'calendar_search', input: { start: '2026-12-16T00:00:00+08:00' } },
    ]);
    expect(t.toolCalls).toEqual([
      { id: 'tu1', name: 'calendar_search', input: { start: '2026-12-16T00:00:00+08:00' } },
    ]);
  });

  test('keeps thinking with its signature', () => {
    const t = parseToolTurn(sse([
      { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: '想一想' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: '再想' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'sig-abc' } },
      { type: 'content_block_stop', index: 0 },
      { type: 'message_delta', delta: { stop_reason: 'end_turn' } },
    ]));
    expect(t.content).toEqual([{ type: 'thinking', thinking: '想一想再想', signature: 'sig-abc' }]);
    expect(t.toolCalls).toEqual([]);
    expect(t.stopReason).toBe('end_turn');
  });

  test('two tool calls in one turn, empty input "" becomes {}', () => {
    const t = parseToolTurn(sse([
      { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'a', name: 'reminders_list', input: {} } },
      { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: '' } },
      { type: 'content_block_stop', index: 0 },
      { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'b', name: 'calendar_search', input: {} } },
      { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '{"q":1}' } },
      { type: 'content_block_stop', index: 1 },
    ]));
    expect(t.toolCalls).toEqual([
      { id: 'a', name: 'reminders_list', input: {} },
      { id: 'b', name: 'calendar_search', input: { q: 1 } },
    ]);
    expect(t.stopReason).toBeNull();
  });

  test('drops empty text blocks', () => {
    const t = parseToolTurn(sse([
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      { type: 'content_block_stop', index: 0 },
      { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: '好' } },
      { type: 'content_block_stop', index: 1 },
    ]));
    expect(t.content).toEqual([{ type: 'text', text: '好' }]);
  });

  test('a tool_use whose JSON does not parse gets input {} and is still returned', () => {
    const t = parseToolTurn(sse([
      { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'x', name: 't', input: {} } },
      { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: '{"a":' } },
      { type: 'content_block_stop', index: 0 },
    ]));
    expect(t.toolCalls).toEqual([{ id: 'x', name: 't', input: {} }]);
  });

  test('keeps redacted_thinking and orders by index; ignores garbage lines', () => {
    const t = parseToolTurn(
      'data: not json\n' +
        sse([
          { type: 'content_block_start', index: 1, content_block: { type: 'text', text: 'b' } },
          { type: 'content_block_start', index: 0, content_block: { type: 'redacted_thinking', data: 'zzz' } },
        ]),
    );
    expect(t.content).toEqual([
      { type: 'redacted_thinking', data: 'zzz' },
      { type: 'text', text: 'b' },
    ]);
  });

  test('drops whitespace-only text blocks (the API rejects them when sent back)', () => {
    const t = parseToolTurn(sse([
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: '\n\n ' } },
      { type: 'content_block_stop', index: 0 },
      { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'tu1', name: 'calendar_search', input: {} } },
      { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '{}' } },
      { type: 'content_block_stop', index: 1 },
      { type: 'message_delta', delta: { stop_reason: 'tool_use' } },
    ]));
    expect(t.content).toEqual([{ type: 'tool_use', id: 'tu1', name: 'calendar_search', input: {} }]);
  });
});
