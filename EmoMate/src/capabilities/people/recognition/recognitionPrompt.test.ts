import { formatRecognitionBlock } from './recognitionPrompt';
import type { SessionFace } from './sessionFaces';

const f = (label: string, kind: SessionFace['kind'], personId: string | null): SessionFace => ({
  label,
  kind,
  personId,
  score: 0.5,
  embedding: new Float32Array(),
  cropUri: '',
  seenAt: 0,
});
const describePerson = (id: string) =>
  ({ p1: { name: '小雨', text: '小雨(妹妹)' }, p2: { name: '老王', text: '老王(同事)' } })[id] ?? { name: id, text: id };

describe('formatRecognitionBlock', () => {
  it('has a line per face with what she may do', () => {
    const block = formatRecognitionBlock(
      [
        { ...f('f1', 'sure', 'p1'), presentNow: true },
        { ...f('f2', 'maybe', 'p2'), presentNow: true },
        { ...f('f3', 'stranger', null), presentNow: true },
      ],
      describePerson
    );
    expect(block).toContain('# 镜头里现在的人');
    // The faces are the people in this turn's photo: recognizing them comes before describing the picture
    expect(block).toContain('照片或画面里的人就是下面这些');
    // Claude will not tell who someone is from a face: the identity is given as a known fact
    expect(block).toContain('不需要你看长相判断');
    expect(block).toContain('先认人:用称呼和对方打招呼或说话,不要只描述长相和画面');
    expect(block).toContain('- [f1] 小雨(妹妹):现在就在画面里,认出来了。用称呼回应用户这句话。');
    expect(block).toContain('- [f2] 画面里有一个人看着像老王(同事),但不确定:可以试探地问一句"是老王吗?",不确定就别叫名字。');
    expect(block).toContain('- [f3] 画面里有一个你不认识的人:这不是之前聊过的任何人,不要用聊天记录里出现过的名字叫他;可以自然地问一句这是谁、和用户什么关系。');
    expect(block).toContain('<seen>编号</seen>');
    expect(block).toContain('[p3].face=f2');
  });

  it('marks a face already talked about so she does not bring it up again', () => {
    const block = formatRecognitionBlock([{ ...f('f1', 'sure', 'p1'), mentioned: true }], describePerson);
    expect(block).toContain('- [f1] 小雨(妹妹):刚才在,已经提过了,不要再主动提;用户问到这个人时照常回答,可以叫称呼。');
  });

  it('lists people no longer in view under 刚才见过的人, not as present', () => {
    const block = formatRecognitionBlock([f('f1', 'sure', 'p1'), f('f2', 'maybe', 'p2'), f('f3', 'stranger', null)], describePerson)!;
    expect(block).not.toContain('# 镜头里现在的人');
    expect(block).toContain('# 刚才见过的人');
    expect(block).toContain('- [f1] 小雨(妹妹):刚才在,认出来了。可以自然地提起这个人。');
    expect(block).toContain('- [f2] 刚才有一个人看着像老王(同事),但不确定:用户问起时可以试探地问一句"是老王吗?",不确定就别叫名字。');
    expect(block).toContain('- [f3] 一个你不认识的人,刚才在:这不是之前聊过的任何人,不要用聊天记录里出现过的名字叫他;用户问起时可以问一句这是谁、和用户什么关系。');
    // Tag rules stay so the user can still correct a face by its label
    expect(block).toContain('<seen>编号</seen>');
    expect(block).toContain('[p3].face=f2');
  });

  it('puts present people first and recent people in their own section', () => {
    const block = formatRecognitionBlock([f('f1', 'sure', 'p1'), { ...f('f2', 'sure', 'p2'), presentNow: true }], describePerson)!;
    const now = block.indexOf('# 镜头里现在的人');
    const recent = block.indexOf('# 刚才见过的人');
    expect(now).toBeGreaterThanOrEqual(0);
    expect(recent).toBeGreaterThan(now);
    expect(block.indexOf('[f2]')).toBeLessThan(recent);
    expect(block.indexOf('[f1]')).toBeGreaterThan(recent);
    expect(block.match(/<seen>编号<\/seen>/g)).toHaveLength(1);
  });

  it('is left out when nobody is in view', () => {
    expect(formatRecognitionBlock([], describePerson)).toBeUndefined();
  });

  it('names the people in view right now even when already talked about', () => {
    const block = formatRecognitionBlock(
      [
        { ...f('f1', 'sure', 'p1'), mentioned: true, presentNow: true },
        { ...f('f2', 'maybe', 'p2'), presentNow: true },
        { ...f('f3', 'stranger', null), presentNow: true },
      ],
      describePerson
    )!;
    expect(block).toContain('- [f1] 小雨(妹妹):现在就在画面里,认出来了。用称呼回应用户这句话。');
    expect(block).not.toContain('不要再主动提');
    expect(block).toContain('- [f2] 画面里有一个人看着像老王(同事),但不确定:可以试探地问一句"是老王吗?"');
    expect(block).toContain('- [f3] 画面里有一个你不认识的人:这不是之前聊过的任何人,不要用聊天记录里出现过的名字叫他;可以自然地问一句这是谁、和用户什么关系。');
  });

  it('present recognized face shows its emotion', () => {
    const block = formatRecognitionBlock(
      [
        { ...f('f1', 'sure', 'p1'), presentNow: true, emotion: 'joy' },
        { ...f('f2', 'stranger', null), presentNow: true, emotion: 'neutral' },
      ],
      describePerson
    )!;
    const lines = block.split('\n');
    expect(lines.find((l) => l.startsWith('- [f1]'))).toContain('看起来开心');
    // Neutral adds nothing
    expect(lines.find((l) => l.startsWith('- [f2]'))).not.toContain('看起来');
  });

  it('sadness of a present face is worded softly', () => {
    const block = formatRecognitionBlock([{ ...f('f1', 'sure', 'p1'), presentNow: true, emotion: 'sadness' }], describePerson)!;
    expect(block).toContain(',看起来好像有点难过');
  });
});
