import { GmailAuthError, getAccessToken } from './gmailAuth';
import type { GmailPayload } from './mime';

const BASE = 'https://gmail.googleapis.com/gmail/v1/users/me';

export class GmailApiError extends Error {
  readonly status: number;
  constructor(status: number) {
    super(`Gmail API error ${status}`);
    this.name = 'GmailApiError';
    this.status = status;
  }
}

export interface GmailMessage {
  id: string;
  threadId: string;
  snippet: string;
  internalDate: string;
  payload: GmailPayload;
}

const METADATA_HEADERS = ['From', 'To', 'Cc', 'Reply-To', 'Subject', 'Date', 'Message-ID', 'References'];

async function send(
  path: string,
  init: { method?: string; body?: unknown } = {},
  token?: string
): Promise<Response> {
  const call = async (force: boolean): Promise<Response> => {
    const accessToken = token && !force ? token : await getAccessToken({ force });
    try {
      return await fetch(`${BASE}${path}`, {
        method: init.method ?? 'GET',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      });
    } catch {
      throw new GmailAuthError('network');
    }
  };
  let res = await call(false);
  if (res.status === 401) res = await call(true);
  if (!res.ok) throw new GmailApiError(res.status);
  return res;
}

export const gmailApi = {
  async search(query: string, max: number): Promise<{ id: string; threadId: string }[]> {
    const qs = `q=${encodeURIComponent(query)}&maxResults=${max}`;
    const res = await send(`/messages?${qs}`);
    const data = (await res.json()) as { messages?: { id: string; threadId: string }[] };
    return data.messages ?? [];
  },

  async getMessage(id: string, format: 'metadata' | 'full'): Promise<GmailMessage> {
    let qs = `format=${format}`;
    if (format === 'metadata') {
      qs += METADATA_HEADERS.map((h) => `&metadataHeaders=${encodeURIComponent(h)}`).join('');
    }
    const res = await send(`/messages/${encodeURIComponent(id)}?${qs}`);
    return (await res.json()) as GmailMessage;
  },

  async getProfile(token?: string): Promise<{ emailAddress: string }> {
    const res = await send('/profile', {}, token);
    return (await res.json()) as { emailAddress: string };
  },

  async createDraft(
    raw: string,
    threadId: string | null
  ): Promise<{ draftId: string; messageId: string }> {
    const message: { raw: string; threadId?: string } = { raw };
    if (threadId) message.threadId = threadId;
    const res = await send('/drafts', { method: 'POST', body: { message } });
    const data = (await res.json()) as { id: string; message: { id: string } };
    return { draftId: data.id, messageId: data.message.id };
  },

  async deleteDraft(draftId: string): Promise<void> {
    await send(`/drafts/${encodeURIComponent(draftId)}`, { method: 'DELETE' });
  },
};
