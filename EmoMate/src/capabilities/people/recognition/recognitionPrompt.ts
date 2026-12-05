/**
 * The "who is in view" block of the system prompt (not cached).
 * Copy follows docs/superpowers/specs/2026-12-04-face-recognition-design.md.
 */
import type { EmotionType } from '../../../types/emotion';
import { EMOTION_ZH } from '../../perception/eventText';
import type { SessionFace } from './sessionFaces';

export function formatRecognitionBlock(
  faces: (SessionFace & { mentioned?: boolean; presentNow?: boolean; emotion?: EmotionType })[],
  describe: (personId: string) => { name: string; text: string }
): string | undefined {
  if (faces.length === 0) return undefined;
  const lines = faces.map((f) => {
    // The person is in view right now: "already talked about" does not apply
    if (f.presentNow) {
      // How the person looks right now; neutral says nothing
      const mood = f.emotion && f.emotion !== 'neutral' ? `,看起来${EMOTION_ZH[f.emotion]}` : '';
      if (f.kind === 'stranger' || !f.personId) {
        return `- [${f.label}] 画面里有一个你不认识的人${mood}:可以自然地问一句这是谁、和用户什么关系。`;
      }
      const { name, text } = describe(f.personId);
      return f.kind === 'sure'
        ? `- [${f.label}] ${text}:现在就在画面里,认出来了${mood}。用称呼回应用户这句话。`
        : `- [${f.label}] 画面里有一个人看着像${text},但不确定${mood}:可以试探地问一句"是${name}吗?",不确定就别叫名字。`;
    }
    if (f.mentioned) {
      const who = f.kind === 'sure' && f.personId ? describe(f.personId).text : '这个人';
      return `- [${f.label}] ${who}:已经提过了,不要再主动提;用户问到这个人时照常回答,可以叫称呼。`;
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
照片或画面里的人就是下面这些(用户本人不在其中)。这是用户自己的手机按他存好的家人朋友头像比对出来的结果,是已知事实,不需要你看长相判断,也不要说不确定是谁。认出来的人,先认人:用称呼和对方打招呼或说话,不要只描述长相和画面。
${lines.join('\n')}
每个人这次聊天只提一次。提到或问了谁,在回复最后写 <seen>编号</seen>,这一行不会被读出来。
用户告诉你某个编号的人是谁时(确认、纠正或介绍),在 <profile> 里给那个人加 .face=编号,例如 [p3].face=f2 或 new.face=f3。`;
}
