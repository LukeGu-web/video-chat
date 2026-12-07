jest.mock('../../store/memoryDatabase', () => ({
  getRecentEpisodes: jest.fn(),
  getActiveFacts: jest.fn(() => []),
}));

import { getRecentEpisodes } from '../../store/memoryDatabase';
import { buildMemoryContext } from './buildMemoryContext';

const profile = {} as any;
const prefs = { wantsAdvice: true, prefersHumor: false, replyLength: 'medium', sensitiveTopics: [] } as any;

describe('buildMemoryContext', () => {
  it('uses Chinese ## headings and calendar-day times', () => {
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    yesterday.setHours(23, 30, 0, 0);
    const old = new Date();
    old.setDate(old.getDate() - 3);
    (getRecentEpisodes as jest.Mock).mockReturnValue([
      { timestamp: yesterday.getTime(), summary: '聊了猫', lastWords: null },
      { timestamp: old.getTime(), summary: '聊了工作', lastWords: null },
    ]);
    const { memoryBlock } = buildMemoryContext(profile, prefs);
    expect(memoryBlock).toContain('## 以前的对话');
    expect(memoryBlock).toContain('[昨天] 聊了猫');
    expect(memoryBlock).toContain('[3天前] 聊了工作');
  });
});
