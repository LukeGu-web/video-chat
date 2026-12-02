import {
  CLAUDE_API_CONFIG,
  getClaudeModelFor,
  getThinkingOff,
} from '../../constants/ai';

export type KeyValidationResult =
  | { status: 'valid'; warning?: string }
  | { status: 'invalid' }
  | { status: 'unverified'; message: string };

const FISH_CREDIT_URL = 'https://api.fish.audio/wallet/self/api-credit';

const UNVERIFIED: KeyValidationResult = {
  status: 'unverified',
  message: '暂时无法验证,请检查网络后重试',
};

/** Checks a Claude key with a one-token request. 401 = invalid; anything else unexpected = unverified. */
export async function validateClaudeKey(
  key: string,
  fetchImpl: typeof fetch = fetch
): Promise<KeyValidationResult> {
  const apiKey = key.trim();
  const model = getClaudeModelFor('emotionAnalysis');
  try {
    const response = await fetchImpl(CLAUDE_API_CONFIG.baseURL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': CLAUDE_API_CONFIG.version,
      },
      body: JSON.stringify({
        model,
        max_tokens: 1,
        thinking: getThinkingOff(model),
        messages: [{ role: 'user', content: 'hi' }],
      }),
    });
    if (response.status === 401) return { status: 'invalid' };
    if (response.status === 200) return { status: 'valid' };
    return UNVERIFIED;
  } catch {
    return UNVERIFIED;
  }
}

/** Checks a Fish Audio key via the credit endpoint. 401 = invalid; zero credit is valid with a warning. */
export async function validateFishKey(
  key: string,
  fetchImpl: typeof fetch = fetch
): Promise<KeyValidationResult> {
  const apiKey = key.trim();
  try {
    const response = await fetchImpl(FISH_CREDIT_URL, {
      method: 'GET',
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    if (response.status === 401) return { status: 'invalid' };
    if (response.status === 200) {
      const body = (await response.json()) as { has_credit?: boolean };
      if (body.has_credit === false) {
        return {
          status: 'valid',
          warning: 'Fish Audio 账户余额不足,语音合成会失败,请先充值',
        };
      }
      return { status: 'valid' };
    }
    return UNVERIFIED;
  } catch {
    return UNVERIFIED;
  }
}
