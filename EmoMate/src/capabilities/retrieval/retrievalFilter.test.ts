import type { ChatMessage } from '../../store/chatStore';
import { SHORT_TERM_MS } from '../prompt/promptConfig';
import { filterRetrievable, isPictureDescription } from './retrievalFilter';

const NOW = 10_000_000_000;
const OLD = NOW - SHORT_TERM_MS - 60_000;

function msg(id: string, role: 'user' | 'assistant', content: string, extra: Partial<ChatMessage> = {}): ChatMessage {
  return { id, role, content, timestamp: OLD, ...extra };
}

describe('filterRetrievable', () => {
  it('drops every message inside the current chat window, including the current question', () => {
    const history = [
      msg('a', 'user', '我养了猫'),
      msg('b', 'assistant', '好可爱', { timestamp: NOW - SHORT_TERM_MS + 1000 }),
      msg('c', 'user', '他的衣服好看吗', { timestamp: NOW }),
    ];
    expect(filterRetrievable(history, NOW).map((m) => m.id)).toEqual(['a']);
  });

  it('drops assistant replies marked sawPicture', () => {
    const history = [msg('a', 'user', '你好'), msg('b', 'assistant', '聊聊天吧', { sawPicture: true })];
    expect(filterRetrievable(history, NOW).map((m) => m.id)).toEqual(['a']);
  });

  it('drops old assistant replies after a user message with a momentId', () => {
    const history = [
      msg('a', 'user', '你看看', { momentId: 'm1' }),
      msg('b', 'assistant', '是一只猫'),
      msg('c', 'user', '再说说猫'),
      msg('d', 'assistant', '猫很可爱'),
    ];
    expect(filterRetrievable(history, NOW).map((m) => m.id)).toEqual(['a', 'c', 'd']);
  });

  it('drops old assistant replies that mention 画面 or start with 我看看', () => {
    const history = [
      msg('a', 'assistant', '画面里是一位戴眼镜的女生'),
      msg('b', 'assistant', '我看看~诶'),
      msg('c', 'assistant', '今天天气不错'),
      msg('d', 'user', '画面里有什么'),
    ];
    expect(filterRetrievable(history, NOW).map((m) => m.id)).toEqual(['c', 'd']);
  });

  it('isPictureDescription never flags user messages or ordinary replies', () => {
    expect(isPictureDescription(msg('a', 'user', '我看看画面'), undefined)).toBe(false);
    expect(isPictureDescription(msg('b', 'assistant', '好呀'), msg('a', 'user', '嗨'))).toBe(false);
  });
});
