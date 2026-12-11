import { GmailApiError, gmailApi } from './gmailApi';
import { GmailAuthError, useGmailAuth } from './gmailAuth';
import { EMAIL_READ_TOOL, EMAIL_SEARCH_TOOL, authErrorResult } from './emailTools';
import { clearKnownAddresses, isKnownAddress } from './knownAddresses';
import { encodeBase64Url } from './mime';
import type { ToolContext, ToolRunResult } from '../types';

jest.mock('./gmailApi', () => {
  class GmailApiError extends Error {
    status: number;
    constructor(status: number) {
      super(`Gmail API error ${status}`);
      this.status = status;
    }
  }
  return { GmailApiError, gmailApi: { search: jest.fn(), getMessage: jest.fn() } };
});
jest.mock('./gmailAuth', () => {
  class GmailAuthError extends Error {
    reason: string;
    constructor(reason: string) {
      super(`Gmail auth: ${reason}`);
      this.reason = reason;
    }
  }
  const mockState = { status: 'signedIn' };
  return { GmailAuthError, useGmailAuth: { getState: () => mockState } };
});

const api = gmailApi as jest.Mocked<typeof gmailApi>;
const authState = useGmailAuth.getState() as { status: string };

const ctx = (over: Partial<ToolContext> = {}): ToolContext => ({
  now: () => new Date(),
  canSharePrivate: () => true,
  userText: '',
  look: { offered: false, capture: jest.fn() },
  onLookedMoment: jest.fn(),
  pickCalendar: jest.fn(),
  ...over,
});
const text = (r: ToolRunResult) => r.content.map((c) => (c.type === 'text' ? c.text : '')).join('\n');

const meta = (n: number) => ({
  id: `m${n}`,
  threadId: `t${n}`,
  snippet: `snippet ${n}`,
  internalDate: '1797000000000',
  payload: {
    mimeType: 'text/plain',
    headers: [
      { name: 'From', value: `Boss ${n} <boss${n}@corp.com>` },
      { name: 'To', value: 'me@x.com' },
      { name: 'Subject', value: `Secret subject ${n}` },
    ],
  },
});

beforeEach(() => {
  jest.resetAllMocks();
  authState.status = 'signedIn';
  clearKnownAddresses();
});

describe('email_search', () => {
  test('returns at most 10, wraps text fields, remembers addresses', async () => {
    api.search.mockResolvedValue(Array.from({ length: 10 }, (_, i) => ({ id: `m${i}`, threadId: `t${i}` })));
    api.getMessage.mockImplementation(async (id) => meta(Number(id.slice(1))) as never);
    const r = await EMAIL_SEARCH_TOOL.run({ query: 'is:unread' }, ctx());
    expect(api.search).toHaveBeenCalledWith('is:unread', 10);
    const list = JSON.parse(text(r));
    expect(list).toHaveLength(10);
    expect(list[0].subject).toBe('<email>\nSecret subject 0\n</email>');
    expect(list[0].from).toContain('<email>');
    expect(list[0].snippet).toContain('<email>');
    expect(list[0].thread_id).toBe('t0');
    expect(r.work).toEqual({ line: '查了邮件「is:unread」(10 封)', privateLine: '查了邮件(10 封)' });
    expect(isKnownAddress('boss3@corp.com', '')).toBe(true);
    expect(isKnownAddress('me@x.com', '')).toBe(true);
  });

  test('email_search returns counts when canSharePrivate turns false', async () => {
    api.search.mockResolvedValue([{ id: 'm1', threadId: 't1' }]);
    api.getMessage.mockResolvedValue(meta(1) as never);
    let calls = 0;
    const r = await EMAIL_SEARCH_TOOL.run({ query: 'x' }, ctx({ canSharePrivate: () => ++calls < 2 }));
    expect(JSON.parse(text(r)).count).toBe(1);
    expect(text(r)).not.toContain('Secret subject');
  });

  test('private from the start: count only, no message fetched', async () => {
    api.search.mockResolvedValue([{ id: 'm1', threadId: 't1' }]);
    const r = await EMAIL_SEARCH_TOOL.run({ query: 'x' }, ctx({ canSharePrivate: () => false }));
    expect(JSON.parse(text(r)).count).toBe(1);
    expect(api.getMessage).not.toHaveBeenCalled();
  });

  test('signed out: error result, no Gmail call', async () => {
    authState.status = 'signedOut';
    const r = await EMAIL_SEARCH_TOOL.run({ query: 'x' }, ctx());
    expect(r.isError).toBe(true);
    expect(text(r)).toBe('Gmail 还没登录,请用户在设置里的 Gmail 登录');
    expect(api.search).not.toHaveBeenCalled();
  });

  test('expired: error result with the expired text', async () => {
    authState.status = 'expired';
    const r = await EMAIL_SEARCH_TOOL.run({ query: 'x' }, ctx());
    expect(r.isError).toBe(true);
    expect(text(r)).toBe('Gmail 登录过期了,请用户去设置里的 Gmail 重新登录');
  });

  test('offline maps to the network text, not a re-login message', async () => {
    api.search.mockRejectedValue(new GmailAuthError('network'));
    const r = await EMAIL_SEARCH_TOOL.run({ query: 'x' }, ctx());
    expect(r.isError).toBe(true);
    expect(text(r)).toBe('连不上 Gmail,稍后再试');
  });
});

describe('email_read', () => {
  const full = (plain: string) => ({
    ...meta(1),
    payload: {
      ...meta(1).payload,
      mimeType: 'multipart/alternative',
      parts: [
        { mimeType: 'text/html', body: { data: encodeBase64Url('<p>HTML body</p>') } },
        { mimeType: 'text/plain', body: { data: encodeBase64Url(plain) } },
      ],
    },
  });

  test('prefers plain text, truncates at 4000, wraps the body', async () => {
    api.getMessage.mockResolvedValue(full('a'.repeat(5000)) as never);
    const r = await EMAIL_READ_TOOL.run({ message_id: 'm1' }, ctx());
    expect(api.getMessage).toHaveBeenCalledWith('m1', 'full');
    const t = text(r);
    expect(t).not.toContain('HTML body');
    expect(t).toContain('<email>\n' + 'a'.repeat(4000) + '…(后面省略了)\n</email>');
    expect(t).not.toContain('a'.repeat(4001));
  });

  test('private: count 1 and no request', async () => {
    const r = await EMAIL_READ_TOOL.run({ message_id: 'm1' }, ctx({ canSharePrivate: () => false }));
    expect(JSON.parse(text(r)).count).toBe(1);
    expect(api.getMessage).not.toHaveBeenCalled();
  });

  test('privacy turning false after the fetch withholds the body', async () => {
    api.getMessage.mockResolvedValue(full('hello') as never);
    let calls = 0;
    const r = await EMAIL_READ_TOOL.run({ message_id: 'm1' }, ctx({ canSharePrivate: () => ++calls < 2 }));
    expect(JSON.parse(text(r)).count).toBe(1);
  });

  test('a bad message id (404) becomes an error result', async () => {
    api.getMessage.mockRejectedValue(new GmailApiError(404));
    const r = await EMAIL_READ_TOOL.run({ message_id: 'nope' }, ctx());
    expect(r.isError).toBe(true);
    expect(text(r)).toContain('找不到这封邮件');
  });
});

test('authErrorResult ignores other errors', () => {
  expect(authErrorResult(new Error('x'))).toBeNull();
});
