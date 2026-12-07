import type { ChatMessage } from '../../store/chatStore';
import { selectChatWindow } from './chatWindow';

const NOW = 1_800_000_000_000;
const msg = (role: 'user' | 'assistant', minutesAgo: number): ChatMessage => ({ id: `${role}${minutesAgo}`, role, content: 'x', timestamp: NOW - minutesAgo * 60_000 });

describe('selectChatWindow', () => {
  it('keeps the last 30 minutes, at most 10', () => {
    const out = selectChatWindow([msg('user', 40), ...Array.from({ length: 12 }, (_, i) => msg(i % 2 ? 'assistant' : 'user', 12 - i))], NOW);
    expect(out).toHaveLength(10);
    expect(out.every((m) => NOW - m.timestamp <= 30 * 60_000)).toBe(true);
  });
  it('never starts with her message', () => {
    expect(selectChatWindow([msg('assistant', 5), msg('user', 1)], NOW).map((m) => m.role)).toEqual(['user']);
  });
});
