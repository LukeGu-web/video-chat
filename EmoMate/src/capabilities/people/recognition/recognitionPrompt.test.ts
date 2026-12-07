import { formatPresentPeople, formatRecentPeople } from './recognitionPrompt';
import type { SessionFace } from './sessionFaces';

const f = (label: string, kind: SessionFace['kind'], personId: string | null): SessionFace => ({
  label,
  kind,
  personId,
  score: 0.5,
  embedding: new Float32Array(),
  cropUri: '',
  seenAt: 0,
  lastInViewAt: 0,
  refreshedAt: 0,
});
const describePerson = (id: string) =>
  ({ p1: { name: '小雨', text: '小雨(妹妹)' }, p2: { name: '老王', text: '老王(同事)' } })[id] ?? { name: id, text: id };

const present = (x: SessionFace, extra: object = {}) => ({ ...x, presentNow: true, ...extra });

describe('formatPresentPeople', () => {
  it('present lines carry no section heading and no tag rules', () => {
    const lines = formatPresentPeople([{ ...f('f1', 'sure', 'p1'), presentNow: true }], describePerson)!;
    expect(lines).toBe('- [f1] 小雨(妹妹):现在就在画面里,认出来了。用称呼回应用户这句话。');
  });

  it('has a line per face, maybe and stranger included', () => {
    const lines = formatPresentPeople(
      [present(f('f2', 'maybe', 'p2')), present(f('f3', 'stranger', null))],
      describePerson
    )!;
    expect(lines).toContain('- [f2] 画面里有一个人看着像老王(同事),但不确定:可以试探地问一句"是老王吗?",不确定就别叫名字。');
    expect(lines).toContain('- [f3] 画面里有一个你不认识的人:这不是之前聊过的任何人,不要用聊天记录里出现过的名字叫他;可以自然地问一句这是谁、和用户什么关系。');
  });

  it('names a present person even when already talked about', () => {
    const lines = formatPresentPeople([present(f('f1', 'sure', 'p1'), { mentioned: true })], describePerson)!;
    expect(lines).toContain('现在就在画面里,认出来了');
    expect(lines).not.toContain('不要再主动提');
  });

  it('shows emotion of a present face, neutral says nothing, sadness is soft', () => {
    const lines = formatPresentPeople(
      [present(f('f1', 'sure', 'p1'), { emotion: 'joy' }), present(f('f2', 'stranger', null), { emotion: 'neutral' }), present(f('f3', 'sure', 'p2'), { emotion: 'sadness' })],
      describePerson
    )!.split('\n');
    expect(lines[0]).toContain('看起来开心');
    expect(lines[1]).not.toContain('看起来');
    expect(lines[2]).toContain(',看起来好像有点难过');
  });

  it('is undefined without present faces', () => {
    expect(formatPresentPeople([f('f1', 'sure', 'p1')], describePerson)).toBeUndefined();
    expect(formatPresentPeople([], describePerson)).toBeUndefined();
  });
});

describe('formatRecentPeople', () => {
  it('recent lines say how long ago and whether they were talked about', () => {
    const now = 20 * 60_000;
    const face = { ...f('f1', 'sure', 'p1'), lastInViewAt: 0, refreshedAt: 15 * 60_000 };
    expect(formatRecentPeople([face], describePerson, now)).toBe('- [f1] 小雨(妹妹):20 分钟前在画面里,你们刚才还聊到过,认出来了。可以自然地提起这个人。');
    const fresh = { ...f('f2', 'stranger', null), lastInViewAt: now - 30_000, refreshedAt: now - 30_000 };
    expect(formatRecentPeople([fresh], describePerson, now)).toContain('一个你不认识的人,刚才在画面里:这不是之前聊过的任何人');
  });

  it('marks a face already talked about so she does not bring it up again', () => {
    const now = 120_000;
    const face = { ...f('f1', 'sure', 'p1'), mentioned: true, lastInViewAt: 0, refreshedAt: 0 };
    expect(formatRecentPeople([face], describePerson, now)).toBe(
      '- [f1] 小雨(妹妹):2 分钟前在画面里,已经提过了,不要再主动提;用户问到这个人时照常回答,可以叫称呼。'
    );
  });

  it('maybe line', () => {
    const now = 120_000;
    expect(formatRecentPeople([f('f2', 'maybe', 'p2')], describePerson, now)).toBe(
      '- [f2] 2 分钟前有一个人看着像老王(同事),但不确定:用户问起时可以试探地问一句"是老王吗?",不确定就别叫名字。'
    );
  });

  it('skips present faces and is undefined without recent ones', () => {
    expect(formatRecentPeople([present(f('f1', 'sure', 'p1'))], describePerson, 0)).toBeUndefined();
    expect(formatRecentPeople([], describePerson, 0)).toBeUndefined();
  });
});
