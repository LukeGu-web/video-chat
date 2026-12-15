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

describe('email tools in the registry', () => {
  const load = (enabled: boolean) => {
    let mod!: typeof import('./registry');
    jest.isolateModules(() => {
      jest.doMock('./gmail/gmailConfig', () => ({ gmailEnabled: () => enabled }));
      mod = require('./registry');
    });
    jest.dontMock('./gmail/gmailConfig');
    return mod;
  };
  const names = (m: typeof import('./registry')) => m.toolDefinitions().map((d) => d.name);

  test('disabled: only task one tools; enabled: email tools follow the reminder tools in order', () => {
    const off = names(load(false));
    const on = names(load(true));
    expect(off.some((n) => n.startsWith('email_'))).toBe(false);
    expect(on.slice(0, off.length)).toEqual(off);
    expect(on.slice(off.length)).toEqual(['email_search', 'email_read', 'email_draft_reply', 'email_draft_new']);
  });

  test('no email tool schema has a null type', () => {
    for (const d of load(true).toolDefinitions().filter((x) => x.name.startsWith('email_'))) {
      expect(JSON.stringify(d.input_schema)).not.toContain('"null"');
    }
  });
});
