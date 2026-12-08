import { buildFrameBlock, FrameInput, nameSectionIncluded } from './frameBlock';

const base: FrameInput = {
  camera: 'back',
  unrecognizedOthers: 0,
  faceEmotion: null,
  objects: [],
  photo: null,
  lookOffered: false,
};

describe('buildFrameBlock', () => {
  it('without a picture says so and keeps text emotion and length', () => {
    const t = buildFrameBlock({ ...base, camera: null }, 'happy', '1-2句话');
    expect(t).toContain('现在看不到画面:手机摄像头现在没有画面(可能没开相机权限,或者摄像头出了问题)。问到画面、穿着、手里的东西时,不要说"我看看",直接告诉用户你现在看不到摄像头画面,请他检查一下摄像头。');
    expect(t).not.toContain('画面里的人');
    expect(t).toContain('话里听起来开心');
    expect(t).toContain('这次回答:1-2句话。');
  });
  it('lists people, face and text emotion, objects', () => {
    const t = buildFrameBlock(
      { ...base, presentLines: '- [f1] X', unrecognizedOthers: 2, faceEmotion: 'joy', objects: ['杯子'] },
      'neutral',
      '1句话'
    );
    expect(t).toContain('画面里的人(用户本人不在其中):\n- [f1] X');
    expect(t).toContain('画面里还有2个没认出来的人。');
    expect(t).toContain('用户的情绪:脸上看起来开心;话里听起来平静。');
    expect(t).toContain('画面里有:杯子。');
  });
  it('look rules only when offered; photo rules win over look', () => {
    expect(buildFrameBlock({ ...base, lookOffered: true }, 'neutral', 'x')).toContain('一定先调用看一眼');
    expect(buildFrameBlock({ ...base, lookOffered: true, photo: 'sent' }, 'neutral', 'x')).not.toContain(
      'look_at_camera 看一眼用户摄像头'
    );
    const fallback = buildFrameBlock(base, 'neutral', 'x');
    expect(fallback).toContain('这一轮也不能调用 look_at_camera');
    expect(fallback).toContain('直接说你这次没看清');
    expect(fallback).toContain('不要说"我看看"');
  });
  it('look rules point at the frame block people section (user decision)', () => {
    const t = buildFrameBlock({ ...base, lookOffered: true }, 'neutral', 'x');
    expect(t).toContain('是谁和表情看上面"画面里的人"');
    expect(t).not.toContain('镜头里现在的人');
  });
  it('no camera: omits the look/fallback paragraph but still writes the image rules for a sent photo (user decision)', () => {
    const none = buildFrameBlock({ ...base, camera: null, lookOffered: true }, 'neutral', 'x');
    expect(none).not.toContain('这一回合没有新的照片');
    expect(none).not.toContain('一定先调用看一眼');
    const sent = buildFrameBlock({ ...base, camera: null, photo: 'sent' }, 'neutral', 'x');
    expect(sent).toContain('不要念参数');
    expect(sent).not.toContain('<observation>');
  });
  it('does not mention a neutral face and maps the other text emotions', () => {
    const t = buildFrameBlock({ ...base, faceEmotion: 'neutral' }, 'nervous', 'x');
    expect(t).not.toContain('脸上');
    expect(t).toContain('话里听起来紧张');
  });
  it('kept-on-phone note points at the frame people section', () => {
    const t = buildFrameBlock({ ...base, photo: 'kept-on-phone' }, 'neutral', 'x');
    expect(t).toContain('见上面"画面里的人"');
  });
});

describe('nameSectionIncluded', () => {
  it('only when the section is really in the block (asked and a picture)', () => {
    expect(nameSectionIncluded({ ...base, askName: true })).toBe(true);
    expect(nameSectionIncluded({ ...base, camera: null, askName: true })).toBe(false);
    expect(nameSectionIncluded(base)).toBe(false);
    expect(buildFrameBlock({ ...base, askName: true }, 'neutral', 'x')).toContain('# 称呼');
  });
});
