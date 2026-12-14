import { buildToolResultMessage, MAX_TOOL_ROUNDS, runToolLoop } from './toolLoop';
import type { ApiMessage, ParsedTurn, ToolRunResult } from './types';

const text = (t: string): ToolRunResult => ({ content: [{ type: 'text', text: t }] });
const toolTurn = (...ids: string[]): ParsedTurn => {
  const toolCalls = ids.map((id) => ({ id, name: `n_${id}`, input: {} }));
  return {
    stopReason: 'tool_use',
    content: toolCalls.map((c) => ({ type: 'tool_use' as const, ...c })),
    toolCalls,
  };
};
const endTurn: ParsedTurn = { stopReason: 'end_turn', content: [{ type: 'text', text: 'hi' }], toolCalls: [] };
const start: ApiMessage[] = [{ role: 'user', content: 'q' }];

test('no tool call: one request', async () => {
  const request = jest.fn().mockResolvedValue(endTurn);
  const r = await runToolLoop({ messages: start, request, execute: jest.fn(), spokeInRound: () => false });
  expect(r.rounds).toBe(0);
  expect(request).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledWith(start, false);
});

test('one tool round: assistant content and tool results appended in order', async () => {
  const t1 = toolTurn('tu1');
  const request = jest.fn().mockResolvedValueOnce(t1).mockResolvedValueOnce(endTurn);
  const r = await runToolLoop({
    messages: start,
    request,
    execute: async () => text('ok'),
    spokeInRound: () => false,
  });
  expect(r.rounds).toBe(1);
  expect(request.mock.calls[1][0]).toEqual([
    ...start,
    { role: 'assistant', content: t1.content },
    { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tu1', content: text('ok').content }] },
  ]);
});

test('runs the calls of one round in parallel and returns results in call order', async () => {
  const request = jest.fn().mockResolvedValueOnce(toolTurn('a', 'b')).mockResolvedValueOnce(endTurn);
  const resolvers: Record<string, () => void> = {};
  const started: string[] = [];
  const execute = (c: { id: string }) =>
    new Promise<ToolRunResult>((res) => {
      started.push(c.id);
      resolvers[c.id] = () => res(text(c.id));
    });
  const p = runToolLoop({ messages: start, request, execute, spokeInRound: () => false });
  await new Promise((r) => setImmediate(r));
  expect(started).toEqual(['a', 'b']);
  resolvers.b();
  resolvers.a();
  await p;
  const msg = request.mock.calls[1][0][2].content;
  expect(msg.map((m: { tool_use_id: string }) => m.tool_use_id)).toEqual(['a', 'b']);
  expect(msg[0].content[0].text).toBe('a');
});

test('forces the last round without tools', async () => {
  const request = jest.fn().mockImplementation(async () => toolTurn('t'));
  const r = await runToolLoop({
    messages: start,
    request,
    execute: async () => text('ok'),
    spokeInRound: () => false,
  });
  expect(request).toHaveBeenCalledTimes(MAX_TOOL_ROUNDS + 1);
  expect(request.mock.calls[MAX_TOOL_ROUNDS][1]).toBe(true);
  expect(request.mock.calls[MAX_TOOL_ROUNDS - 1][1]).toBe(false);
  expect(r.rounds).toBe(5);
});

test('onToolsStart gets the names and hadSpoken', async () => {
  const request = jest.fn().mockResolvedValueOnce(toolTurn('a', 'b')).mockResolvedValueOnce(endTurn);
  const onToolsStart = jest.fn();
  await runToolLoop({
    messages: start,
    request,
    execute: async () => text('ok'),
    onToolsStart,
    spokeInRound: () => true,
  });
  expect(onToolsStart).toHaveBeenCalledWith(['n_a', 'n_b'], true);
});

test('hadSpoken stays true after a round that spoke: no filler cuts into her speech', async () => {
  const request = jest
    .fn()
    .mockResolvedValueOnce(toolTurn('a'))
    .mockResolvedValueOnce(toolTurn('b'))
    .mockResolvedValueOnce(endTurn);
  const onToolsStart = jest.fn();
  const spoke = [true, false];
  await runToolLoop({
    messages: start,
    request,
    execute: async () => text('ok'),
    onToolsStart,
    spokeInRound: () => spoke.shift() ?? false,
  });
  expect(onToolsStart.mock.calls).toEqual([
    [['n_a'], true],
    [['n_b'], true],
  ]);
});

test('buildToolResultMessage marks errors', () => {
  const m = buildToolResultMessage(
    [{ id: 'x', name: 'n', input: {} }],
    [{ isError: true, content: [{ type: 'text', text: 'bad' }] }]
  );
  expect((m.content as object[])[0]).toMatchObject({ is_error: true });
});

describe('aborted', () => {
  test('stopped while the first request streams: no tools run, no further request', async () => {
    let stopped = false;
    const request = jest.fn().mockImplementation(async () => {
      stopped = true;
      return toolTurn('a');
    });
    const execute = jest.fn();
    const onToolsStart = jest.fn();
    const r = await runToolLoop({
      messages: start,
      request,
      execute,
      onToolsStart,
      spokeInRound: () => false,
      aborted: () => stopped,
    });
    expect(r.rounds).toBe(0);
    expect(execute).not.toHaveBeenCalled();
    expect(onToolsStart).not.toHaveBeenCalled();
    expect(request).toHaveBeenCalledTimes(1);
  });

  test('stopped while tools run: the next request is never sent', async () => {
    let stopped = false;
    const request = jest.fn().mockResolvedValueOnce(toolTurn('a')).mockResolvedValueOnce(toolTurn('b'));
    const execute = jest.fn().mockImplementation(async () => {
      stopped = true;
      return text('ok');
    });
    const r = await runToolLoop({ messages: start, request, execute, spokeInRound: () => false, aborted: () => stopped });
    expect(r.rounds).toBe(1);
    expect(request).toHaveBeenCalledTimes(1);
    expect(execute).toHaveBeenCalledTimes(1);
  });

  test('stopped before the loop starts: no request at all', async () => {
    const request = jest.fn();
    const r = await runToolLoop({ messages: start, request, execute: jest.fn(), spokeInRound: () => false, aborted: () => true });
    expect(r.rounds).toBe(0);
    expect(request).not.toHaveBeenCalled();
  });
});

test('onToolsDone gets each round that ran, with its results', async () => {
  const request = jest.fn().mockResolvedValueOnce(toolTurn('a', 'b')).mockResolvedValueOnce(toolTurn('c')).mockResolvedValueOnce(endTurn);
  const done = jest.fn();
  await runToolLoop({ messages: start, request, execute: async (c) => text(c.id), onToolsDone: done, spokeInRound: () => false });
  expect(done).toHaveBeenCalledTimes(2);
  expect(done.mock.calls[0][0].map((c: { id: string }) => c.id)).toEqual(['a', 'b']);
  expect(done.mock.calls[0][1]).toEqual([text('a'), text('b')]);
  expect(done.mock.calls[1][0][0].id).toBe('c');
});
