// Gmail tools: search, read and two draft tools (drafts only, the app never sends).
// Privacy is enforced here at execution time, like the calendar tools.
import type { AssistantTool, ToolContext, ToolRunResult } from '../types';
import {
  fail,
  ok,
  PRIVATE_COUNT_NOTE,
  PRIVATE_REASON,
  recordAction,
  str,
} from '../calendar/toolSupport';
import { GmailApiError, gmailApi } from './gmailApi';
import { GmailAuthError, useGmailAuth } from './gmailAuth';
import { deviceTimeZone, formatDueTime } from '../calendar/times';
import { isKnownAddress, rememberAddresses } from './knownAddresses';
import {
  buildRawMessage,
  extractBodyText,
  parseAddresses,
  readHeaders,
  replyHeaders,
  truncate,
  wrapEmail,
} from './mime';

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
    return fail(
      e.status === 404
        ? '找不到这封邮件,先用 email_search 查一下。'
        : `Gmail 出错了(${e.status}),稍后再试`
    );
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

// Never falls back to the Date header: it is sender-controlled text outside <email>
function timeOf(internalDate: string): string {
  const ms = Number(internalDate);
  return Number.isFinite(ms) && ms > 0 ? formatDueTime(new Date(ms), deviceTimeZone()) : '';
}

const WORK_IDS = 5;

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
      // Message ids are not private: they let a later "回他一下" find the mail again
      const workOf = (ids: { id: string; threadId: string }[]) => {
        // At most 5 ids: a longer list crowds the work section
        const listed =
          ids
            .slice(0, WORK_IDS)
            .map((m, i) => `${i + 1}. ${m.id} thread ${m.threadId}`)
            .join('; ') + (ids.length > WORK_IDS ? '; …' : '');
        const tail = listed ? `:${listed}` : '';
        return {
          line: `查了邮件「${query}」(${ids.length} 封)${tail}`,
          privateLine: `查了邮件(${ids.length} 封)${tail}`,
        };
      };
      if (privateNow) return privateResult(found.length, workOf(found));

      // In parallel: latency matters in a voice chat. A message deleted since the list is skipped.
      const fetched = await Promise.all(
        found.slice(0, SEARCH_LIMIT).map(async (m) => {
          try {
            return await gmailApi.getMessage(m.id, 'metadata');
          } catch (e) {
            if (e instanceof GmailApiError && e.status === 404) return null;
            throw e;
          }
        })
      );
      const list = [];
      const addresses: string[] = [];
      for (const msg of fetched) {
        if (!msg) continue;
        const h = readHeaders(msg.payload.headers ?? []);
        addresses.push(
          ...parseAddresses(h.from),
          ...parseAddresses(h.to),
          ...parseAddresses(h.cc),
          ...parseAddresses(h.replyTo)
        );
        list.push({
          id: msg.id,
          thread_id: msg.threadId,
          from: wrapEmail(h.from),
          subject: wrapEmail(h.subject),
          time: timeOf(msg.internalDate),
          snippet: wrapEmail(msg.snippet ?? ''),
        });
      }
      // Remembered only after the second privacy check: a private result must not add addresses the model never saw
      const work = workOf(list.map((m) => ({ id: m.id, threadId: m.thread_id })));
      if (!ctx.canSharePrivate()) return privateResult(list.length, work);
      rememberAddresses(addresses);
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
      properties: {
        message_id: { type: 'string', description: 'email_search 结果里的 id' },
      },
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
    const workWith = (threadId: string | null) => {
      const line = threadId ? `读了邮件 ${id}(thread ${threadId})` : `读了邮件 ${id}`;
      return { line, privateLine: line };
    };
    if (!ctx.canSharePrivate()) return privateResult(1, workWith(null));
    try {
      const msg = await gmailApi.getMessage(id, 'full');
      const h = readHeaders(msg.payload.headers ?? []);
      const body = wrapEmail(truncate(extractBodyText(msg.payload), BODY_LIMIT));
      const work = workWith(msg.threadId);
      if (!ctx.canSharePrivate()) return privateResult(1, work);
      rememberAddresses([
        ...parseAddresses(h.from),
        ...parseAddresses(h.to),
        ...parseAddresses(h.cc),
        ...parseAddresses(h.replyTo),
      ]);
      const head = {
        id: msg.id,
        thread_id: msg.threadId,
        from: wrapEmail(h.from),
        to: wrapEmail(h.to),
        cc: wrapEmail(h.cc),
        subject: wrapEmail(h.subject),
        time: timeOf(msg.internalDate),
      };
      return ok(`${JSON.stringify(head)}\n${body}`, work);
    } catch (e) {
      const r = gmailErrorResult(e);
      if (r) return r;
      throw e;
    }
  },
};

const PREVIEW_LIMIT = 120;

interface DraftParts {
  to: string[];
  cc: string[];
  subject: string;
  body: string;
  threadId: string | null;
  /** The subject comes from a received mail (sender-controlled): keep it inside <email> for the model */
  subjectFromMail?: boolean;
  inReplyTo?: string;
  references?: string;
}

/** Creates the draft, records it for undo, shows the card and builds the result text. */
async function saveDraft(d: DraftParts, ctx: ToolContext): Promise<ToolRunResult> {
  const raw = buildRawMessage({
    to: d.to,
    cc: d.cc,
    subject: d.subject,
    body: d.body,
    inReplyTo: d.inReplyTo,
    references: d.references,
  });
  const { draftId, messageId } = await gmailApi.createDraft(raw, d.threadId);
  const more = d.to.length > 1 ? ' 等' : '';
  const summary = `存了草稿「${d.subject}」给 ${d.to[0]}${more}`;
  const subjectForModel = d.subjectFromMail ? wrapEmail(d.subject) : d.subject;
  const privateNow = !ctx.canSharePrivate();
  const actionId = recordAction({
    at: ctx.now().getTime(),
    kind: 'draft.create',
    summary: privateNow ? '存了 1 份草稿' : summary,
    targetId: draftId,
    undo: { op: 'deleteDraft', draftId },
  });
  ctx.showDraft({
    actionId,
    messageId,
    threadId: d.threadId ?? '',
    to: d.to,
    subject: d.subject,
    preview: d.body.slice(0, PREVIEW_LIMIT),
    private: privateNow,
  });
  const work = { line: `存了草稿「${subjectForModel}」给 ${d.to[0]}${more} ${draftId}`, privateLine: '存了 1 份草稿' };
  return ok(
    privateNow
      ? `草稿存好了。只说存好了,不要念收件人、主题和内容。${PRIVATE_REASON}。`
      : `草稿存好了:给 ${d.to.join('、')},主题「${subjectForModel}」。告诉用户去 Gmail 里看一下再发。`,
    work
  );
}

export const EMAIL_DRAFT_REPLY_TOOL: AssistantTool = {
  definition: {
    name: 'email_draft_reply',
    description:
      '给一封邮件存一份回复草稿(只存草稿,不会发出)。message_id 来自 email_search。body 是回复正文,不要带引用的原文。reply_all 为 true 时同时回复原邮件的其他收件人。',
    strict: true,
    input_schema: {
      type: 'object',
      properties: {
        message_id: { type: 'string', description: 'email_search 结果里的 id' },
        body: { type: 'string', description: '回复正文' },
        reply_all: { type: 'boolean', description: '是否回复全部' },
      },
      required: ['message_id', 'body', 'reply_all'],
      additionalProperties: false,
    },
  },
  category: 'draft',
  private: true,
  async run(input, ctx) {
    const gate = signedInGate();
    if (gate) return gate;
    const id = str(input.message_id);
    const body = str(input.body);
    if (!id) return fail('缺少 message_id。');
    if (!body) return fail('缺少回复正文 body。');
    try {
      const msg = await gmailApi.getMessage(id, 'metadata');
      const h = readHeaders(msg.payload.headers ?? []);
      const r = replyHeaders(h, useGmailAuth.getState().email ?? '', input.reply_all === true);
      if (r.to.length === 0) return fail('这封是你自己发的,没有可以回复的人');
      return await saveDraft({ ...r, body, threadId: msg.threadId || null, subjectFromMail: true }, ctx);
    } catch (e) {
      const r = gmailErrorResult(e);
      if (r) return r;
      throw e;
    }
  },
};

export const EMAIL_DRAFT_NEW_TOOL: AssistantTool = {
  definition: {
    name: 'email_draft_new',
    description:
      '存一封新邮件草稿(只存草稿,不会发出)。收件人只能是用户这句话里说出的地址,或邮件里出现过的地址。',
    strict: true,
    input_schema: {
      type: 'object',
      properties: {
        to: {
          type: 'array',
          items: { type: 'string' },
          minItems: 1,
          description: '收件人邮箱地址',
        },
        subject: { type: 'string', description: '主题' },
        body: { type: 'string', description: '正文' },
      },
      required: ['to', 'subject', 'body'],
      additionalProperties: false,
    },
  },
  category: 'draft',
  private: true,
  async run(input, ctx) {
    const gate = signedInGate();
    if (gate) return gate;
    const to = Array.isArray(input.to)
      ? input.to.filter((a): a is string => typeof a === 'string' && !!a.trim())
      : [];
    const subject = str(input.subject);
    const body = str(input.body);
    if (to.length === 0) return fail('缺少收件人 to。');
    if (!subject) return fail('缺少主题 subject。');
    if (!body) return fail('缺少正文 body。');
    for (const addr of to) {
      if (!isKnownAddress(addr, ctx.userText))
        return fail(`收件人只能用用户说过的或邮件里出现过的地址:${addr}`);
    }
    try {
      return await saveDraft(
        { to: to.map((a) => a.trim()), cc: [], subject, body, threadId: null },
        ctx
      );
    } catch (e) {
      const r = gmailErrorResult(e);
      if (r) return r;
      throw e;
    }
  },
};

export const EMAIL_TOOLS: AssistantTool[] = [
  EMAIL_SEARCH_TOOL,
  EMAIL_READ_TOOL,
  EMAIL_DRAFT_REPLY_TOOL,
  EMAIL_DRAFT_NEW_TOOL,
];
