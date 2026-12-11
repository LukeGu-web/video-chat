// Pure MIME / encoding helpers for the Gmail tools.
// No Buffer / TextEncoder / TextDecoder: they are not reliable in Hermes.

export type GmailPayload = {
  mimeType: string;
  body?: { data?: string };
  parts?: GmailPayload[];
  headers?: { name: string; value: string }[];
};

export interface GmailHeaders {
  from: string;
  to: string;
  cc: string;
  replyTo: string;
  subject: string;
  date: string;
  messageId: string;
  references: string;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function utf8Bytes(text: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < text.length; i++) {
    let cp = text.charCodeAt(i);
    if (cp >= 0xd800 && cp <= 0xdbff && i + 1 < text.length) {
      const lo = text.charCodeAt(i + 1);
      if (lo >= 0xdc00 && lo <= 0xdfff) {
        cp = 0x10000 + ((cp - 0xd800) << 10) + (lo - 0xdc00);
        i++;
      }
    }
    // Lone surrogates become U+FFFD
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    if (cp < 0x80) out.push(cp);
    else if (cp < 0x800) out.push(0xc0 | (cp >> 6), 0x80 | (cp & 63));
    else if (cp < 0x10000) out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
    else out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
  }
  return out;
}

function utf8Decode(bytes: number[]): string {
  let out = '';
  let i = 0;
  while (i < bytes.length) {
    const b = bytes[i];
    let cp = 0xfffd;
    let len = 1;
    if (b < 0x80) cp = b;
    else if (b >= 0xc2 && b < 0xe0) len = 2;
    else if (b >= 0xe0 && b < 0xf0) len = 3;
    else if (b >= 0xf0 && b < 0xf5) len = 4;
    if (len > 1) {
      let valid = i + len <= bytes.length;
      let v = len === 2 ? b & 0x1f : len === 3 ? b & 0x0f : b & 0x07;
      for (let k = 1; valid && k < len; k++) {
        const c = bytes[i + k];
        if ((c & 0xc0) !== 0x80) valid = false;
        else v = (v << 6) | (c & 63);
      }
      if (valid) cp = v;
      else len = 1;
    }
    if (cp > 0x10ffff) cp = 0xfffd;
    out += cp >= 0x10000
      ? String.fromCharCode(0xd800 + ((cp - 0x10000) >> 10), 0xdc00 + ((cp - 0x10000) & 0x3ff))
      : String.fromCharCode(cp);
    i += len;
  }
  return out;
}

function base64Encode(bytes: number[]): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : -1;
    const c = i + 2 < bytes.length ? bytes[i + 2] : -1;
    out += B64[a >> 2];
    out += B64[((a & 3) << 4) | (b < 0 ? 0 : b >> 4)];
    out += b < 0 ? '=' : B64[((b & 15) << 2) | (c < 0 ? 0 : c >> 6)];
    out += c < 0 ? '=' : B64[c & 63];
  }
  return out;
}

function base64Decode(data: string): number[] {
  const clean = data.replace(/-/g, '+').replace(/_/g, '/').replace(/[^A-Za-z0-9+/]/g, '');
  const out: number[] = [];
  let acc = 0;
  let bits = 0;
  for (let i = 0; i < clean.length; i++) {
    acc = (acc << 6) | B64.indexOf(clean[i]);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((acc >> bits) & 0xff);
      acc &= (1 << bits) - 1;
    }
  }
  return out;
}

export function encodeBase64Url(text: string): string {
  return base64Encode(utf8Bytes(text)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeBase64Url(data: string): string {
  return utf8Decode(base64Decode(data));
}

export function encodeHeaderWord(text: string): string {
  // eslint-disable-next-line no-control-regex
  if (/^[\x00-\x7f]*$/.test(text)) return text;
  // Each encoded-word is at most 75 chars: 12 of overhead + 60 base64 chars = 45 bytes.
  const words: string[] = [];
  let chunk: number[] = [];
  for (const ch of Array.from(text)) {
    const bytes = utf8Bytes(ch);
    if (chunk.length + bytes.length > 45) {
      words.push(`=?UTF-8?B?${base64Encode(chunk)}?=`);
      chunk = [];
    }
    chunk.push(...bytes);
  }
  if (chunk.length > 0) words.push(`=?UTF-8?B?${base64Encode(chunk)}?=`);
  return words.join('\r\n ');
}

export function readHeaders(headers: { name: string; value: string }[]): GmailHeaders {
  const get = (name: string): string =>
    headers.find((h) => h.name.toLowerCase() === name)?.value ?? '';
  return {
    from: get('from'),
    to: get('to'),
    cc: get('cc'),
    replyTo: get('reply-to'),
    subject: get('subject'),
    date: get('date'),
    messageId: get('message-id'),
    references: get('references'),
  };
}

const EMAIL_RE_SOURCE = "[a-z0-9._%+'-]+@[a-z0-9-]+(?:\\.[a-z0-9-]+)+";

/** Strict addr-spec matches in lowercased text; anything else (sender-controlled prose) is dropped. */
export function extractEmails(text: string): string[] {
  return text.toLowerCase().match(new RegExp(EMAIL_RE_SOURCE, 'g')) ?? [];
}

export function parseAddresses(list: string): string[] {
  const out: string[] = [];
  for (const part of list.split(',')) {
    const angle = part.match(/<([^<>]+)>/);
    // A bracketed address is one address; an unbracketed part may hold prose around it
    const found = extractEmails(angle ? angle[1] : part);
    if (angle) {
      if (found.length > 0) out.push(found[0]);
    } else {
      out.push(...found);
    }
  }
  return out;
}

export function replyHeaders(
  original: GmailHeaders,
  selfEmail: string,
  replyAll: boolean,
): { to: string[]; cc: string[]; subject: string; inReplyTo: string; references: string } {
  const self = selfEmail.trim().toLowerCase();
  const seen = new Set<string>([self]);
  const take = (list: string[]): string[] => {
    const res: string[] = [];
    for (const a of list) {
      if (!seen.has(a)) {
        seen.add(a);
        res.push(a);
      }
    }
    return res;
  };
  const to = take(parseAddresses(original.replyTo || original.from));
  const cc = replyAll ? take([...parseAddresses(original.to), ...parseAddresses(original.cc)]) : [];
  const subject = /^\s*re:/i.test(original.subject) ? original.subject : `Re: ${original.subject}`;
  return {
    to,
    cc,
    subject,
    inReplyTo: original.messageId,
    references: `${original.references} ${original.messageId}`.trim(),
  };
}

export function buildRawMessage(m: {
  to: string[];
  cc: string[];
  subject: string;
  body: string;
  inReplyTo?: string;
  references?: string;
}): string {
  // Header values must never contain CR/LF (header injection)
  const clean = (v: string): string => v.replace(/[\r\n]+/g, ' ');
  const to = m.to.map(clean);
  const cc = m.cc.map(clean);
  const lines: string[] = [`To: ${to.join(', ')}`];
  if (cc.length > 0) lines.push(`Cc: ${cc.join(', ')}`);
  lines.push(`Subject: ${encodeHeaderWord(clean(m.subject))}`);
  if (m.inReplyTo) lines.push(`In-Reply-To: ${clean(m.inReplyTo)}`);
  if (m.references) lines.push(`References: ${clean(m.references)}`);
  lines.push(
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
  );
  const b64 = base64Encode(utf8Bytes(m.body));
  const bodyLines: string[] = [];
  for (let i = 0; i < b64.length; i += 76) bodyLines.push(b64.slice(i, i + 76));
  return encodeBase64Url(`${lines.join('\r\n')}\r\n\r\n${bodyLines.join('\r\n')}`);
}

function findPart(p: GmailPayload, type: string): GmailPayload | undefined {
  if (p.mimeType === type && p.body?.data) return p;
  for (const child of p.parts ?? []) {
    const hit = findPart(child, type);
    if (hit) return hit;
  }
  return undefined;
}

function htmlToText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function extractBodyText(payload: GmailPayload): string {
  const plain = findPart(payload, 'text/plain');
  if (plain) return decodeBase64Url(plain.body!.data!);
  const html = findPart(payload, 'text/html');
  if (html) return htmlToText(decodeBase64Url(html.body!.data!));
  return '';
}

export function wrapEmail(text: string): string {
  const safe = text.replace(/<(\/?email)/gi, '＜$1');
  return `<email>\n${safe}\n</email>`;
}

export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  let end = max;
  // Do not leave a lone high surrogate at the cut
  if (end > 0) {
    const last = text.charCodeAt(end - 1);
    if (last >= 0xd800 && last <= 0xdbff) end -= 1;
  }
  return `${text.slice(0, end)}…(后面省略了)`;
}
