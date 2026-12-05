import { buildPeopleExtractionPrompt, nextBatch, pendingObservationLines, parseExtractionResponse, selectUnanalyzed } from './extraction';
import { entry, person } from './testPeople';
import type { ChatMessage } from '../../store/chatStore';
import type { ObservationEntry } from '../vision/moments/observationLog';

const msg = (id: string, timestamp: number, content = 'hi', extra: Partial<ChatMessage> = {}): ChatMessage => ({
  id,
  role: 'user',
  content,
  timestamp,
  ...extra,
});

describe('selectUnanalyzed', () => {
  const messages = [msg('a', 1), msg('b', 2), msg('c', 3)];

  it('returns everything when there is no cursor', () => {
    expect(selectUnanalyzed(messages, null)).toEqual(messages);
  });

  it('returns messages after the cursor id', () => {
    expect(selectUnanalyzed(messages, { messageId: 'b', timestamp: 2 }).map((m) => m.id)).toEqual(['c']);
  });

  it('falls back to the timestamp when the id is gone', () => {
    expect(selectUnanalyzed(messages, { messageId: 'gone', timestamp: 1 }).map((m) => m.id)).toEqual(['b', 'c']);
  });
});

describe('buildPeopleExtractionPrompt', () => {
  it('prompt lists people with ids, field states and photo markers', () => {
    const people = [
      person('me', { occupation: entry('设计师', { source: 'user' }), age: entry(null, { source: 'user', state: 'declined' }) }),
      person('p1', { name: entry('小雨'), relation: entry('妹妹') }, ['我妹']),
    ];
    const prompt = buildPeopleExtractionPrompt(
      [msg('a', 1, '这是我妹妹', { momentId: 'm1' }), msg('b', 2, '你好呀', { role: 'assistant' })],
      people,
      [],
      100
    );
    expect(prompt).toContain('id=me');
    expect(prompt).toContain('小雨');
    expect(prompt).toContain('[不想说]');
    expect(prompt).toContain('[用户已确认]');
    expect(prompt).toContain('这是我妹妹 (这句带了照片 photo=m1)');
    expect(prompt).toContain('没有重要信息就返回空的 ops');
  });
});

describe('parseExtractionResponse', () => {
  const body = {
    ops: [{ op: 'set_field', personId: 'me', field: 'city', value: '悉尼' }],
    episode: { timestamp: 1, summary: '聊了搬家', topics: ['搬家'], userEmotion: 'happy', keyEvents: [], lastWords: '好' },
    facts: [{ category: 'event', content: '下周考试', tags: [], importance: 'normal' }],
    preferences: null,
  };

  it('parseExtractionResponse reads ops, episode and facts', () => {
    const out = parseExtractionResponse(JSON.stringify(body));
    expect(out.ops).toEqual(body.ops);
    expect(out.episode?.summary).toBe('聊了搬家');
    expect(out.facts).toHaveLength(1);
    expect(out.preferences).toBeNull();
  });

  it('parseExtractionResponse strips code fences', () => {
    expect(parseExtractionResponse('```json\n' + JSON.stringify(body) + '\n```').ops).toHaveLength(1);
  });

  it('parseExtractionResponse rejects malformed output', () => {
    expect(() => parseExtractionResponse('not json')).toThrow();
    expect(() => parseExtractionResponse(JSON.stringify({ ...body, ops: 'x' }))).toThrow();
  });

  it('parseExtractionResponse drops ops with unknown op names or fields', () => {
    const out = parseExtractionResponse(
      JSON.stringify({
        ...body,
        ops: [
          { op: 'set_field', personId: 'me', field: 'height', value: '180' },
          { op: 'fly', personId: 'me' },
          { op: 'add_note', personId: 'me', text: '喜欢猫' },
        ],
      })
    );
    expect(out.ops).toEqual([{ op: 'add_note', personId: 'me', text: '喜欢猫' }]);
  });

  it('episode may be null', () => {
    expect(parseExtractionResponse(JSON.stringify({ ...body, episode: null })).episode).toBeNull();
  });

  it('drops person facts', () => {
    const out = parseExtractionResponse(
      JSON.stringify({ ...body, facts: [{ category: 'person', content: '妹妹叫小雨', tags: [], importance: 'high' }] })
    );
    expect(out.facts).toEqual([]);
  });
});

describe('nextBatch', () => {
  const many = Array.from({ length: 100 }, (_, i) => msg(`m${i}`, i));

  it('without a cursor only the most recent messages are analyzed', () => {
    const batch = nextBatch(many, null, 60);
    expect(batch).toHaveLength(60);
    expect(batch[0].id).toBe('m40');
  });

  it('after a cursor the oldest unanalyzed messages come first, capped', () => {
    const batch = nextBatch(many, { messageId: 'm9', timestamp: 9 }, 60);
    expect(batch[0].id).toBe('m10');
    expect(batch).toHaveLength(60);
  });
});

describe('observations in the extraction prompt', () => {
  const build = (obs?: string[]) => buildPeopleExtractionPrompt([msg('a', 1, 'hi')], [], [], 100, obs);

  it('prompt includes observation section when given', () => {
    const prompt = build(['10:05 一只猫进入画面']);
    expect(prompt).toContain('## 这段时间兰兰在镜头里看到的\n10:05 一只猫进入画面\n');
    expect(prompt).toContain('一次性的、琐碎的不要记');
    expect(prompt.indexOf('## 对话')).toBeLessThan(prompt.indexOf('## 这段时间兰兰在镜头里看到的'));
  });

  it('no section without observations', () => {
    expect(build()).not.toContain('镜头里看到的');
    expect(build([])).not.toContain('镜头里看到的');
  });
});

describe('pendingObservationLines', () => {
  const at = (h: number, m: number) => new Date(2026, 11, 5, h, m).getTime();
  const e = (id: string, createdAt: number, extra: Partial<ObservationEntry>): ObservationEntry => ({
    id,
    sessionId: 's',
    label: id,
    photoUri: '',
    createdAt,
    observation: null,
    observedBy: null,
    mentioned: false,
    ...extra,
  });

  it('pendingObservationLines skips entries at or before since', () => {
    const entries = [
      e('e1', at(10, 0), { kind: 'event', text: '旧' }),
      e('e2', at(10, 5), { kind: 'event', text: '猫来了' }),
      e('e3', at(10, 9), { observation: '桌上有杯咖啡' }),
      e('e4', at(10, 7), { observation: null }),
    ];
    const out = pendingObservationLines(entries, at(10, 0));
    expect(out.lines).toEqual(['10:05 猫来了', '10:09 桌上有杯咖啡']);
    expect(out.newest).toBe(at(10, 9));
  });

  it('deleted events are not sent to extraction', () => {
    const entries = [e('e2', at(10, 5), { kind: 'event', text: '猫来了' })];
    expect(pendingObservationLines(entries, 0).lines).toHaveLength(1);
    expect(pendingObservationLines([], 0)).toEqual({ lines: [], newest: 0 });
  });
});
