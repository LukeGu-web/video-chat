/**
 * Writes one short observation for a photo nobody talked about, off the conversation path.
 */

import {
  CLAUDE_API_CONFIG,
  getClaudeModelFor,
  getThinkingOff,
} from '../../../constants/ai';
import { reportKeyRejected } from '../../apiKeys/keyRejection';
import { debugLog } from '../../../utils/debug';

const PROMPT =
  '这是用户摄像头里的一张照片。用第二人称一句话(20字以内)写下值得注意的东西,比如"你给我看了一个蓝色马克杯"。如果画面里只有人脸、墙或看不出什么,只回答"无"。';

/** Returns the observation, or null when there is nothing worth noting or the call failed */
export async function describePhotoBriefly(base64: string, apiKey: string): Promise<string | null> {
  const model = getClaudeModelFor('vision');
  try {
    const response = await fetch(CLAUDE_API_CONFIG.baseURL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': CLAUDE_API_CONFIG.version,
      },
      body: JSON.stringify({
        model,
        max_tokens: 60,
        thinking: getThinkingOff(model),
        messages: [
          {
            role: 'user',
            content: [
              { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: base64 } },
              { type: 'text', text: PROMPT },
            ],
          },
        ],
      }),
    });
    if (response.status === 401) reportKeyRejected('claude');
    if (!response.ok) return null;
    const data = await response.json();
    const text: string | undefined = data.content
      ?.find((b: { type?: string }) => b.type === 'text')
      ?.text?.trim();
    if (!text || text.replace(/[。.!！"“”\s]/g, '') === '无') return null;
    return text;
  } catch (error) {
    debugLog('BackgroundObservation', 'Failed to describe photo', error);
    return null;
  }
}
