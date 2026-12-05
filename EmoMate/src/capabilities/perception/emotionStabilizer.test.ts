import {
  initialEmotionStabilizer,
  sampleEmotion,
  EmotionStabilizer,
} from './emotionStabilizer';

const joy = { emotion: 'joy' as const, confidence: 0.8 };

describe('sampleEmotion', () => {
  it('ignores samples closer than EMOTION_SAMPLE_MS', () => {
    const a = sampleEmotion(initialEmotionStabilizer, joy, 0);
    const b = sampleEmotion(a.state, joy, 1000);
    expect(a.state.count).toBe(1);
    expect(b.state.count).toBe(1);
    expect(b.changed).toBe(false);
  });

  it('changes after EMOTION_STABILITY_COUNT equal samples', () => {
    const a = sampleEmotion(initialEmotionStabilizer, joy, 0);
    const b = sampleEmotion(a.state, joy, 2500);
    const c = sampleEmotion(b.state, joy, 5000);
    expect(a.changed).toBe(false);
    expect(b.changed).toBe(false);
    expect(c.changed).toBe(true);
    expect(c.state.current).toBe('joy');
  });

  it('neutral passes regardless of confidence', () => {
    let s: EmotionStabilizer = { ...initialEmotionStabilizer, current: 'joy', candidate: 'joy' };
    const neutral = { emotion: 'neutral' as const, confidence: 0.5 };
    let changed = false;
    [0, 2500, 5000].forEach((t) => {
      const r = sampleEmotion(s, neutral, t);
      s = r.state;
      changed = r.changed;
    });
    expect(s.current).toBe('neutral');
    expect(changed).toBe(true);
  });

  it('low-confidence non-neutral sample is ignored', () => {
    const a = sampleEmotion(initialEmotionStabilizer, joy, 0);
    const b = sampleEmotion(a.state, { emotion: 'anger', confidence: 0.55 }, 2500);
    expect(b.state.count).toBe(1);
    expect(b.state.candidate).toBe('joy');
    expect(b.changed).toBe(false);
  });

  it('a different emotion resets the candidate', () => {
    const a = sampleEmotion(initialEmotionStabilizer, joy, 0);
    const b = sampleEmotion(a.state, joy, 2500);
    const c = sampleEmotion(b.state, { emotion: 'sadness', confidence: 0.8 }, 5000);
    expect(c.state.count).toBe(1);
    expect(c.state.candidate).toBe('sadness');
  });
});
