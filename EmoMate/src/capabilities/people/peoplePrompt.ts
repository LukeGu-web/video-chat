/**
 * The people part of the system prompt (not cached): the main user, the people
 * around them who came up recently, and what not to ask about.
 */
import { displayName, FIELD_LABELS, fieldText, fieldsFor } from './fields';
import { MAX_PROMPT_NOTES, MAX_PROMPT_PEOPLE } from './peopleConfig';
import { recentPeople } from './recentPeople';
import type { Person, PersonNote } from './types';

const DETAIL_FIELDS = ['relation', 'gender', 'age', 'occupation'] as const;

function declinedLabels(p: Person): string[] {
  const owner = p.isMe ? '用户' : displayName(p);
  return fieldsFor(p)
    .filter((k) => p.fields[k]?.state === 'declined')
    .map((k) => `${owner}的${FIELD_LABELS[k]}`);
}

export function formatPeopleBlock(people: Person[], notes: PersonNote[], now: number): string {
  const sections: string[] = [];
  const me = people.find((p) => p.isMe);

  if (me) {
    const lines = fieldsFor(me)
      .filter((k) => me.fields[k]?.state !== 'declined' && fieldText(me.fields[k]?.value))
      .map((k) => `${FIELD_LABELS[k]}: ${fieldText(me.fields[k]?.value)}`);
    notes
      .filter((n) => n.personId === me.id)
      .slice(0, MAX_PROMPT_NOTES)
      .forEach((n) => lines.push(`笔记: ${n.text}`));
    if (lines.length > 0) sections.push(`# 关于用户\n${lines.join('\n')}`);
  }

  const recent = recentPeople(people, now).slice(0, MAX_PROMPT_PEOPLE);
  if (recent.length > 0) {
    const lines = recent.map((p) => {
      const aliases = p.aliases.length > 0 ? `(${p.aliases.join('、')})` : '';
      const details = DETAIL_FIELDS.map((k) =>
        p.fields[k]?.state === 'declined' ? '' : fieldText(p.fields[k]?.value)
      ).filter(Boolean);
      return `- ${displayName(p)}${aliases}${details.length > 0 ? `— ${details.join(',')}` : ''}`;
    });
    sections.push(`# 用户身边的人\n${lines.join('\n')}`);
  }

  const declined = [...(me ? declinedLabels(me) : []), ...recent.flatMap(declinedLabels)];
  if (declined.length > 0) sections.push(`# 不要问\n${declined.join('、')}`);

  return sections.join('\n\n');
}
