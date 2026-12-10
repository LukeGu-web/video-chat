import { ASSISTANT_TOOLS, runToolCall, toolDefinitions } from './registry';
import type { ToolContext } from './types';

const ctx = {} as ToolContext;

test('definitions keep the fixed order and are strict', () => {
  expect(toolDefinitions().map((d) => d.name)[0]).toBe('look_at_camera');
  for (const d of toolDefinitions()) expect(d.strict).toBe(true);
});

test('unknown tool name returns an error result', async () => {
  const r = await runToolCall({ id: 'x', name: 'nope', input: {} }, ctx);
  expect(r.isError).toBe(true);
  expect((r.content[0] as { text: string }).text).toContain('工具出错了');
});

test('a throwing run becomes an error result', async () => {
  const spy = jest.spyOn(ASSISTANT_TOOLS[0], 'run').mockRejectedValue(new Error('boom'));
  const r = await runToolCall({ id: 'x', name: 'look_at_camera', input: {} }, ctx);
  expect(r).toEqual({ isError: true, content: [{ type: 'text', text: '工具出错了:boom' }] });
  spy.mockRestore();
});
