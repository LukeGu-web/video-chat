import {
  CLAUDE_API_CONFIG,
  getClaudeModelFor,
  getThinkingOff,
} from './ai';

describe('getThinkingOff', () => {
  test('returns disabled for haiku 5.5', () => {
    expect(getThinkingOff('claude-haiku-5-5')).toEqual({ type: 'disabled' });
  });

  test('returns between_tools for sonnet 5.5', () => {
    expect(getThinkingOff('claude-sonnet-5-5')).toEqual({ type: 'between_tools' });
  });

  test('defaults to disabled for unknown model ids', () => {
    expect(getThinkingOff('claude-unknown')).toEqual({ type: 'disabled' });
  });
});

describe('model config', () => {
  test('getClaudeModelFor resolves every usage to a configured model id', () => {
    const configured = Object.values(CLAUDE_API_CONFIG.models);
    for (const usage of ['chat', 'memoryExtraction', 'emotionAnalysis', 'vision'] as const) {
      expect(configured).toContain(getClaudeModelFor(usage));
    }
  });

  test('defaultModel is a key of models', () => {
    expect(Object.keys(CLAUDE_API_CONFIG.models)).toContain(CLAUDE_API_CONFIG.defaultModel);
  });
});
