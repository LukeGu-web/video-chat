/**
 * Memory extraction for people: which messages are new, the prompt, and the parsed reply.
 */
import { EXTRACT_BEFORE_EXPIRY_MS, EXTRACT_BEFORE_WINDOW } from '../prompt/promptConfig';
import type { ChatMessage } from '../../store/chatStore';
import type { Episode, Fact, UserPreferences } from '../../types/memory';
import type { MemoryOp } from './applyMemoryOps';
import { formatTime, type ObservationEntry } from '../vision/moments/observationLog';
import { displayName, FIELD_LABELS, fieldText, fieldsFor } from './fields';
import { MAX_EXTRACTION_OBSERVATION_LINES, MAX_PROMPT_NOTES, PENDING_PHOTO_GRACE_MS } from './peopleConfig';
import type { FieldKey, Person, PersonNote } from './types';

export type AnalyzedCursor = { messageId: string; timestamp: number } | null;

export interface PeopleExtractionResult {
  ops: MemoryOp[];
  episode: Omit<Episode, 'id'> | null;
  facts: Omit<Fact, 'id' | 'createdAt' | 'updatedAt'>[];
  preferences: Partial<UserPreferences> | null;
}

/** Messages after the cursor; by id when it still exists, otherwise by time */
export function selectUnanalyzed(messages: ChatMessage[], cursor: AnalyzedCursor): ChatMessage[] {
  if (!cursor) return messages;
  const index = messages.findIndex((m) => m.id === cursor.messageId);
  if (index >= 0) return messages.slice(index + 1);
  return messages.filter((m) => m.timestamp > cursor.timestamp);
}

/** True when unanalyzed messages are about to fall out of the chat window (by count or by age) */
export function shouldExtractBeforeExpiry(unanalyzed: ChatMessage[], now: number): boolean {
  if (unanalyzed.length === 0) return false;
  return unanalyzed.length >= EXTRACT_BEFORE_WINDOW || now - unanalyzed[0].timestamp >= EXTRACT_BEFORE_EXPIRY_MS;
}

/**
 * The messages one extraction looks at, oldest first and capped. Without a cursor
 * (first run) only the most recent messages are taken, so old history is not re-read.
 */
export function nextBatch(messages: ChatMessage[], cursor: AnalyzedCursor, max: number): ChatMessage[] {
  if (!cursor) return messages.slice(-max);
  return selectUnanalyzed(messages, cursor).slice(0, max);
}

/**
 * Observation lines ("HH:MM text") newer than `since`, oldest first, plus the newest
 * createdAt included (`since` when there are none). Old photos without a description are skipped; young ones hold back everything after them.
 */
export function pendingObservationLines(
  entries: ObservationEntry[],
  since: number,
  now: number
): { lines: string[]; newest: number } {
  // A young photo still awaiting its description holds the cursor below it, so it is not lost
  const pendingTimes = entries
    .filter((e) => e.kind !== 'event' && e.observation == null && now - e.createdAt < PENDING_PHOTO_GRACE_MS)
    .map((e) => e.createdAt);
  const limit = pendingTimes.length > 0 ? Math.min(...pendingTimes) : Infinity;
  const picked = entries
    .filter((e) => e.createdAt > since && e.createdAt < limit)
    .map((e) => ({ at: e.createdAt, text: e.kind === 'event' ? e.text : e.observation }))
    .filter((e): e is { at: number; text: string } => !!e.text)
    .sort((a, b) => a.at - b.at);
  // Cap to the most recent lines; the cursor still moves to the newest one
  const recent = picked.slice(-MAX_EXTRACTION_OBSERVATION_LINES);
  return {
    lines: recent.map((e) => `${formatTime(e.at)} ${e.text}`),
    newest: picked.length > 0 ? picked[picked.length - 1].at : since,
  };
}

function describePerson(p: Person, notes: PersonNote[]): string {
  const title = p.isMe ? `id=me 主要使用者` : `id=${p.id} ${displayName(p)}`;
  const aliases = p.aliases.length > 0 ? `(别名:${p.aliases.join('、')})` : '';
  const lines = [`${title}${aliases}`];
  fieldsFor(p).forEach((key: FieldKey) => {
    const f = p.fields[key];
    if (!f) return;
    if (f.state === 'declined') lines.push(`  ${key}(${FIELD_LABELS[key]}): [不想说]`);
    else if (f.value !== null) {
      lines.push(`  ${key}(${FIELD_LABELS[key]}): ${fieldText(f.value)}${f.source === 'user' ? ' [用户已确认]' : ''}`);
    }
  });
  notes
    .filter((n) => n.personId === p.id)
    .slice(0, MAX_PROMPT_NOTES)
    .forEach((n) => lines.push(`  笔记: ${n.text}`));
  return lines.join('\n');
}

export function buildPeopleExtractionPrompt(
  messages: ChatMessage[],
  people: Person[],
  notes: PersonNote[],
  now: number,
  observations: string[] = []
): string {
  const conversation = messages
    .filter((m) => m.role !== 'system')
    .map((m) => {
      const speaker = m.role === 'user' ? 'User' : 'LanLan';
      const photo = m.momentId ? ` (这句带了照片 photo=${m.momentId})` : '';
      return `${speaker}: ${m.content}${photo}`;
    })
    .join('\n');
  const known = people.map((p) => describePerson(p, notes)).join('\n');
  const seen =
    observations.length > 0
      ? `

## 这段时间兰兰在镜头里看到的
${observations.join('\n')}
这些是手机自动记下的画面变化。一次性的、琐碎的不要记;只有能说明用户生活的(比如家里的宠物、常来的人、常做的事)才写进笔记或事实。`
      : '';

  return `下面是用户和陪伴角色兰兰(LanLan)的一段对话,以及目前记录的人物资料。请找出对话里关于用户本人和用户身边的人的新信息。

## 目前的人物资料
${known || '(还没有)'}

## 对话
${conversation}${seen}

## 返回格式(只返回 JSON,不要解释,不要 markdown)
{
  "ops": [
    { "op": "set_field", "personId": "me 或已有 id 或本次新建的 tempId", "field": "name|gender|age|birthday|city|occupation|maritalStatus|likes|dislikes|relation", "value": "文字,likes/dislikes 用字符串数组" },
    { "op": "add_person", "tempId": "t1", "name": "称呼,没说名字时用用户对他的叫法(如 老婆、我妈)", "relation": "和用户的关系", "aliases": ["别名"] },
    { "op": "add_alias", "personId": "...", "alias": "..." },
    { "op": "add_note", "personId": "...", "text": "值得长期记住的一句话" },
    { "op": "attach_photo", "personId": "...", "momentId": "photo= 后面的编号" }
  ],
  "episode": null 或 { "timestamp": ${now}, "summary": "100字以内", "topics": [], "userEmotion": "happy|sad|anxious|neutral|excited", "keyEvents": [], "lastWords": "用户最后一句原话" },
  "facts": [ { "category": "goal|event|opinion|preference", "entity": "可选", "content": "...", "tags": [], "importance": "high|normal", "expiresAt": null 或毫秒时间戳 } ],
  "preferences": null 或 { "wantsAdvice": bool, "prefersHumor": bool, "replyLength": "short|medium|long", "formalityLevel": "casual|formal" }
}

## 规则
- 只记用户明确说的或能直接推断的,不要猜。
- 没有重要信息就返回空的 ops、"episode": null、空的 facts;闲聊不需要摘要。
- 已有的人用已有 id。和已有的人关系不同(比如妻子和女儿)就是不同的人,要 add_person 新建,不能加成别名。只有关系一致、又不确定是不是同一个人时,才用 add_alias 给那个人加别名。
- 主要使用者用 personId "me";relation 只用于其他人。
- 标了 [用户已确认] 或 [不想说] 的字段不要改。
- 已有的信息不要重复记。
- 只有这句带了照片、并且这句是在介绍某个人或说某个人来了时,才对那个人 attach_photo。
- 一时的事情(下周考试)放进 facts;关于人的长期信息放进 ops,不要写 category 为 person 的 facts。`;
}

const OP_NAMES = new Set(['set_field', 'add_person', 'add_alias', 'add_note', 'attach_photo']);
const FIELD_KEYS = new Set(Object.keys(FIELD_LABELS));
const isStr = (v: unknown): v is string => typeof v === 'string';

function validOp(raw: unknown): MemoryOp | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const o = raw as Record<string, unknown>;
  if (!isStr(o.op) || !OP_NAMES.has(o.op)) return null;
  switch (o.op) {
    case 'set_field': {
      const valueOk = isStr(o.value) || (Array.isArray(o.value) && o.value.every(isStr));
      if (!isStr(o.personId) || !isStr(o.field) || !FIELD_KEYS.has(o.field) || !valueOk) return null;
      return { op: 'set_field', personId: o.personId, field: o.field as FieldKey, value: o.value as string | string[] };
    }
    case 'add_person':
      if (!isStr(o.tempId) || !isStr(o.name)) return null;
      return {
        op: 'add_person',
        tempId: o.tempId,
        name: o.name,
        ...(isStr(o.relation) ? { relation: o.relation } : {}),
        ...(Array.isArray(o.aliases) ? { aliases: o.aliases.filter(isStr) } : {}),
      };
    case 'add_alias':
      return isStr(o.personId) && isStr(o.alias) ? { op: 'add_alias', personId: o.personId, alias: o.alias } : null;
    case 'add_note':
      return isStr(o.personId) && isStr(o.text) ? { op: 'add_note', personId: o.personId, text: o.text } : null;
    case 'attach_photo':
      return isStr(o.personId) && isStr(o.momentId)
        ? { op: 'attach_photo', personId: o.personId, momentId: o.momentId }
        : null;
  }
  return null;
}

/** Parses the extraction reply; throws when it is not the expected JSON so the cursor stays put */
export function parseExtractionResponse(text: string): PeopleExtractionResult {
  const stripped = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  const parsed = JSON.parse(stripped) as Record<string, unknown>;
  if (typeof parsed !== 'object' || parsed === null || !Array.isArray(parsed.ops)) {
    throw new Error('Invalid extraction response: ops missing');
  }
  const episode =
    typeof parsed.episode === 'object' && parsed.episode !== null && isStr((parsed.episode as Episode).summary)
      ? (parsed.episode as Omit<Episode, 'id'>)
      : null;
  const facts = (Array.isArray(parsed.facts) ? parsed.facts : []).filter(
    (f): f is Omit<Fact, 'id' | 'createdAt' | 'updatedAt'> =>
      typeof f === 'object' && f !== null && isStr((f as Fact).content) && (f as Fact).category !== 'person'
  );
  const preferences =
    typeof parsed.preferences === 'object' && parsed.preferences !== null
      ? (parsed.preferences as Partial<UserPreferences>)
      : null;
  return {
    ops: parsed.ops.map(validOp).filter((op): op is MemoryOp => op !== null),
    episode,
    facts,
    preferences,
  };
}
