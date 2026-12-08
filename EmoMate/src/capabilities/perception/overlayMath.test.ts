import { boxToPixels, faceBoxLabel, objectBoxLabel } from './overlayMath';
import type { DebugTrack } from '../../store/perceptionDebugStore';

const box = { x: 0.1, y: 0.2, width: 0.3, height: 0.4 };
const track = (over: Partial<DebugTrack>): DebugTrack => ({
  trackingId: 7, box, isMe: false, faceLabel: 'f1', name: null, emotion: 'joy', ...over,
});

describe('boxToPixels', () => {
  it('draws the back camera as is', () => {
    const p = boxToPixels(box, 'back', 100, 200);
    expect(p.left).toBeCloseTo(10);
    expect(p.top).toBeCloseTo(40);
    expect(p.width).toBeCloseTo(30);
    expect(p.height).toBeCloseTo(80);
  });
  it('mirrors the front camera horizontally', () => {
    const p = boxToPixels(box, 'front', 100, 200);
    expect(p.left).toBeCloseTo(60);
    expect(p.width).toBeCloseTo(30);
    expect(p.top).toBeCloseTo(40);
  });
});

describe('labels', () => {
  it('labels the user, a named person, a stranger and an unrecognized face', () => {
    expect(faceBoxLabel(track({ isMe: true }))).toBe('我 · 开心 · #7');
    expect(faceBoxLabel(track({ name: '小明' }))).toBe('小明 · 开心 · #7');
    expect(faceBoxLabel(track({ name: '一个陌生人' }))).toBe('陌生人 · 开心 · #7');
    expect(faceBoxLabel(track({ name: null }))).toBe('未认出 · 开心 · #7');
  });
  it('labels objects in Chinese with the score', () => {
    expect(objectBoxLabel({ label: 'cup', score: 0.8123, box })).toBe(`杯子 0.81`);
  });
});
