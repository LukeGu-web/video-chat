import { buildToolTrace, expandAssistantMessage, type ToolTrace } from './toolHistory';
import type { ToolCall, ToolRunResult } from './types';

const call = (id: string, name: string, input: Record<string, unknown> = {}): ToolCall => ({ id, name, input });
const okResult = (work?: ToolRunResult['work']): ToolRunResult => ({
  content: [{ type: 'text', text: '{"secret":"full result"}' }],
  ...(work ? { work } : {}),
});

describe('buildToolTrace', () => {
  test('pairs each executed round with the text spoken before it; the rest is the final text', () => {
    const trace = buildToolTrace(
      ['我看看~', '查到了,', '删好啦~'],
      [
        {
          calls: [call('t1', 'calendar_search', { start: 'a', end: 'b' })],
          results: [okResult({ line: '查了 12/16 的日程(1 个)', privateLine: '查了日程(1 个)' })],
        },
        {
          calls: [call('t2', 'calendar_delete', { event_id: 'E1' })],
          results: [okResult({ line: '删了日程 E1「和若男吃午饭」', privateLine: '删了 1 个日程 E1' })],
        },
      ]
    );
    expect(trace).toEqual<ToolTrace>({
      rounds: [
        {
          text: '我看看~',
          calls: [{ id: 't1', name: 'calendar_search', input: { start: 'a', end: 'b' }, result: '成功:查了日程(1 个)' }],
        },
        {
          text: '查到了,',
          calls: [{ id: 't2', name: 'calendar_delete', input: { event_id: 'E1' }, result: '成功:删了 1 个日程 E1' }],
        },
      ],
      finalText: '删好啦~',
    });
  });

  test('no executed rounds: no trace', () => {
    expect(buildToolTrace(['好的~'], [])).toBeUndefined();
  });

  test('errors keep a short message; results without a work line say done; long inputs are cut', () => {
    const long = 'x'.repeat(500);
    const trace = buildToolTrace(
      ['', ''],
      [
        {
          calls: [call('t1', 'email_read', { message_id: 'm1' }), call('t2', 'email_draft_new', { body: long })],
          results: [okResult(), { isError: true, content: [{ type: 'text', text: '工具出错了:网络不通' }] }],
        },
      ]
    )!;
    expect(trace.rounds[0].calls[0].result).toBe('成功');
    expect(trace.rounds[0].calls[1]).toMatchObject({ result: '工具出错了:网络不通', isError: true });
    expect((trace.rounds[0].calls[1].input.body as string).length).toBeLessThanOrEqual(201);
    // The full tool result never goes into the trace
    expect(JSON.stringify(trace)).not.toContain('full result');
  });
});

describe('expandAssistantMessage', () => {
  const trace: ToolTrace = {
    rounds: [
      { text: '我看看~', calls: [{ id: 't1', name: 'calendar_delete', input: { event_id: 'E1' }, result: '成功:删了 1 个日程 E1' }] },
    ],
    finalText: '删好啦~',
  };

  test('rebuilds tool_use and tool_result around the spoken text', () => {
    expect(expandAssistantMessage('(刚才) ', '我看看~删好啦~', trace)).toEqual([
      {
        role: 'assistant',
        content: [
          { type: 'text', text: '(刚才) 我看看~' },
          { type: 'tool_use', id: 't1', name: 'calendar_delete', input: { event_id: 'E1' } },
        ],
      },
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: '成功:删了 1 个日程 E1' }] },
      { role: 'assistant', content: '删好啦~' },
    ]);
  });

  test('silent tool round still gets the time prefix; empty final text still closes with an assistant turn', () => {
    const silent: ToolTrace = {
      rounds: [{ text: '', calls: [{ id: 't1', name: 'x', input: {}, result: '出错', isError: true }] }],
      finalText: '',
    };
    const out = expandAssistantMessage('(1分钟前) ', '', silent);
    expect(out).toHaveLength(3);
    expect(out[2]).toEqual({ role: 'assistant', content: '…' });
    expect((out[0].content as { text: string }[])[0].text).toBe('(1分钟前) ');
    expect(out[1].content).toEqual([{ type: 'tool_result', tool_use_id: 't1', content: '出错', is_error: true }]);
  });

  test('without a trace it is the plain message', () => {
    expect(expandAssistantMessage('(刚才) ', '你好呀', undefined)).toEqual([{ role: 'assistant', content: '(刚才) 你好呀' }]);
  });
});
