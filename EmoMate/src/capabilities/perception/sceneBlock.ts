import type { EmotionType } from '../../types/emotion';
import { EMOTION_ZH } from './eventText';
import type { CameraPosition } from './types';

const SCENE_RULES =
  '这些是手机在本地实时看到的,以这里为准,不要把"最近的变化"里的旧事当成现在。表情只是大概的判断:不要报告或追问对方的表情,只在很明显又和话题相关时自然地关心一句。画面里的东西只在相关时顺带提,不要逐个描述。';

/** Uncached prompt block describing what the camera sees right now */
export function formatSceneBlock(args: {
  position: CameraPosition;
  userEmotion: EmotionType | null;
  objects: string[];
  /** Tracked people other than the user who were not recognized */
  unrecognizedOthers?: number;
}): string {
  let line = `用户用的是${args.position === 'front' ? '前置' : '后置'}摄像头。`;
  if (args.userEmotion && args.userEmotion !== 'neutral') {
    line += `用户看起来${EMOTION_ZH[args.userEmotion]}。`;
  }
  if (args.unrecognizedOthers && args.unrecognizedOthers > 0) {
    line += `画面里还有${args.unrecognizedOthers}个没认出来的人。`;
  }
  if (args.objects.length > 0) {
    line += `画面里有:${args.objects.join('、')}。`;
  }
  return ['# 镜头里现在', line, SCENE_RULES].join('\n');
}
