import { freshCaptureTrigger, pickMomentForUtterance } from './pickMoment';
import type { CapturedMoment } from './types';

const m = (id: string, at: number, used = false): CapturedMoment => ({
  id,
  trigger: 'flip',
  capturedAt: at,
  photoUri: `file://${id}.jpg`,
  used,
});

describe('pickMomentForUtterance', () => {
  // Review Focus 1: only the window [startedAt - 3000, endedAt] counts
  it('picks a moment inside the window', () => {
    expect(pickMomentForUtterance([m('a', 7000)], 10000, 12000)?.id).toBe('a');
  });

  it('ignores moments before the window or after the utterance ended', () => {
    expect(pickMomentForUtterance([m('a', 6999)], 10000, 12000)).toBeNull();
    expect(pickMomentForUtterance([m('a', 12001)], 10000, 12000)).toBeNull();
  });

  it('prefers the newest moment', () => {
    expect(pickMomentForUtterance([m('a', 8000), m('b', 11000)], 10000, 12000)?.id).toBe('b');
  });

  it('never reuses a moment', () => {
    expect(pickMomentForUtterance([m('a', 11000, true)], 10000, 12000)).toBeNull();
  });
});

describe('freshCaptureTrigger', () => {
  it('takes a fresh photo for every utterance on the back camera', () => {
    expect(freshCaptureTrigger({ position: 'back', text: '天好蓝', picked: null })).toBe(
      'back-camera-utterance'
    );
  });

  it('uses the picked moment instead of a fresh photo', () => {
    expect(freshCaptureTrigger({ position: 'back', text: '天好蓝', picked: m('a', 1) })).toBeNull();
    expect(freshCaptureTrigger({ position: 'front', text: '这是什么', picked: m('a', 1) })).toBeNull();
  });

  it('falls back to a keyword photo on the front camera', () => {
    expect(freshCaptureTrigger({ position: 'front', text: '这是什么', picked: null })).toBe('keyword');
  });

  it('takes no photo for ordinary talk', () => {
    expect(freshCaptureTrigger({ position: 'front', text: '今天好累', picked: null })).toBeNull();
  });

  it('returns introduce on the front camera for an introduction', () => {
    expect(freshCaptureTrigger({ position: 'front', text: '这是我妹妹', picked: null })).toBe('introduce');
    expect(
      freshCaptureTrigger({ position: 'front', text: '小雨来了', picked: null, namesNeedingPhoto: ['小雨'] })
    ).toBe('introduce');
  });

  it('prefers introduce over keyword', () => {
    expect(freshCaptureTrigger({ position: 'front', text: '看看这个,这是我朋友小李', picked: null })).toBe('introduce');
  });

  it('back camera stays back-camera-utterance', () => {
    expect(freshCaptureTrigger({ position: 'back', text: '这是我妹妹', picked: null })).toBe('back-camera-utterance');
  });
});
