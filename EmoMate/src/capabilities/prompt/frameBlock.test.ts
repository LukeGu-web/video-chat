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
  it('puts the now line right after the heading, also without a camera', () => {
    const noCamera: FrameInput = { ...base, camera: null };
    const text = buildFrameBlock({ ...noCamera, nowLine: '现在是 X。' }, 'neutral', '短');
    expect(text.split('\n')[2]).toBe('现在是 X。');
    expect(buildFrameBlock(noCamera, 'neutral', '短')).not.toContain('现在是');
  });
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

describe('buildFrameBlock: main user and identity claims', () => {
  it('says whether the main user is in view, with the name', () => {
    expect(buildFrameBlock({ ...base, mainUser: { inView: false, name: 'Luke' } }, 'neutral', 'x')).toContain(
      '用户本人(Luke)现在不在画面里。'
    );
    expect(buildFrameBlock({ ...base, mainUser: { inView: true, name: 'Luke' } }, 'neutral', 'x')).toContain(
      '用户本人(Luke)也在画面里。'
    );
    expect(buildFrameBlock({ ...base, mainUser: { inView: true, name: null } }, 'neutral', 'x')).toContain(
      '用户本人(手机的主人)也在画面里。'
    );
  });
  it('without a picture says nothing about the main user', () => {
    const t = buildFrameBlock({ ...base, camera: null, mainUser: { inView: false, name: 'Luke' } }, 'neutral', 'x');
    expect(t).not.toContain('用户本人(Luke)');
  });
  it('names the likely speaker', () => {
    const t = buildFrameBlock(
      { ...base, camera: 'front', presentLines: '- [f1] Tracy', mainUser: { inView: false, name: 'Luke' }, likelySpeaker: 'Tracy' },
      'neutral',
      'x'
    );
    expect(t).toContain('# 谁在说话');
    expect(t).toContain('所以这句话是Tracy说的,不是Luke');
    expect(t).toContain('"你明明是Tracy呀"');
    // The speaker section comes last so it is not buried under other headings
    expect(t.trim().split('\n').slice(-2)[0]).toBe('# 谁在说话');
  });
  it('speaker section on the back camera too', () => {
    const t = buildFrameBlock(
      { ...base, camera: 'back', presentLines: '- [f1] Tracy', mainUser: { inView: false, name: 'Luke' }, likelySpeaker: 'Tracy' },
      'neutral',
      'x'
    );
    expect(t).toContain('画面里只有Tracy,Luke不在画面里,所以这句话是Tracy说的');
  });
  it('speaker section without the main user name', () => {
    const t = buildFrameBlock(
      { ...base, camera: 'front', presentLines: '- [f1] Tracy', mainUser: { inView: false, name: null }, likelySpeaker: 'Tracy' },
      'neutral',
      'x'
    );
    expect(t).toContain('所以这句话是Tracy说的,不是手机的主人');
  });
  it('identity claims follow recognition when someone is recognized in view', () => {
    const rule = '以认人结果为准';
    expect(buildFrameBlock({ ...base, presentLines: '- [f1] Tracy' }, 'neutral', 'x')).toContain(rule);
    expect(buildFrameBlock({ ...base, mainUser: { inView: true, name: 'Luke' } }, 'neutral', 'x')).toContain(rule);
    expect(buildFrameBlock(base, 'neutral', 'x')).not.toContain(rule);
    expect(buildFrameBlock({ ...base, camera: null, presentLines: '- [f1] Tracy' }, 'neutral', 'x')).not.toContain(rule);
  });
});
