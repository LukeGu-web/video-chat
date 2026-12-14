import { buildCacheableAPIRequestConfig } from './buildAIContext';
import type { ChatMessage } from '../../store/chatStore';

const NOW = 1_800_000_000_000;
const msg = (id: string, role: ChatMessage['role'], content: string, agoMin: number): ChatMessage => ({
  id,
  role,
  content,
  timestamp: NOW - agoMin * 60_000,
});

describe('buildCacheableAPIRequestConfig', () => {
  beforeEach(() => jest.spyOn(Date, 'now').mockReturnValue(NOW));
  afterEach(() => jest.restoreAllMocks());

  const history = [
    msg('a0', 'assistant', '很久以前', 40),
    msg('u1', 'user', '早', 20),
    msg('a1', 'assistant', '早呀', 19),
    msg('u2', 'user', '今天好累', 0),
  ];

  it('system: fixed first and cached, frame last; no turn means no picture', () => {
    const cfg = buildCacheableAPIRequestConfig(history, { apiKey: 'k' }, 'normal', 'PERSONA', '## 关于用户\n名字: Luke', {
      textEmotion: 'sad',
    });
    const blocks = cfg.systemMessage;
    expect(blocks[0].text.startsWith('PERSONA')).toBe(true);
    expect(blocks[0].text).toContain('# 回复里的隐藏标签');
    expect(blocks[1].text).toContain('# 长期记忆');
    expect(blocks.filter((b) => b.cache_control).length).toBe(2);
    const frame = blocks[blocks.length - 1].text;
    expect(frame.startsWith('# 当前画面')).toBe(true);
    expect(frame).toContain('现在看不到画面:手机摄像头现在没有画面(可能没开相机权限,或者摄像头出了问题)。问到画面、穿着、手里的东西时,不要说"我看看",直接告诉用户你现在看不到摄像头画面,请他检查一下摄像头。');
    expect(frame).toContain('话里听起来难过');
    expect(frame).toContain('这次回答:1-2句话。');
  });

  it('turn: frame and short-term come from config.turn; rag sits after long-term, uncached, heading once', () => {
    const cfg = buildCacheableAPIRequestConfig(
      history,
      {
        apiKey: 'k',
        backgroundStory: '[当前环境] 咖啡店',
        turn: {
          frame: { camera: 'front', presentLines: '- [f1] Tracy', unrecognizedOthers: 0, faceEmotion: null, objects: [], photo: null, lookOffered: false },
          shortTerm: '# 短期记忆\nS',
        },
      },
      'simple',
      'PERSONA',
      undefined,
      { rag: '## 以前聊过的相关内容\n用户: 我养了猫', textEmotion: 'neutral' }
    );
    const texts = cfg.systemMessage.map((b) => b.text);
    expect(texts[0]).toContain('[当前环境] 咖啡店');
    expect(texts[1]).toBe('## 以前聊过的相关内容\n用户: 我养了猫');
    expect(cfg.systemMessage[1].cache_control).toBeUndefined();
    expect(texts[2]).toBe('# 短期记忆\nS');
    expect(texts[3]).toContain('- [f1] Tracy');
    expect(texts[3]).toContain('这次回答:1句话。');
    expect(texts.join('\n').split('## 以前聊过的相关内容').length - 1).toBe(1);
  });

  it('messages: 30-minute window, starts with the user, current turn last and once, no cache points', () => {
    const cfg = buildCacheableAPIRequestConfig(history, { apiKey: 'k' }, 'normal', 'P', undefined, { textEmotion: 'neutral' });
    expect(cfg.contextMessages.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
    expect(cfg.contextMessages[cfg.contextMessages.length - 1].content).toBe('(刚才) 今天好累');
    expect(cfg.contextMessages.filter((m) => String(m.content).includes('今天好累'))).toHaveLength(1);
    expect(cfg.contextMessages.some((m) => 'cache_control' in m)).toBe(false);
  });

  it('messages: a reply that used tools is replayed with its tool calls', () => {
    const withTools: ChatMessage = {
      ...msg('a2', 'assistant', '我看看~删好啦~', 1),
      toolTrace: {
        rounds: [
          { text: '我看看~', calls: [{ id: 't1', name: 'calendar_delete', input: { event_id: 'E1' }, result: '成功:删了 1 个日程 E1' }] },
        ],
        finalText: '删好啦~',
      },
    };
    const cfg = buildCacheableAPIRequestConfig(
      [msg('u1', 'user', '把周三的取消', 2), withTools, msg('u2', 'user', '确定', 0)],
      { apiKey: 'k' },
      'normal',
      'P',
      undefined,
      { textEmotion: 'neutral' }
    );
    expect(cfg.contextMessages.map((m) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant', 'user']);
    expect(JSON.stringify(cfg.contextMessages[1].content)).toContain('"type":"tool_use"');
    expect(JSON.stringify(cfg.contextMessages[2].content)).toContain('成功:删了 1 个日程 E1');
    expect(cfg.contextMessages[3].content).toBe('删好啦~');
  });
});

describe('cache invariant', () => {
  beforeEach(() => jest.spyOn(Date, 'now').mockReturnValue(NOW));
  afterEach(() => jest.restoreAllMocks());

  it('the fixed block does not change with turn, text emotion or conversation type', () => {
    const history = [msg('u1', 'user', '你好', 0)];
    const a = buildCacheableAPIRequestConfig(history, { apiKey: 'k', backgroundStory: 'B' }, 'simple', 'P', 'M', {
      textEmotion: 'happy',
    });
    const b = buildCacheableAPIRequestConfig(
      history,
      {
        apiKey: 'k',
        backgroundStory: 'B',
        turn: {
          frame: { camera: 'front', presentLines: '- [f1] X', unrecognizedOthers: 1, faceEmotion: 'joy', objects: ['书'], photo: 'sent', lookOffered: true },
          shortTerm: '# 短期记忆\nS',
        },
      },
      'storytelling',
      'P',
      'M',
      { rag: 'R', textEmotion: 'sad' }
    );
    expect(b.systemMessage[0].text).toBe(a.systemMessage[0].text);
    expect(b.systemMessage[1].text).toBe(a.systemMessage[1].text);
  });
});
