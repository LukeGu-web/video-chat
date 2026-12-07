import type { ChatMessage } from '../../store/chatStore';
import { CHAT_WINDOW_MAX, SHORT_TERM_MS } from './promptConfig';

/** The chat window: last 30 minutes, at most 10 messages, never starting with an assistant message */
export function selectChatWindow(messages: ChatMessage[], now: number): ChatMessage[] {
  const recent = messages
    .filter((m) => m.role !== 'system' && now - m.timestamp <= SHORT_TERM_MS)
    .slice(-CHAT_WINDOW_MAX);
  let start = 0;
  while (start < recent.length && recent[start].role === 'assistant') start++;
  return recent.slice(start);
}
