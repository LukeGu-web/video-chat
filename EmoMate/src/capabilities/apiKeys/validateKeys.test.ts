import {
  CLAUDE_API_CONFIG,
  getClaudeModelFor,
  getThinkingOff,
} from '../../constants/ai';
import { validateClaudeKey, validateFishKey } from './validateKeys';

type FetchArgs = [string, RequestInit];

function fakeFetch(status: number, body: unknown = {}) {
  const fn = jest.fn(async (..._args: FetchArgs) => ({
    status,
    ok: status >= 200 && status < 300,
    json: async () => body,
  }));
  return fn as unknown as jest.Mock<Promise<Response>, FetchArgs> & typeof fetch;
}

function failingFetch() {
  return jest.fn(async () => {
    throw new TypeError('Network request failed');
  }) as unknown as typeof fetch;
}

describe('validateClaudeKey', () => {
  test('200 is valid', async () => {
    expect(await validateClaudeKey('k', fakeFetch(200))).toEqual({ status: 'valid' });
  });

  test('401 is invalid', async () => {
    expect(await validateClaudeKey('k', fakeFetch(401))).toEqual({ status: 'invalid' });
  });

  test.each([429, 500])('%i is unverified', async (code) => {
    const result = await validateClaudeKey('k', fakeFetch(code));
    expect(result.status).toBe('unverified');
  });

  test.each([400, 402, 403])(
    '%i points to the account, not the network',
    async (code) => {
      const result = await validateClaudeKey('k', fakeFetch(code));
      expect(result.status).toBe('unverified');
      const network = await validateClaudeKey('k', failingFetch());
      if (result.status === 'unverified' && network.status === 'unverified') {
        expect(result.message).toContain('console.anthropic.com');
        expect(result.message).not.toBe(network.message);
      }
    }
  );

  test('a network failure is unverified', async () => {
    const result = await validateClaudeKey('k', failingFetch());
    expect(result.status).toBe('unverified');
  });

  test('sends a minimal request with the trimmed key', async () => {
    const f = fakeFetch(200);
    await validateClaudeKey('  sk-ant-xyz \n', f);
    const [url, init] = f.mock.calls[0];
    const body = JSON.parse(init.body as string);
    const model = getClaudeModelFor('emotionAnalysis');
    expect(url).toBe(CLAUDE_API_CONFIG.baseURL);
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>)['x-api-key']).toBe('sk-ant-xyz');
    expect(body.max_tokens).toBe(1);
    expect(body.model).toBe(model);
    expect(body.thinking).toEqual(getThinkingOff(model));
  });

  test('an unverified message never contains the key', async () => {
    const result = await validateClaudeKey('secret-key-123', fakeFetch(500));
    expect(JSON.stringify(result)).not.toContain('secret-key-123');
  });
});

describe('validateFishKey', () => {
  test('200 with credit is valid without a warning', async () => {
    const result = await validateFishKey('k', fakeFetch(200, { has_credit: true }));
    expect(result).toEqual({ status: 'valid' });
  });

  test('200 without credit is valid with a warning', async () => {
    const result = await validateFishKey('k', fakeFetch(200, { has_credit: false }));
    expect(result.status).toBe('valid');
    expect(result.status === 'valid' && result.warning).toBeTruthy();
  });

  test('401 is invalid', async () => {
    expect(await validateFishKey('k', fakeFetch(401))).toEqual({ status: 'invalid' });
  });

  test('503 is unverified', async () => {
    expect((await validateFishKey('k', fakeFetch(503))).status).toBe('unverified');
  });

  test('a network failure is unverified', async () => {
    expect((await validateFishKey('k', failingFetch())).status).toBe('unverified');
  });

  test('requests the credit endpoint with a bearer token', async () => {
    const f = fakeFetch(200, { has_credit: true });
    await validateFishKey('  fish-abc ', f);
    const [url, init] = f.mock.calls[0];
    expect(url).toBe('https://api.fish.audio/wallet/self/api-credit');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer fish-abc');
  });
});
