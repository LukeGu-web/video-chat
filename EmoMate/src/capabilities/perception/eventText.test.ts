import { describeEvent, EMOTION_ZH } from './eventText';
import type { PerceptionEventDraft } from './types';

const d = (over: Partial<PerceptionEventDraft>): PerceptionEventDraft => ({
  type: 'person-appeared',
  at: 0,
  subjectKey: 'f1',
  ...over,
});
const nameOf = (l: string) => (l === 'f1' ? 'Tracy' : '一个陌生人');

describe('describeEvent', () => {
  it('person appeared / left', () => {
    expect(describeEvent(d({ faceLabel: 'f1' }), nameOf)).toBe('Tracy出现了');
    expect(describeEvent(d({ type: 'person-left', faceLabel: 'f2' }), nameOf)).toBe('一个陌生人离开了');
  });

  it('emotion of the user and of others', () => {
    expect(describeEvent(d({ type: 'emotion-changed', subjectKey: 'me', emotion: 'joy' }), nameOf)).toBe('你看起来开心');
    expect(describeEvent(d({ type: 'emotion-changed', subjectKey: 'me', emotion: 'sadness' }), nameOf)).toBe('你看起来好像有点难过');
    expect(describeEvent(d({ type: 'emotion-changed', faceLabel: 'f1', emotion: 'sadness' }), nameOf)).toBe('Tracy看起来好像有点难过');
  });

  it('objects use Chinese names', () => {
    expect(describeEvent(d({ type: 'object-appeared', objectLabel: 'cup' }), nameOf)).toBe('画面里多了杯子');
    expect(describeEvent(d({ type: 'object-gone', objectLabel: 'cup' }), nameOf)).toBe('杯子不见了');
  });

  it('camera flip', () => {
    expect(describeEvent(d({ type: 'camera-flipped', position: 'front' }), nameOf)).toBe('切到了前置摄像头');
    expect(describeEvent(d({ type: 'camera-flipped', position: 'back' }), nameOf)).toBe('切到了后置摄像头');
  });

  it('has a word for every emotion', () => {
    expect(EMOTION_ZH.neutral).toBe('平静');
    expect(EMOTION_ZH.trust).toBe('放松');
  });
});
