/**
 * The people part of the system prompt (not cached): the main user, the people
 * around them who came up recently, and what not to ask about.
 */
import { displayName, FIELD_LABELS, fieldText, fieldsFor, ME_FIELDS, OTHER_FIELDS } from './fields';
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
    if (lines.length > 0) sections.push(`## 关于用户\n${lines.join('\n')}`);
  }

  const recent = recentPeople(people, now).slice(0, MAX_PROMPT_PEOPLE);
  if (recent.length > 0) {
    const lines = recent.map((p) => {
      const aliases = p.aliases.length > 0 ? `(${p.aliases.join('、')})` : '';
      const details = DETAIL_FIELDS.map((k) =>
        p.fields[k]?.state === 'declined' ? '' : fieldText(p.fields[k]?.value)
      ).filter(Boolean);
      return `- ${displayName(p)}${aliases}[${p.id}]${details.length > 0 ? `— ${details.join(',')}` : ''}`;
    });
    sections.push(`## 用户身边的人\n${lines.join('\n')}`);
  }

  const declined = [...(me ? declinedLabels(me) : []), ...recent.flatMap(declinedLabels)];
  if (declined.length > 0) sections.push(`## 不要问\n${declined.join('、')}`);

  return sections.join('\n\n');
}

/** Fixed rules for the <profile> tag; part of the reply format in the fixed (cached) block */
export function buildProfileTagRules(): string {
  const meKeys = ME_FIELDS.map((k) => `me.${k}(${FIELD_LABELS[k]})`).join('、');
  const otherKeys = OTHER_FIELDS.filter((k) => k !== 'name')
    .map((k) => `${k}(${FIELD_LABELS[k]})`)
    .join('、');
  return `只记用户这句话里明确说出的资料,不猜,不记你自己的事。用户这句话里提到了下面的资料时,在回复最后另起一行写 <profile>编号=值</profile>,多条用分号隔开,这一行不会被读出来;没有就不写。
用户自己:${meKeys}
用户身边的人用"[id].字段",字段:${otherKeys}(id 见"用户身边的人"里的方括号)
喜欢的、不喜欢的用 += 追加一项,例如 <profile>me.name=Luke; me.likes+=猫</profile>
用户介绍了一个"用户身边的人"里还没有的人时,用 new 新建,例如 <profile>new.name=老婆; new.relation=妻子</profile>;没说名字时 name 写用户对他的叫法。同时介绍两个人用 new 和 new2。
这句带了照片,并且照片里是用户正在介绍的人或说"来了"的人时,给这个人加一条 .photo=1,例如 new.photo=1 或 [id].photo=1;一次只标一个人,不标用户自己。`;
}
