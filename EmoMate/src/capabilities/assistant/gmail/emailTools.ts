// Gmail read tools (search, read). Task 6 adds the draft tools to this file.
// Privacy is enforced here at execution time, like the calendar tools.
import type { AssistantTool, ToolRunResult } from '../types';
import { fail, ok, PRIVATE_COUNT_NOTE, str } from '../calendar/toolSupport';
import { GmailApiError, gmailApi } from './gmailApi';
import { GmailAuthError, useGmailAuth } from './gmailAuth';
import { rememberAddresses } from './knownAddresses';
import { extractBodyText, parseAddresses, readHeaders, truncate, wrapEmail } from './mime';

const SEARCH_LIMIT = 10;
const BODY_LIMIT = 4000;

const AUTH_TEXT = {
  signedOut: 'Gmail 还没登录,请用户在设置里的 Gmail 登录',
  expired: 'Gmail 登录过期了,请用户去设置里的 Gmail 重新登录',
  network: '连不上 Gmail,稍后再试',
} as const;

/** Maps a Gmail auth failure to an error result; null for any other error. */
export function authErrorResult(e: unknown): ToolRunResult | null {
  if (e instanceof GmailAuthError) return fail(AUTH_TEXT[e.reason]);
  return null;
}

/** Any Gmail failure the model can be told about; null for unknown errors. */
export function gmailErrorResult(e: unknown): ToolRunResult | null {
  const auth = authErrorResult(e);
  if (auth) return auth;
  if (e instanceof GmailApiError) {
    return fail(e.status === 404 ? '找不到这封邮件,先用 email_search 查一下。' : `Gmail 出错了(${e.status}),稍后再试`);
  }
  return null;
}

/** Fails fast when the user is not signed in, without touching the network. */
function signedInGate(): ToolRunResult | null {
  const status = useGmailAuth.getState().status;
  if (status === 'signedOut') return fail(AUTH_TEXT.signedOut);
  if (status === 'expired') return fail(AUTH_TEXT.expired);
  return null;
}

const privateResult = (count: number, work: ToolRunResult['work']) =>
  ok(JSON.stringify({ count, details: PRIVATE_COUNT_NOTE }), work);

function timeOf(internalDate: string, header: string): string {
  const ms = Number(internalDate);
  return Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString() : header;
}

export const EMAIL_SEARCH_TOOL: AssistantTool = {
  definition: {
    name: 'email_search',
    description:
      '在用户的 Gmail 里搜邮件。query 用 Gmail 搜索语法,比如 from:老王、subject:发票、newer_than:7d、is:unread。最多返回 10 封,每封有 id、发件人、主题、时间和摘要。',
    strict: true,
    input_schema: {
      type: 'object',
      properties: { query: { type: 'string', description: 'Gmail 搜索语句' } },
      required: ['query'],
      additionalProperties: false,
    },
  },
  category: 'read',
  private: true,
  async run(input, ctx) {
    const gate = signedInGate();
    if (gate) return gate;
    const query = str(input.query);
    if (!query) return fail('缺少搜索语句 query。');
    try {
      // Checked before the request and again before the details are returned
      const privateNow = !ctx.canSharePrivate();
      const found = await gmailApi.search(query, SEARCH_LIMIT);
      const work = {
        line: `查了邮件「${query}」(${found.length} 封)`,
        privateLine: `查了邮件(${found.length} 封)`,
      };
      if (privateNow) return privateResult(found.length, work);

      const list = [];
      for (const m of found.slice(0, SEARCH_LIMIT)) {
        const msg = await gmailApi.getMessage(m.id, 'metadata');
        const h = readHeaders(msg.payload.headers ?? []);
        rememberAddresses([
          ...parseAddresses(h.from),
          ...parseAddresses(h.to),
          ...parseAddresses(h.cc),
          ...parseAddresses(h.replyTo),
        ]);
        list.push({
          id: msg.id,
          thread_id: msg.threadId,
          from: wrapEmail(h.from),
          subject: wrapEmail(h.subject),
          time: timeOf(msg.internalDate, h.date),
          snippet: wrapEmail(msg.snippet ?? ''),
        });
      }
      if (!ctx.canSharePrivate()) return privateResult(found.length, work);
      return ok(JSON.stringify(list), work);
    } catch (e) {
      const r = gmailErrorResult(e);
      if (r) return r;
      throw e;
    }
  },
};

export const EMAIL_READ_TOOL: AssistantTool = {
  definition: {
    name: 'email_read',
    description: '读一封邮件的正文。message_id 来自 email_search 的结果。',
    strict: true,
    input_schema: {
      type: 'object',
      properties: { message_id: { type: 'string', description: 'email_search 结果里的 id' } },
      required: ['message_id'],
      additionalProperties: false,
    },
  },
  category: 'read',
  private: true,
  async run(input, ctx) {
    const gate = signedInGate();
    if (gate) return gate;
    const id = str(input.message_id);
    if (!id) return fail('缺少 message_id。');
    const work = { line: '读了一封邮件', privateLine: '读了一封邮件' };
    if (!ctx.canSharePrivate()) return privateResult(1, work);
    try {
      const msg = await gmailApi.getMessage(id, 'full');
      const h = readHeaders(msg.payload.headers ?? []);
      rememberAddresses([
        ...parseAddresses(h.from),
        ...parseAddresses(h.to),
        ...parseAddresses(h.cc),
        ...parseAddresses(h.replyTo),
      ]);
      const body = wrapEmail(truncate(extractBodyText(msg.payload), BODY_LIMIT));
      if (!ctx.canSharePrivate()) return privateResult(1, work);
      const head = {
        id: msg.id,
        thread_id: msg.threadId,
        from: wrapEmail(h.from),
        to: wrapEmail(h.to),
        cc: wrapEmail(h.cc),
        subject: wrapEmail(h.subject),
        time: timeOf(msg.internalDate, h.date),
      };
      return ok(`${JSON.stringify(head)}\n${body}`, work);
    } catch (e) {
      const r = gmailErrorResult(e);
      if (r) return r;
      throw e;
    }
  },
};

export const EMAIL_TOOLS: AssistantTool[] = [EMAIL_SEARCH_TOOL, EMAIL_READ_TOOL];
