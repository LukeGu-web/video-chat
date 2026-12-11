import { getClaudeModelFor } from '../../constants/ai';

// Words that mark a user utterance as an assistant request (calendar, reminders, edits)
const ASSISTANT_PATTERN =
  /日程|日历|提醒|待办|安排|会议|开会|约了?|记一下|帮我记|取消|改到|推到|挪到|几点|明天|后天|大后天|下周|下个?星期|周[一二三四五六日天]|星期[一二三四五六日天]|邮件|邮箱|gmail|回信|回邮件|草稿|回复|回他|回她/i;

export const isAssistantUtterance = (text: string): boolean => ASSISTANT_PATTERN.test(text);

// Model id for one reply; every request of that reply uses the same id
export const pickTurnModel = (text: string): string =>
  getClaudeModelFor(isAssistantUtterance(text) ? 'assistant' : 'chat');
