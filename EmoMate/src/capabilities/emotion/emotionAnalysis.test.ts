import { setApiKeys, subscribeKeyRejected } from '../apiKeys';
import { analyzeTextEmotion } from './emotionAnalysis';

describe('analyzeTextEmotion key rejection', () => {
  const realFetch = global.fetch;

  afterEach(() => {
    global.fetch = realFetch;
  });

  test('reports a rejected Claude key when the API answers 401', async () => {
    await setApiKeys({ claude: 'bad-key' });
    global.fetch = jest.fn(async () => ({
      status: 401,
      ok: false,
      json: async () => ({}),
    })) as unknown as typeof fetch;
    const listener = jest.fn();
    const unsubscribe = subscribeKeyRejected(listener);

    const result = await analyzeTextEmotion('今天下午我在公园里散步,看见一只很大的橘猫趴在长椅上');

    expect(listener).toHaveBeenCalledWith('claude');
    expect(result).toBe('neutral');
    unsubscribe();
  });
});
