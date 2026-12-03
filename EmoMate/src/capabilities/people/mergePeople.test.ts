import { mergePeople } from './mergePeople';
import { entry, person } from './testPeople';

describe('mergePeople', () => {
  it('keeps target fields and fills empty ones from the source', () => {
    const target = person('a', { name: entry('小雨'), age: entry('25') });
    const source = person('b', { name: entry('雨雨'), age: entry('26'), occupation: entry('护士') });
    const out = mergePeople(target, source, 50);
    expect(out.fields.age?.value).toBe('25');
    expect(out.fields.occupation?.value).toBe('护士');
    expect(out.updatedAt).toBe(50);
  });

  it('a user field in the source wins over an empty target field', () => {
    const target = person('a', { name: entry('小雨'), relation: entry(null) });
    const source = person('b', { relation: entry('妹妹', { source: 'user' }) });
    expect(mergePeople(target, source, 50).fields.relation).toEqual(entry('妹妹', { source: 'user' }));
  });

  it('adds the source name and aliases to the target aliases without duplicates', () => {
    const target = person('a', { name: entry('小雨') }, ['我妹']);
    const source = person('b', { name: entry('雨雨') }, ['我妹', '小雨']);
    expect(mergePeople(target, source, 50).aliases).toEqual(['我妹', '雨雨']);
  });

  it('keeps the target id and the earlier createdAt', () => {
    const target = person('a', {}, [], { createdAt: 10 });
    const source = person('b', {}, [], { createdAt: 5 });
    const out = mergePeople(target, source, 50);
    expect(out.id).toBe('a');
    expect(out.createdAt).toBe(5);
  });
});
