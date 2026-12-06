/**
 * The "who is in view" block of the system prompt (not cached).
 * Copy follows docs/superpowers/specs/2026-12-04-face-recognition-design.md.
 */
import type { EmotionType } from '../../../types/emotion';
import { moodPhrase } from '../../perception/eventText';
import type { SessionFace } from './sessionFaces';

// A stranger is told apart from people in the chat history, or she names them after someone talked about
const NOT_SOMEONE_KNOWN = '这不是之前聊过的任何人,不要用聊天记录里出现过的名字叫他;';

type BlockFace = SessionFace & { mentioned?: boolean; presentNow?: boolean; emotion?: EmotionType };
type Describe = (personId: string) => { name: string; text: string };

/** A face the tracker sees right now: "already talked about" does not apply */
function presentLine(f: BlockFace, describe: Describe): string {
  // How the person looks right now; neutral says nothing
  const mood = f.emotion && f.emotion !== 'neutral' ? `,看起来${moodPhrase(f.emotion)}` : '';
  if (f.kind === 'stranger' || !f.personId) {
    return `- [${f.label}] 画面里有一个你不认识的人${mood}:${NOT_SOMEONE_KNOWN}可以自然地问一句这是谁、和用户什么关系。`;
  }
  const { name, text } = describe(f.personId);
  return f.kind === 'sure'
    ? `- [${f.label}] ${text}:现在就在画面里,认出来了${mood}。用称呼回应用户这句话。`
    : `- [${f.label}] 画面里有一个人看着像${text},但不确定${mood}:可以试探地问一句"是${name}吗?",不确定就别叫名字。`;
}

/** A face seen earlier in this session that is no longer in view */
function recentLine(f: BlockFace, describe: Describe): string {
  if (f.mentioned) {
    const who = f.kind === 'sure' && f.personId ? describe(f.personId).text : '这个人';
    return `- [${f.label}] ${who}:刚才在,已经提过了,不要再主动提;用户问到这个人时照常回答,可以叫称呼。`;
  }
  if (f.kind === 'stranger' || !f.personId) {
    return `- [${f.label}] 一个你不认识的人,刚才在:${NOT_SOMEONE_KNOWN}用户问起时可以问一句这是谁、和用户什么关系。`;
  }
  const { name, text } = describe(f.personId);
  return f.kind === 'sure'
    ? `- [${f.label}] ${text}:刚才在,认出来了。可以自然地提起这个人。`
    : `- [${f.label}] 刚才有一个人看着像${text},但不确定:用户问起时可以试探地问一句"是${name}吗?",不确定就别叫名字。`;
}

/**
 * Two sections: people in view right now, and people seen earlier in this session who are
 * no longer in view. An empty section is left out; the tag rules close the block once.
 */
export function formatRecognitionBlock(faces: BlockFace[], describe: Describe): string | undefined {
  const present = faces.filter((f) => f.presentNow);
  const recent = faces.filter((f) => !f.presentNow);
  const sections: string[] = [];
  if (present.length > 0) {
    sections.push(`# 镜头里现在的人
照片或画面里的人就是下面这些(用户本人不在其中)。这是用户自己的手机按他存好的家人朋友头像比对出来的结果,是已知事实,不需要你看长相判断,也不要说不确定是谁。认出来的人,先认人:用称呼和对方打招呼或说话,不要只描述长相和画面。
${present.map((f) => presentLine(f, describe)).join('\n')}`);
  }
  if (recent.length > 0) {
    sections.push(`# 刚才见过的人
下面这些人这次聊天里刚才在镜头里,现在不在画面里了。同样是手机比对头像的结果,是已知事实。不要说他们现在在画面里。
${recent.map((f) => recentLine(f, describe)).join('\n')}`);
  }
  if (sections.length === 0) return undefined;
  return `${sections.join('\n\n')}
每个人这次聊天只提一次。提到或问了谁,在回复最后写 <seen>编号</seen>,这一行不会被读出来。
用户告诉你某个编号的人是谁时(确认、纠正或介绍),在 <profile> 里给那个人加 .face=编号,例如 [p3].face=f2 或 new.face=f3。`;
}
