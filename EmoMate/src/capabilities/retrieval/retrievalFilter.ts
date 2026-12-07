import type { ChatMessage } from '../../store/chatStore';
import { SHORT_TERM_MS } from '../prompt/promptConfig';

/**
 * True for an assistant reply that described a picture. Such text goes stale at once:
 * the picture is gone, so bringing it back as "past conversation" misleads the model.
 * Messages stored before `sawPicture` existed are recognized by their shape.
 */
export function isPictureDescription(message: ChatMessage, previous: ChatMessage | undefined): boolean {
  if (message.role !== 'assistant') return false;
  if (message.sawPicture) return true;
  if (previous?.role === 'user' && previous.momentId) return true;
  return message.content.includes('画面') || message.content.startsWith('我看看');
}

/**
 * Messages RAG may bring back: nothing from the current chat window (already sent as
 * chat history, including the current question) and no old picture descriptions.
 */
export function filterRetrievable(messages: ChatMessage[], now: number): ChatMessage[] {
  return messages.filter(
    (message, index) =>
      now - message.timestamp > SHORT_TERM_MS && !isPictureDescription(message, messages[index - 1])
  );
}
