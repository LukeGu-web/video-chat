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

describe('working memory', () => {
  const { useWorkStore } = require('./workStore');
  beforeEach(() => useWorkStore.getState().reset());

  test('a result with a work line is recorded', async () => {
    const spy = jest.spyOn(ASSISTANT_TOOLS[0], 'run').mockResolvedValue({
      content: [{ type: 'text', text: 'ok' }],
      work: { line: '建了日程 E1', privateLine: '建了 1 个日程' },
    });
    await runToolCall({ id: 'x', name: 'look_at_camera', input: {} }, ctx);
    spy.mockRestore();
    expect(useWorkStore.getState().entries).toHaveLength(1);
    expect(useWorkStore.getState().entries[0].line).toBe('建了日程 E1');
  });

  test('an error result records nothing', async () => {
    const spy = jest.spyOn(ASSISTANT_TOOLS[0], 'run').mockResolvedValue({
      isError: true,
      content: [{ type: 'text', text: 'no' }],
      work: { line: 'x', privateLine: 'y' },
    });
    await runToolCall({ id: 'x', name: 'look_at_camera', input: {} }, ctx);
    spy.mockRestore();
    expect(useWorkStore.getState().entries).toHaveLength(0);
  });
});
