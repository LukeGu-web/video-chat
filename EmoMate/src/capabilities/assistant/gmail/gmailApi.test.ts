const mockGetAccessToken = jest.fn();

jest.mock('./gmailAuth', () => ({
  GmailAuthError: class GmailAuthError extends Error {
    reason: string;
    constructor(reason: string) {
      super(reason);
      this.reason = reason;
    }
  },
  getAccessToken: (...a: unknown[]) => mockGetAccessToken(...a),
}));

import { GmailApiError, gmailApi } from './gmailApi';

const mockFetch = jest.fn();
const res = (status: number, body: unknown = {}) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
});
const urls = () => mockFetch.mock.calls.map((c) => c[0] as string);

beforeEach(() => {
  jest.clearAllMocks();
  mockFetch.mockReset();
  (global as { fetch: unknown }).fetch = mockFetch;
  mockGetAccessToken.mockResolvedValue('tok');
});

describe('gmailApi', () => {
  it('searches with an encoded query and bearer token', async () => {
    mockFetch.mockResolvedValue(res(200, { messages: [{ id: '1', threadId: 't' }] }));
    await expect(gmailApi.search('from:a b', 5)).resolves.toEqual([{ id: '1', threadId: 't' }]);
    expect(urls()[0]).toBe(
      'https://gmail.googleapis.com/gmail/v1/users/me/messages?q=from%3Aa%20b&maxResults=5'
    );
    expect(mockFetch.mock.calls[0][1].headers.Authorization).toBe('Bearer tok');
  });

  it('returns an empty list when nothing matches', async () => {
    mockFetch.mockResolvedValue(res(200, {}));
    await expect(gmailApi.search('x', 3)).resolves.toEqual([]);
  });

  it('asks for the needed headers in metadata format', async () => {
    mockFetch.mockResolvedValue(res(200, { id: '1' }));
    await gmailApi.getMessage('1', 'metadata');
    const url = urls()[0];
    expect(url).toContain('format=metadata');
    for (const h of ['From', 'To', 'Cc', 'Reply-To', 'Subject', 'Date', 'Message-ID', 'References']) {
      expect(url).toContain(`metadataHeaders=${h}`);
    }
  });

  it('retries once after 401 with a forced refresh', async () => {
    mockFetch.mockResolvedValueOnce(res(401)).mockResolvedValueOnce(res(200, { emailAddress: 'a@b.c' }));
    await expect(gmailApi.getProfile()).resolves.toEqual({ emailAddress: 'a@b.c' });
    expect(mockGetAccessToken).toHaveBeenNthCalledWith(1, { force: false });
    expect(mockGetAccessToken).toHaveBeenNthCalledWith(2, { force: true });
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it('throws GmailApiError(401) when the retry also fails', async () => {
    mockFetch.mockResolvedValue(res(401));
    const err = await gmailApi.getMessage('1', 'full').catch((e) => e);
    expect(err).toBeInstanceOf(GmailApiError);
    expect(err.status).toBe(401);
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it('uses a given token for getProfile without asking the store', async () => {
    mockFetch.mockResolvedValue(res(200, { emailAddress: 'a@b.c' }));
    await gmailApi.getProfile('given');
    expect(mockGetAccessToken).not.toHaveBeenCalled();
    expect(mockFetch.mock.calls[0][1].headers.Authorization).toBe('Bearer given');
  });

  it('posts threadId only when given', async () => {
    mockFetch.mockResolvedValue(res(200, { id: 'd1', message: { id: 'm1' } }));
    await expect(gmailApi.createDraft('RAW', null)).resolves.toEqual({ draftId: 'd1', messageId: 'm1' });
    expect(JSON.parse(mockFetch.mock.calls[0][1].body)).toEqual({ message: { raw: 'RAW' } });
    await gmailApi.createDraft('RAW', 't9');
    expect(JSON.parse(mockFetch.mock.calls[1][1].body)).toEqual({ message: { raw: 'RAW', threadId: 't9' } });
    expect(mockFetch.mock.calls[0][1].method).toBe('POST');
  });

  it('deleteDraft throws on 404', async () => {
    mockFetch.mockResolvedValue(res(404));
    await expect(gmailApi.deleteDraft('d1')).rejects.toMatchObject({ status: 404 });
    expect(mockFetch.mock.calls[0][1].method).toBe('DELETE');
    expect(urls()[0]).toMatch(/\/drafts\/d1$/);
  });

  it('never requests a send endpoint', async () => {
    mockFetch.mockResolvedValue(res(200, { id: 'd', message: { id: 'm' }, messages: [] }));
    await gmailApi.search('q', 1);
    await gmailApi.getMessage('1', 'full');
    await gmailApi.getProfile();
    await gmailApi.createDraft('r', null);
    await gmailApi.deleteDraft('d');
    expect(urls().some((u) => u.includes('/send'))).toBe(false);
  });
});

describe('no send path', () => {
  // gmail.compose would allow sending: the only guard is that the client has no send call
  test('the client offers exactly these calls', () => {
    expect(Object.keys(gmailApi).sort()).toEqual(['createDraft', 'deleteDraft', 'getMessage', 'getProfile', 'search']);
  });
});
