/** Block 4 of the system prompt: the current frame (facts from the phone this turn). */
import type { EmotionType } from '../../types/emotion';
import { moodPhrase } from '../perception/eventText';
import type { CameraPosition } from '../vision/moments/types';
import { IMAGE_RULES, LOOK_RULES, PHOTO_ON_PHONE_NOTE } from '../vision/moments/visionPrompt';

export interface FrameInput {
  /** null: no frame available */
  camera: CameraPosition | null;
  /** Lines from formatPresentPeople (people in view, the user excluded) */
  presentLines?: string;
  unrecognizedOthers: number;
  faceEmotion: EmotionType | null;
  objects: string[];
  photo: 'sent' | 'kept-on-phone' | null;
  lookOffered: boolean;
  /** The main user is in view without a name: ask it in this reply (once per chat session) */
  askName?: boolean;
  /** Whether the main user (the phone's owner) is in view; undefined when not known */
  mainUser?: { inView: boolean; name: string | null };
  /** The only person in view while the main user is not: taken as the speaker */
  likelySpeaker?: string;
  /** Current date and time line (formatNowLine), placed right after the heading */
  nowLine?: string;
}

/**
 * Who is talking: the only person in view while the main user is out of view (either camera;
 * the voice is taken as coming from the person in view).
 * Direct wording, since the rest of the prompt assumes the main user is the speaker
 */
function speakerSection(speaker: string, me: string): string {
  return [
    '# 谁在说话',
    `画面里只有${speaker},${me}不在画面里,所以这句话是${speaker}说的,不是${me}。直接对${speaker}说话、叫${speaker};${speaker}说自己是${me}或别人时,笑着拆穿(比如"你明明是${speaker}呀"),不要顺着认,也不要说"没看到你"——${speaker}就在镜头前。`,
  ].join('\n');
}

/** Someone claims to be a person the recognition does not see (e.g. Tracy in view says "I am Luke") */
const IDENTITY_CLAIM_RULE =
  '有人自称是某个人,但和这里的认人结果对不上时(比如认出来的是A,却说"我是B"),以认人结果为准:可以俏皮地点出来,不要顺着认,也不要因为这句话写 <profile> 或 .face=。';

/** Asks the main user's name inside the reply (spec 1.5, revised 2026-12-08) */
const ASK_NAME_SECTION = [
  '# 称呼',
  '你还不知道用户(这部手机的主人)怎么称呼。在这一轮回答里顺带简单介绍一下自己,再自然地问一句他怎么称呼。他说出称呼时,写 <profile>me.name=称呼</profile>。',
].join('\n');

/** The block carries the name section (asked, and there is a picture) */
export function nameSectionIncluded(frame: FrameInput): boolean {
  return frame.camera !== null && !!frame.askName;
}

const TEXT_EMOTION_ZH: Record<string, string> = {
  happy: '开心',
  sad: '难过',
  confused: '困惑',
  nervous: '紧张',
  neutral: '平静',
};

function photoParagraph(frame: FrameInput): string | undefined {
  if (frame.photo === 'sent') return IMAGE_RULES;
  // No frame: nothing about people on screen or looking
  if (frame.camera === null) return undefined;
  if (frame.photo === 'kept-on-phone') {
    return PHOTO_ON_PHONE_NOTE;
  }
  if (frame.lookOffered) return `这一回合没有新的照片。\n${LOOK_RULES}`;
  return '这一回合没有新的照片,这一轮也不能调用 look_at_camera。问到画面里的人是谁,按上面的认人结果回答;问到画面现在什么样(穿什么、拿着什么、好不好看),直接说你这次没看清,请对方再给你看一下,不要说"我看看"。';
}

export function buildFrameBlock(frame: FrameInput, textEmotion: string, replyLength: string): string {
  const lines: string[] = [
    '# 当前画面',
    '这是手机现在在本地看到的,是事实;和聊天记录、长期记忆、短期记忆不一致时,以这里为准。',
  ];
  if (frame.nowLine) lines.push(frame.nowLine);
  if (frame.camera === null) {
    lines.push(
      '现在看不到画面:手机摄像头现在没有画面(可能没开相机权限,或者摄像头出了问题)。问到画面、穿着、手里的东西时,不要说"我看看",直接告诉用户你现在看不到摄像头画面,请他检查一下摄像头。'
    );
  } else {
    lines.push(`用户用的是${frame.camera === 'front' ? '前置' : '后置'}摄像头。`);
    if (frame.presentLines) lines.push(`画面里的人(用户本人不在其中):\n${frame.presentLines}`);
    if (frame.unrecognizedOthers > 0) lines.push(`画面里还有${frame.unrecognizedOthers}个没认出来的人。`);
    if (frame.mainUser) {
      const who = frame.mainUser.name ?? '手机的主人';
      lines.push(`用户本人(${who})${frame.mainUser.inView ? '也在画面里' : '现在不在画面里'}。`);
    }
    if (frame.presentLines || frame.mainUser?.inView) lines.push(IDENTITY_CLAIM_RULE);
  }
  const face =
    frame.camera !== null && frame.faceEmotion && frame.faceEmotion !== 'neutral'
      ? `脸上看起来${moodPhrase(frame.faceEmotion)};`
      : '';
  const text = TEXT_EMOTION_ZH[textEmotion] ?? textEmotion;
  lines.push(
    `用户的情绪:${face}话里听起来${text}。语气跟着情绪走,两边不一致时以话里的为准;表情只是大概的判断,不要报告或追问。`
  );
  if (frame.camera !== null && frame.objects.length > 0) {
    lines.push(`画面里有:${frame.objects.join('、')}。只在相关时顺带提,不要逐个描述。`);
  }
  const photo = photoParagraph(frame);
  if (photo) lines.push(photo);
  lines.push(`这次回答:${replyLength}。`);
  // Last, so the lines above do not fall under its heading.
  // The two never meet: the name is asked with the main user in view, the speaker only without
  if (nameSectionIncluded(frame)) lines.push(ASK_NAME_SECTION);
  if (frame.camera !== null && frame.likelySpeaker) {
    lines.push(speakerSection(frame.likelySpeaker, frame.mainUser?.name ?? '手机的主人'));
  }
  return lines.join('\n');
}
