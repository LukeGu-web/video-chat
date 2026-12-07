import { buildLongTermBlock, formatRagSection } from './longTermBlock';

describe('long-term block', () => {
  it('wraps memory with the precedence line; empty memory is no block', () => {
    expect(buildLongTermBlock('## 关于用户\n名字: Luke')).toContain('和当前画面不一致时,以当前画面为准');
    expect(buildLongTermBlock('')).toBeUndefined();
  });
  it('rag is a section without an answer-from-memory instruction', () => {
    const t = formatRagSection('用户: 我养了猫')!;
    expect(t.startsWith('## 以前聊过的相关内容')).toBe(true);
    expect(t).not.toContain('根据上述记忆');
    expect(formatRagSection('')).toBeUndefined();
    // Output of buildRetrievalContext already has the heading: no duplicate
    expect(formatRagSection(t)).toBe(t);
  });
});
