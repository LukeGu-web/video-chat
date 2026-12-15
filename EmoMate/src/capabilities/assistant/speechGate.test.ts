import { createSpeechGate, recentRepliesUsedTools, shouldHoldSpeech } from './speechGate';

describe('createSpeechGate', () => {
  test('open gate passes sentences straight through', () => {
    const out: string[] = [];
    const gate = createSpeechGate<string>((s) => out.push(s));
    gate.begin(false);
    gate.push('你好呀');
    expect(out).toEqual(['你好呀']);
    expect(gate.end(true)).toBe(0);
  });

  test('held text is dropped when the request ends in a tool call', () => {
    const out: string[] = [];
    const gate = createSpeechGate<string>((s) => out.push(s));
    gate.begin(true);
    gate.push('Let me update the event to 12:30.');
    gate.push('先查一下明天的日程。');
    expect(out).toEqual([]);
    expect(gate.end(true)).toBe(2);
    expect(out).toEqual([]);
  });

  test('held text is released in order when the request ends without tools', () => {
    const out: string[] = [];
    const gate = createSpeechGate<string>((s) => out.push(s));
    gate.begin(true);
    gate.push('改好啦~');
    gate.push('明天12点半。');
    expect(gate.end(false)).toBe(0);
    expect(out).toEqual(['改好啦~', '明天12点半。']);
  });

  test('a stopped request drops its held text like a tool call (useChatAI passes aborted to end)', () => {
    const out: string[] = [];
    const gate = createSpeechGate<string>((s) => out.push(s));
    gate.begin(true);
    gate.push('我先查一下明天的日程,再帮你删。');
    const aborted = true;
    expect(gate.end(aborted || false)).toBe(1);
    expect(out).toEqual([]);
  });

  test('each request starts empty', () => {
    const out: string[] = [];
    const gate = createSpeechGate<string>((s) => out.push(s));
    gate.begin(true);
    gate.push('plan');
    gate.end(true);
    gate.begin(true);
    gate.push('答案');
    gate.end(false);
    expect(out).toEqual(['答案']);
  });
});

describe('shouldHoldSpeech', () => {
  test('holds after a tool round, for assistant requests, and right after a reply that used tools', () => {
    expect(shouldHoldSpeech({ round: 1, assistantUtterance: false, recentRepliesUsedTools: false })).toBe(true);
    expect(shouldHoldSpeech({ round: 0, assistantUtterance: true, recentRepliesUsedTools: false })).toBe(true);
    expect(shouldHoldSpeech({ round: 0, assistantUtterance: false, recentRepliesUsedTools: true })).toBe(true);
  });

  test('plain chat streams as before', () => {
    expect(shouldHoldSpeech({ round: 0, assistantUtterance: false, recentRepliesUsedTools: false })).toBe(false);
  });
});

describe('recentRepliesUsedTools', () => {
  const trace = { rounds: [], finalText: '' };
  test('a tool reply followed by her question still counts ("是的" after "改到11:30对吧?")', () => {
    expect(
      recentRepliesUsedTools([
        { role: 'user', toolTrace: undefined },
        { role: 'assistant', toolTrace: trace },
        { role: 'user' },
        { role: 'assistant' },
        { role: 'user' },
      ])
    ).toBe(true);
  });
  test('older tool replies do not count', () => {
    expect(
      recentRepliesUsedTools([
        { role: 'assistant', toolTrace: trace },
        { role: 'user' },
        { role: 'assistant' },
        { role: 'user' },
        { role: 'assistant' },
      ])
    ).toBe(false);
    expect(recentRepliesUsedTools([])).toBe(false);
  });
  test('a tool reply outside the 30-minute chat window does not count', () => {
    const now = 1_000_000_000;
    const msgs = (at: number) => [
      { role: 'assistant', timestamp: at, toolTrace: trace },
      { role: 'user', timestamp: now - 1000 },
    ];
    expect(recentRepliesUsedTools(msgs(now - 29 * 60_000), now)).toBe(true);
    expect(recentRepliesUsedTools(msgs(now - 31 * 60_000), now)).toBe(false);
  });
});
