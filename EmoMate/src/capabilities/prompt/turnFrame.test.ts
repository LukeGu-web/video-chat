import { buildTurnFrame } from './turnFrame';
import { buildFrameBlock } from './frameBlock';

const scene = { camera: 'back' as const, faceEmotion: 'joy' as const, objects: ['杯子'], unrecognizedOthers: 1 };

describe('buildTurnFrame', () => {
  it('fresh scene: facts from the scene', () => {
    expect(
      buildTurnFrame({ scene, position: 'front', presentLines: '- [f1] X', photo: null, lookOffered: true })
    ).toEqual({ camera: 'back', presentLines: '- [f1] X', unrecognizedOthers: 1, faceEmotion: 'joy', objects: ['杯子'], photo: null, lookOffered: true });
  });
  it('stale scene without a photo: no picture', () => {
    const f = buildTurnFrame({ scene: null, position: 'front', presentLines: '- [f1] X', photo: null, lookOffered: false });
    expect(f.camera).toBeNull();
    expect(buildFrameBlock(f, 'neutral', 'x')).toContain('现在看不到画面:手机摄像头现在没有画面(可能没开相机权限,或者摄像头出了问题)。问到画面、穿着、手里的东西时,不要说"我看看",直接告诉用户你现在看不到摄像头画面,请他检查一下摄像头。');
  });
  it('stale scene with a photo kept on the phone: the photo is the picture (user decision)', () => {
    const f = buildTurnFrame({ scene: null, position: 'front', presentLines: '- [f1] Tracy', photo: 'kept-on-phone', lookOffered: false });
    expect(f).toEqual({ camera: 'front', presentLines: '- [f1] Tracy', unrecognizedOthers: 0, faceEmotion: null, objects: [], photo: 'kept-on-phone', lookOffered: false });
    const t = buildFrameBlock(f, 'neutral', 'x');
    expect(t).not.toContain('现在看不到画面:');
    expect(t).toContain('画面里的人(用户本人不在其中):\n- [f1] Tracy');
    expect(t).toContain('照片里的人已经在手机上认出来了(见上面"画面里的人")');
  });
  it('stale scene with a photo sent to Claude: camera from the position, image rules written', () => {
    const f = buildTurnFrame({ scene: null, position: 'back', photo: 'sent', lookOffered: false });
    expect(f.camera).toBe('back');
    expect(buildFrameBlock(f, 'neutral', 'x')).toContain('不要念参数');
  });
  it('passes the name question through', () => {
    expect(buildTurnFrame({ scene, position: 'front', photo: null, lookOffered: false, askName: true }).askName).toBe(true);
    expect(buildTurnFrame({ scene, position: 'front', photo: null, lookOffered: false }).askName).toBeUndefined();
  });
});

describe('buildTurnFrame: main user and likely speaker', () => {
  const front = { ...scene, camera: 'front' as const, unrecognizedOthers: 0 };
  const people = { meInView: false, meName: 'Luke', presentCount: 1, recognizedNames: ['Tracy'] };
  it('fresh scene: main user presence and the likely speaker', () => {
    const f = buildTurnFrame({ scene: front, position: 'front', photo: null, lookOffered: false, people });
    expect(f.mainUser).toEqual({ inView: false, name: 'Luke' });
    expect(f.likelySpeaker).toBe('Tracy');
  });
  it('the voice is taken as coming from the person in view, on either camera (user decision 2026-12-10)', () => {
    const f = buildTurnFrame({ scene: { ...front, camera: 'back' }, position: 'back', photo: null, lookOffered: false, people });
    expect(f.likelySpeaker).toBe('Tracy');
  });
  it('no likely speaker when the main user is in view or with more faces', () => {
    const base = { position: 'front' as const, photo: null, lookOffered: false };
    expect(buildTurnFrame({ ...base, scene: front, people: { ...people, meInView: true } }).likelySpeaker).toBeUndefined();
    expect(buildTurnFrame({ ...base, scene: front, people: { ...people, presentCount: 2, recognizedNames: ['Tracy', 'A'] } }).likelySpeaker).toBeUndefined();
    expect(buildTurnFrame({ ...base, scene: { ...front, unrecognizedOthers: 1 }, people }).likelySpeaker).toBeUndefined();
    expect(buildTurnFrame({ ...base, scene: front, people: { ...people, presentCount: 1, recognizedNames: [] } }).likelySpeaker).toBeUndefined();
  });
  it('stale scene: nothing about the main user', () => {
    const f = buildTurnFrame({ scene: null, position: 'front', photo: 'kept-on-phone', lookOffered: false, people });
    expect(f.mainUser).toBeUndefined();
    expect(f.likelySpeaker).toBeUndefined();
  });
});

describe('buildTurnFrame: now line', () => {
  it('passes nowLine through only when given', () => {
    const args = { scene: null, position: 'front' as const, photo: null, lookOffered: false };
    expect(buildTurnFrame({ ...args, nowLine: '现在是 X。' }).nowLine).toBe('现在是 X。');
    expect(buildTurnFrame(args).nowLine).toBeUndefined();
  });
});
