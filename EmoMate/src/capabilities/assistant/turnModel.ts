import { getClaudeModelFor } from '../../constants/ai';

// Words that mark a user utterance as an assistant request (calendar, reminders, edits, email)
const ASSISTANT_PATTERN =
  /日程|日历|提醒|待办|安排|会议|开会|约了?|记一下|帮我记|取消|改到|改成|推到|挪到|提到|提前|推迟|延后|删掉|几点|几号|明天|后天|大后天|下周|下个?星期|周[一二三四五六日天]|星期[一二三四五六日天]|邮件|邮箱|gmail|回信|回邮件|草稿|回复|回他|回她/i;

// A clock time ("11:30", "3点", "三点半"); "一点" is left out because "快一点" is not a time
const TIME_PATTERN = /\d{1,2}\s*[:：]\s*\d{2}|\d{1,2}\s*点|[两三四五六七八九十]点/;

// The same requests in English
const ENGLISH_PATTERN =
  /\b(calendar|schedule|reschedule|meeting|appointment|remind(er)?s?|to-?do|e-?mails?|mail|inbox|drafts?|reply|cancel|tomorrow|tonight|next week|(mon|tues|wednes|thurs|fri|satur|sun)day)\b|\b\d{1,2}(:\d{2})?\s?(am|pm)\b/i;

export const isAssistantUtterance = (text: string): boolean =>
  ASSISTANT_PATTERN.test(text) || TIME_PATTERN.test(text) || ENGLISH_PATTERN.test(text);

// Model id for one reply; every request of that reply uses the same id
export const pickTurnModel = (text: string): string =>
  getClaudeModelFor(isAssistantUtterance(text) ? 'assistant' : 'chat');
