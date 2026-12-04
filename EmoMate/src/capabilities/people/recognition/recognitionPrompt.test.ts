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
    const block = formatRecognitionBlock([f('f1', 'sure', 'p1'), f('f2', 'maybe', 'p2'), f('f3', 'stranger', null)], describePerson);
    expect(block).toContain('# 镜头里现在的人');
    expect(block).toContain('- [f1] 小雨(妹妹):认出来了。可以自然地叫出称呼、接着聊这个人的事。');
    expect(block).toContain('- [f2] 一个人看着像老王(同事),但不确定:可以试探地问一句"是老王吗?",不确定就别叫名字。');
    expect(block).toContain('- [f3] 一个你不认识的人:可以自然地问一句这是谁、和用户什么关系。');
    expect(block).toContain('<seen>编号</seen>');
    expect(block).toContain('[p3].face=f2');
  });

  it('marks a face already talked about so she does not bring it up again', () => {
    const block = formatRecognitionBlock([{ ...f('f1', 'sure', 'p1'), mentioned: true }], describePerson);
    expect(block).toContain('- [f1] 小雨(妹妹):已经提过了,不要再主动提。');
  });

  it('is left out when nobody is in view', () => {
    expect(formatRecognitionBlock([], describePerson)).toBeUndefined();
  });
});
