/**
 * The "who is in view" block of the system prompt (not cached).
 * Copy follows docs/superpowers/specs/2026-12-04-face-recognition-design.md.
 */
import type { SessionFace } from './sessionFaces';

export function formatRecognitionBlock(
  faces: (SessionFace & { mentioned?: boolean })[],
  describe: (personId: string) => { name: string; text: string }
): string | undefined {
  if (faces.length === 0) return undefined;
  const lines = faces.map((f) => {
    if (f.mentioned) {
      const who = f.kind === 'sure' && f.personId ? describe(f.personId).text : '这个人';
      return `- [${f.label}] ${who}:已经提过了,不要再主动提。`;
    }
    if (f.kind === 'stranger' || !f.personId) {
      return `- [${f.label}] 一个你不认识的人:可以自然地问一句这是谁、和用户什么关系。`;
    }
    const { name, text } = describe(f.personId);
    return f.kind === 'sure'
      ? `- [${f.label}] ${text}:认出来了。可以自然地叫出称呼、接着聊这个人的事。`
      : `- [${f.label}] 一个人看着像${text},但不确定:可以试探地问一句"是${name}吗?",不确定就别叫名字。`;
  });
  return `# 镜头里现在的人
${lines.join('\n')}
每个人这次聊天只提一次。提到或问了谁,在回复最后写 <seen>编号</seen>,这一行不会被读出来。
用户告诉你某个编号的人是谁时(确认、纠正或介绍),在 <profile> 里给那个人加 .face=编号,例如 [p3].face=f2 或 new.face=f3。`;
}
