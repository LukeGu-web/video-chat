import { getClaudeModelFor } from '../../constants/ai';
import { isAssistantUtterance, pickTurnModel } from './turnModel';

describe('turnModel', () => {
  test.each(['下周三下午和老王吃饭,帮我记一下', '明天有什么安排', '提醒我买牛奶', '把三点的会改到四点', '取消周五的约'])(
    'assistant: %s',
    (t) => expect(isAssistantUtterance(t)).toBe(true)
  );
  test.each([
    '帮我把若男吃饭的时间提到11:30',
    '午饭推迟半小时',
    '改成三点半',
    'Move my lunch with James to 11:30',
    'What do I have tomorrow?',
    'Any new emails?',
    'Remind me to buy milk at 5pm',
  ])('assistant: %s', (t) => expect(isAssistantUtterance(t)).toBe(true));
  test.each(['今天好累啊', '你看我这件衣服怎么样', '哈哈哈', '快一点嘛', "I'm so tired today", 'Do you like this shirt?'])('chat: %s', (t) =>
    expect(isAssistantUtterance(t)).toBe(false)
  );
  test('pickTurnModel uses usage.assistant for assistant utterances', () => {
    expect(pickTurnModel('明天有什么安排')).toBe(getClaudeModelFor('assistant'));
    expect(pickTurnModel('今天好累')).toBe(getClaudeModelFor('chat'));
  });
});

describe('turnModel email', () => {
  test.each(['帮我看看邮件', 'Gmail 里有新的吗', '帮我回他说周六可以', '回复一下老王', '回她一句'])('assistant: %s', (t) => expect(isAssistantUtterance(t)).toBe(true));
});
