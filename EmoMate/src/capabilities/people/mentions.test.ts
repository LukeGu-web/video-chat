import { mentionedPeopleIn } from './mentions';
import type { Person } from './types';

const person = (id: string, name: string, aliases: string[]): Person => ({
  id,
  isMe: false,
  aliases,
  fields: { name: { value: name, source: 'user', state: 'normal', updatedAt: 0 } },
  createdAt: 0,
  updatedAt: 0,
  lastMentionedAt: null,
});

it('finds people by name or alias, not the user, not one-letter names', () => {
  const people = [person('p1', 'Tracy', ['老婆']), person('p2', '王', []), { ...person('me', 'Luke', []), isMe: true }];
  expect(mentionedPeopleIn('老婆今天加班,Luke 在家,王说……', people)).toEqual(['p1']);
});

it('matches names and aliases case-insensitively', () => {
  const people = [person('p1', 'Tracy', ['Honey'])];
  expect(mentionedPeopleIn('tracy 今天加班', people)).toEqual(['p1']);
  expect(mentionedPeopleIn('HONEY called', people)).toEqual(['p1']);
});
