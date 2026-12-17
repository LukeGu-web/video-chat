import type { Person, FieldEntry } from '../../people/types';
import { ASR_BRANDS } from '../../../constants/asrVocabulary';
import { buildWhisperPrompt, promptNames, whisperLanguage } from './prompt';

const nameField = (value: string | null, state: FieldEntry['state'] = 'normal'): FieldEntry => ({
  value,
  source: 'ai',
  state,
  updatedAt: 0,
});

const person = (
  id: string,
  name: string | null,
  opts: { isMe?: boolean; updatedAt?: number; lastMentionedAt?: number | null; declined?: boolean } = {},
): Person => ({
  id,
  isMe: opts.isMe ?? false,
  aliases: [],
  fields: { name: nameField(name, opts.declined ? 'declined' : 'normal') },
  createdAt: 0,
  updatedAt: opts.updatedAt ?? 0,
  lastMentionedAt: opts.lastMentionedAt ?? null,
});

describe('promptNames', () => {
  it('puts the main user first, then others by recency', () => {
    const people = [
      person('a', 'Tracy', { updatedAt: 100 }),
      person('b', 'Michael', { updatedAt: 50, lastMentionedAt: 300 }),
      person('me', 'Luke', { isMe: true, updatedAt: 1 }),
    ];
    expect(promptNames(people, 10)).toEqual(['Luke', 'Michael', 'Tracy']);
  });

  it('skips declined and empty names and dedupes', () => {
    const people = [
      person('a', 'Tracy', { declined: true }),
      person('b', '  '),
      person('c', null),
      person('d', 'Anna', { updatedAt: 5 }),
      person('e', 'Anna', { updatedAt: 4 }),
    ];
    expect(promptNames(people, 10)).toEqual(['Anna']);
  });

  it('keeps at most max names', () => {
    const people = Array.from({ length: 12 }, (_, i) => person(`p${i}`, `P${i}`, { updatedAt: i }));
    expect(promptNames(people, 10)).toHaveLength(10);
  });
});

describe('buildWhisperPrompt', () => {
  const three = [
    person('me', 'Luke', { isMe: true }),
    person('t', 'Tracy', { updatedAt: 2 }),
    person('m', 'Michael', { updatedAt: 1 }),
  ];

  it('builds the natural Chinese sentence', () => {
    expect(buildWhisperPrompt(three, ['GitHub', 'Claude', 'Slack'], 'zh')).toBe(
      '我和 Luke、Tracy、Michael 聊天时常说到 GitHub、Claude 和 Slack。',
    );
  });

  it('drops the names part without people', () => {
    expect(buildWhisperPrompt([], ['GitHub', 'Claude', 'Slack'], 'zh')).toBe('聊天时常说到 GitHub、Claude 和 Slack。');
  });

  it('uses at most 10 brands', () => {
    const p = buildWhisperPrompt([], ASR_BRANDS, 'zh');
    expect(p).toContain('YouTube');
    expect(p).not.toContain('iPhone');
  });

  it('builds the English sentence', () => {
    expect(buildWhisperPrompt(three, ['GitHub', 'Claude', 'Slack'], 'en')).toBe(
      'I often talk with Luke, Tracy, Michael about GitHub, Claude and Slack.',
    );
    expect(buildWhisperPrompt([], ['GitHub', 'Claude'], 'en')).toBe('I often talk about GitHub and Claude.');
  });
});

describe('whisperLanguage', () => {
  it('follows the last user message', () => {
    expect(whisperLanguage(null)).toBe('zh');
    expect(whisperLanguage('what is this')).toBe('en');
    expect(whisperLanguage('用 GitHub 看看')).toBe('zh');
  });
});
