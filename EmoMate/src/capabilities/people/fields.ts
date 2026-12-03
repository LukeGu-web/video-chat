import type { FieldKey, Person } from './types';

export const ME_FIELDS: FieldKey[] = [
  'name',
  'gender',
  'age',
  'birthday',
  'city',
  'occupation',
  'maritalStatus',
  'likes',
  'dislikes',
];

export const OTHER_FIELDS: FieldKey[] = ['name', 'relation', 'gender', 'age', 'occupation'];

export const LIST_FIELDS: FieldKey[] = ['likes', 'dislikes'];

export const FIELD_LABELS: Record<FieldKey, string> = {
  name: '称呼',
  gender: '性别',
  age: '年龄',
  birthday: '生日',
  city: '所在城市',
  occupation: '职业',
  maritalStatus: '婚姻状况',
  likes: '喜欢的',
  dislikes: '不喜欢的',
  relation: '关系',
};

export function fieldsFor(person: Person): FieldKey[] {
  return person.isMe ? ME_FIELDS : OTHER_FIELDS;
}

/** Text form of a field value; lists are joined with a Chinese comma */
export function fieldText(value: string | string[] | null | undefined): string {
  if (value == null) return '';
  return Array.isArray(value) ? value.join('、') : value;
}

export function displayName(person: Person): string {
  const name = fieldText(person.fields.name?.value).trim();
  if (name) return name;
  return person.aliases[0] ?? '未命名';
}
