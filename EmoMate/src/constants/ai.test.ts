import * as SecureStore from 'expo-secure-store';
import {
  CLAUDE_API_CONFIG,
  getAICapabilities,
  getClaudeApiKey,
  getClaudeModelFor,
  getFishAudioApiKey,
  getThinkingOff,
  lengthGuidance,
} from './ai';
import { clearApiKeys, setApiKeys } from '../capabilities/apiKeys';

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
    for (const usage of ['chat', 'memoryExtraction', 'emotionAnalysis', 'vision', 'assistant'] as const) {
      expect(configured).toContain(getClaudeModelFor(usage));
    }
  });

  test('defaultModel is a key of models', () => {
    expect(Object.keys(CLAUDE_API_CONFIG.models)).toContain(CLAUDE_API_CONFIG.defaultModel);
  });
});

describe('API keys', () => {
  beforeEach(async () => {
    (SecureStore as unknown as { __reset: () => void }).__reset();
    await clearApiKeys();
  });

  test('getters return the keys saved in the key store', async () => {
    expect(getClaudeApiKey()).toBeUndefined();
    await setApiKeys({ claude: 'c-key', fish: 'f-key' });
    expect(getClaudeApiKey()).toBe('c-key');
    expect(getFishAudioApiKey()).toBe('f-key');
  });

  test('getAICapabilities reflects the saved keys', async () => {
    const before = getAICapabilities();
    expect(before.find((c) => c.id === 'text_conversation')?.isAvailable).toBe(false);
    expect(before.find((c) => c.id === 'voice_synthesis')?.isAvailable).toBe(false);

    await setApiKeys({ claude: 'c-key', fish: 'f-key' });
    const after = getAICapabilities();
    expect(after.find((c) => c.id === 'text_conversation')?.isAvailable).toBe(true);
    expect(after.find((c) => c.id === 'voice_synthesis')?.isAvailable).toBe(true);
  });
});

describe('lengthGuidance', () => {
  test('maps each conversation type to the reply length', () => {
    expect(lengthGuidance('simple')).toBe('1句话');
    expect(lengthGuidance('normal')).toBe('1-2句话');
    expect(lengthGuidance('detailed')).toBe('2-3句话');
    expect(lengthGuidance('storytelling')).toBe('可以详细讲述');
  });
});

describe('tool input room follows gmailEnabled', () => {
  const load = (enabled: boolean) => {
    let mod!: typeof import('./ai');
    jest.isolateModules(() => {
      jest.doMock('../capabilities/assistant/gmail/gmailConfig', () => ({ gmailEnabled: () => enabled }));
      mod = require('./ai');
    });
    jest.dontMock('../capabilities/assistant/gmail/gmailConfig');
    return mod;
  };
  test('Gmail on: room for a draft body only when the request may use tools', () => {
    const m = load(true);
    expect(m.toolInputOverheadFor(true)).toBe(1000);
    // Plain chat keeps its tight length cap
    expect(m.toolInputOverheadFor(false)).toBe(200);
  });
  test('Gmail off: task one value unchanged', () => {
    const m = load(false);
    expect(m.toolInputOverheadFor(true)).toBe(200);
    expect(m.toolInputOverheadFor(false)).toBe(200);
  });
});
