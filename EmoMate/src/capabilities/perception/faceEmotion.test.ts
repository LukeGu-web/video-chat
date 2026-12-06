import { classifyFaceEmotion, EMOTION_MODEL_CLASSES } from './faceEmotion';

type ModelClass = (typeof EMOTION_MODEL_CLASSES)[number];

/** 7 model scores; classes not given are 0 */
function s(p: Partial<Record<ModelClass, number>>): number[] {
  return EMOTION_MODEL_CLASSES.map((c) => p[c] ?? 0);
}

describe('classifyFaceEmotion', () => {
  it('joy at or above 0.6', () => {
    expect(classifyFaceEmotion(s({ happiness: 0.6, neutral: 0.4 }), 0.99, 0)).toBe('joy');
  });

  it('joy below 0.6 is neutral', () => {
    expect(classifyFaceEmotion(s({ happiness: 0.56, neutral: 0.29 }), 0.51, 0)).toBe('neutral');
  });

  it('surprise at 0.63', () => {
    expect(classifyFaceEmotion(s({ surprise: 0.63, fear: 0.36 }), 1, 0)).toBe('surprise');
  });

  it('surprise leak of 0.5 in a calm face is neutral', () => {
    expect(classifyFaceEmotion(s({ surprise: 0.5, neutral: 0.25 }), 1, 0)).toBe('neutral');
  });

  it('sadness at 0.43 with open eyes', () => {
    expect(classifyFaceEmotion(s({ sadness: 0.43, neutral: 0.25 }), 0.73, -11)).toBe('sadness');
  });

  it('a frowning sad face reads as closed eyes but still counts when the model is sure', () => {
    expect(classifyFaceEmotion(s({ sadness: 0.84, disgust: 0.08 }), 0.01, 1)).toBe('sadness');
    expect(classifyFaceEmotion(s({ sadness: 0.6 }), 0.02, 0)).toBe('sadness');
  });

  it('weaker sadness with closed eyes counts as neutral, voting against sadness', () => {
    expect(classifyFaceEmotion(s({ sadness: 0.59, neutral: 0.2 }), 0.03, 1)).toBe('neutral');
    expect(classifyFaceEmotion(s({ disgust: 0.39, sadness: 0.34 }), 0.02, -2)).toBe('neutral');
  });

  it('sadness at eye-open exactly 0.35 is trusted', () => {
    expect(classifyFaceEmotion(s({ sadness: 0.5 }), 0.35, 0)).toBe('sadness');
  });

  it('anger, disgust and fear never win', () => {
    expect(classifyFaceEmotion(s({ anger: 0.9, disgust: 0.05, fear: 0.05 }), 0.9, 0)).toBe('neutral');
  });

  it('head turned beyond 25 degrees is not trusted', () => {
    expect(classifyFaceEmotion(s({ anger: 0.37, neutral: 0.32 }), 0.58, 50)).toBeNull();
    expect(classifyFaceEmotion(s({ happiness: 0.99 }), 0.99, -26)).toBeNull();
    expect(classifyFaceEmotion(s({ happiness: 0.99 }), 0.99, 25)).toBe('joy');
  });

  it('the highest of joy, sadness and surprise wins among those above threshold', () => {
    expect(classifyFaceEmotion(s({ happiness: 0.3, sadness: 0.45 }), 0.9, 0)).toBe('sadness');
    expect(classifyFaceEmotion(s({ happiness: 0.62, sadness: 0.41 }), 0.9, 0)).toBe('joy');
  });
});
