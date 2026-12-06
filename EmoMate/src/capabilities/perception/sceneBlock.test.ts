import { formatSceneBlock } from './sceneBlock';

const RULES =
  '这些是手机在本地实时看到的,以这里为准,不要把"最近的变化"里的旧事当成现在。表情只是大概的判断:不要报告或追问对方的表情,只在很明显又和话题相关时自然地关心一句。画面里的东西只在相关时顺带提,不要逐个描述。';

describe('formatSceneBlock', () => {
  it('front camera with joy and objects', () => {
    expect(formatSceneBlock({ position: 'front', userEmotion: 'joy', objects: ['杯子', '书'] })).toBe(
      '# 镜头里现在\n用户用的是前置摄像头。用户看起来开心。画面里有:杯子、书。\n' + RULES
    );
  });

  it('neutral emotion and no objects omit both sentences', () => {
    expect(formatSceneBlock({ position: 'front', userEmotion: 'neutral', objects: [] })).toBe(
      '# 镜头里现在\n用户用的是前置摄像头。\n' + RULES
    );
    expect(formatSceneBlock({ position: 'front', userEmotion: null, objects: [] })).toBe(
      '# 镜头里现在\n用户用的是前置摄像头。\n' + RULES
    );
  });

  it('mentions people in view who were not recognized, before the objects', () => {
    expect(formatSceneBlock({ position: 'front', userEmotion: null, objects: ['书'], unrecognizedOthers: 2 })).toBe(
      '# 镜头里现在\n用户用的是前置摄像头。画面里还有2个没认出来的人。画面里有:书。\n' + RULES
    );
    expect(formatSceneBlock({ position: 'front', userEmotion: null, objects: [], unrecognizedOthers: 0 })).toBe(
      '# 镜头里现在\n用户用的是前置摄像头。\n' + RULES
    );
  });

  it('back camera wording', () => {
    expect(formatSceneBlock({ position: 'back', userEmotion: null, objects: ['狗'] })).toBe(
      '# 镜头里现在\n用户用的是后置摄像头。画面里有:狗。\n' + RULES
    );
  });

  it('sadness is worded softly', () => {
    expect(formatSceneBlock({ position: 'front', userEmotion: 'sadness', objects: [] })).toContain('用户看起来好像有点难过。');
  });
});
