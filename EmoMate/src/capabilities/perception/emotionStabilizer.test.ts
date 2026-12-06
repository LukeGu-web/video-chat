import { initialEmotionStabilizer, sampleEmotion, type EmotionStabilizer } from './emotionStabilizer';
import type { FaceEmotion } from './faceEmotion';

function feed(s: EmotionStabilizer, list: [FaceEmotion, number][]): { state: EmotionStabilizer; changes: boolean[] } {
  let state = s;
  const changes: boolean[] = [];
  for (const [emotion, at] of list) {
    const r = sampleEmotion(state, emotion, at);
    state = r.state;
    changes.push(r.changed);
  }
  return { state, changes };
}

describe('sampleEmotion', () => {
  it('confirms joy after about 1 s at 5 samples/s', () => {
    const r = feed(initialEmotionStabilizer, [
      ['joy', 0],
      ['joy', 200],
      ['joy', 400],
      ['joy', 600],
      ['joy', 800],
    ]);
    expect(r.state.current).toBe('joy');
    expect(r.changes.indexOf(true)).toBe(2);
  });

  it('one off-sample in the window does not block confirmation', () => {
    const r = feed(initialEmotionStabilizer, [
      ['joy', 0],
      ['neutral', 200],
      ['joy', 400],
      ['joy', 600],
      ['joy', 800],
    ]);
    expect(r.state.current).toBe('joy');
  });

  it('a mixed window does not confirm', () => {
    const r = feed(initialEmotionStabilizer, [
      ['joy', 0],
      ['neutral', 200],
      ['joy', 400],
      ['neutral', 600],
    ]);
    expect(r.state.current).toBe('neutral');
    expect(r.changes).toEqual([false, false, false, false]);
  });

  it('returns to neutral in about 1 s', () => {
    const joy = feed(initialEmotionStabilizer, [
      ['joy', 0],
      ['joy', 200],
      ['joy', 400],
    ]).state;
    const r = feed(joy, [
      ['neutral', 1600],
      ['neutral', 1800],
      ['neutral', 2000],
    ]);
    expect(r.state.current).toBe('neutral');
    expect(r.changes[2]).toBe(true);
  });

  it('stretches the window to 2 s when samples are sparse', () => {
    const r = feed(initialEmotionStabilizer, [
      ['sadness', 0],
      ['sadness', 600],
      ['sadness', 1200],
    ]);
    expect(r.state.current).toBe('sadness');
  });

  it('drops samples older than 2 s', () => {
    const r = feed(initialEmotionStabilizer, [
      ['joy', 0],
      ['joy', 100],
      ['joy', 2500],
    ]);
    expect(r.state.current).toBe('neutral');
    expect(r.state.samples).toHaveLength(1);
  });

  it('does not report the same confirmed emotion again', () => {
    const r = feed(initialEmotionStabilizer, [
      ['joy', 0],
      ['joy', 200],
      ['joy', 400],
      ['joy', 600],
    ]);
    expect(r.changes).toEqual([false, false, true, false]);
  });
});
