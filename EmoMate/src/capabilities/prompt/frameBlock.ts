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
  /** First meeting in progress: the face she asked about and the name she already has */
  firstMeeting?: { label: string; name: string | null };
}

function firstMeetingSection({ label, name }: { label: string; name: string | null }): string {
  return name
    ? [
        '# 初次见面',
        `画面里的 [${label}] 应该就是这部手机的主人,你刚才问了他是不是${name}。`,
        `他确认就是${name}时,写 <profile>me.face=${label}</profile>。他说不是、或者没回答,就不写 me.face。`,
      ].join('\n')
    : [
        '# 初次见面',
        `画面里的 [${label}] 应该就是这部手机的主人,你们是第一次见面,你刚才问了他怎么称呼。`,
        `他说出自己的称呼时,写 <profile>me.name=称呼; me.face=${label}</profile>。他说不是、或者没回答,就不写 me.face。`,
      ].join('\n');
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
  if (frame.camera === null) {
    lines.push(
      '现在看不到画面:手机摄像头现在没有画面(可能没开相机权限,或者摄像头出了问题)。问到画面、穿着、手里的东西时,不要说"我看看",直接告诉用户你现在看不到摄像头画面,请他检查一下摄像头。'
    );
  } else {
    lines.push(`用户用的是${frame.camera === 'front' ? '前置' : '后置'}摄像头。`);
    if (frame.presentLines) lines.push(`画面里的人(用户本人不在其中):\n${frame.presentLines}`);
    if (frame.unrecognizedOthers > 0) lines.push(`画面里还有${frame.unrecognizedOthers}个没认出来的人。`);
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
  // Last, so the lines above do not fall under its heading
  if (frame.camera !== null && frame.firstMeeting) lines.push(firstMeetingSection(frame.firstMeeting));
  return lines.join('\n');
}
