/**
 * Lines about the people in view and seen earlier, for the system prompt (not cached).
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

/** "刚才" under a minute, else "N 分钟前" */
function whenInView(lastInViewAt: number, now: number): string {
  const minutes = Math.floor((now - lastInViewAt) / 60_000);
  return minutes < 1 ? '刚才' : `${minutes} 分钟前`;
}

/** A face seen earlier in the last 30 minutes that is no longer in view */
function recentLine(f: BlockFace, describe: Describe, now: number): string {
  const when = whenInView(f.lastInViewAt, now);
  const talked = f.refreshedAt > f.lastInViewAt ? ',你们刚才还聊到过' : '';
  if (f.mentioned) {
    const who = f.kind === 'sure' && f.personId ? describe(f.personId).text : '这个人';
    return `- [${f.label}] ${who}:${when}在画面里${talked},已经提过了,不要再主动提;用户问到这个人时照常回答,可以叫称呼。`;
  }
  if (f.kind === 'stranger' || !f.personId) {
    return `- [${f.label}] 一个你不认识的人,${when}在画面里:${NOT_SOMEONE_KNOWN}用户问起时可以问一句这是谁、和用户什么关系。`;
  }
  const { name, text } = describe(f.personId);
  return f.kind === 'sure'
    ? `- [${f.label}] ${text}:${when}在画面里${talked},认出来了。可以自然地提起这个人。`
    : `- [${f.label}] ${when}有一个人看着像${text},但不确定:用户问起时可以试探地问一句"是${name}吗?",不确定就别叫名字。`;
}

/** Lines of the people in view right now; no heading, undefined when nobody is */
export function formatPresentPeople(faces: BlockFace[], describe: Describe): string | undefined {
  const lines = faces.filter((f) => f.presentNow).map((f) => presentLine(f, describe));
  return lines.length > 0 ? lines.join('\n') : undefined;
}

/** Lines of the people seen earlier and not in view now; undefined when there are none */
export function formatRecentPeople(faces: BlockFace[], describe: Describe, now: number): string | undefined {
  const lines = faces.filter((f) => !f.presentNow).map((f) => recentLine(f, describe, now));
  return lines.length > 0 ? lines.join('\n') : undefined;
}
