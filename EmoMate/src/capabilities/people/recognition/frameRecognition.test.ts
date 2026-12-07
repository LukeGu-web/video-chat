import { ME_ID } from '../types';
import type { Verdict } from './classify';
import {
  addSamples,
  averageSamples,
  bindingOf,
  classifyFrame,
  decide,
  dueTracks,
  resetFrameRec,
  setDecided,
  type Binding,
  type FrameRecState,
} from './frameRecognition';

function vec(seed: number): Float32Array {
  const v = new Float32Array(4);
  v[seed % 4] = 1;
  return v;
}
function face(trackingId: number) {
  return { trackingId, embedding: Array.from(vec(trackingId)) };
}
const sure = (id: string): Verdict => ({ kind: 'sure', personId: id, score: 0.6 });
const maybe = (id: string): Verdict => ({ kind: 'maybe', personId: id, score: 0.35 });
const stranger = (): Verdict => ({ kind: 'stranger', personId: null, score: 0.1 });

/** A state with the binding decided at time t and 3 fresh samples */
function decided(trackingId: number, binding: Binding, t: number): FrameRecState {
  let s = resetFrameRec(1);
  for (let i = 0; i < 3; i++) s = addSamples(s, [face(trackingId)], [trackingId]);
  s.byTrack[trackingId] = { ...s.byTrack[trackingId], decided: binding, decidedAt: t };
  return s;
}

// 'me' is ME_ID
const me = ME_ID;

describe('first verdict', () => {
  it('waits for 3 samples, then binds sure / stranger, not maybe', () => {
    let s = addSamples(resetFrameRec(1), [face(7)], [7]);
    expect(dueTracks(s, 1, 0)).toEqual([]);
    s = addSamples(addSamples(s, [face(7)], [7]), [face(7)], [7]);
    expect(dueTracks(s, 1, 0)).toEqual([7]);
    expect(decide(s, 7, sure(me), 0).changed).toEqual({ kind: 'me' });
    expect(decide(s, 7, maybe('p1'), 0).changed).toBeNull();
    expect(decide(s, 7, stranger(), 0).changed).toEqual({ kind: 'stranger' });
  });
  it('a maybe leaves the track undecided and due again after 3 new samples', () => {
    let s = decide(decided(7, { kind: 'me' }, 0), 7, maybe('p1'), 0).state;
    s.byTrack[7] = { ...s.byTrack[7], decided: null };
    s = decide(s, 7, maybe('p1'), 5).state;
    expect(s.byTrack[7].decided).toBeNull();
    expect(s.byTrack[7].samples).toEqual([]);
    expect(dueTracks(s, 1, 6)).toEqual([]);
    for (let i = 0; i < 3; i++) s = addSamples(s, [face(7)], [7]);
    expect(dueTracks(s, 1, 6)).toEqual([7]);
  });
});

describe('recheck', () => {
  it('rechecks every 30 s with several faces, every 60 s with one', () => {
    const s = decided(7, { kind: 'me' }, 0);
    expect(dueTracks(s, 2, 29_999)).toEqual([]);
    expect(dueTracks(s, 2, 30_000)).toEqual([7]);
    expect(dueTracks(s, 1, 59_999)).toEqual([]);
    expect(dueTracks(s, 1, 60_000)).toEqual([7]);
  });
  it('returns one track at a time, the longest unchecked first', () => {
    let s = decided(7, { kind: 'me' }, 10);
    s = addSamples(s, [face(8)], [7, 8]);
    s = addSamples(s, [face(8)], [7, 8]);
    s = addSamples(s, [face(8)], [7, 8]);
    s.byTrack[8] = { ...s.byTrack[8], decided: { kind: 'stranger' }, decidedAt: 5 };
    expect(dueTracks(s, 2, 100_000)).toEqual([8]);
  });
  it('rebinds only after two sure rechecks in a row for someone else', () => {
    const s = decided(7, { kind: 'person', personId: 'p1' }, 0);
    let r = decide(s, 7, sure('p2'), 30_000);
    expect(r.changed).toBeNull();
    r = decide(r.state, 7, maybe('p2'), 60_000);
    r = decide(r.state, 7, sure('p2'), 90_000);
    expect(r.changed).toBeNull();
    r = decide(r.state, 7, sure('p2'), 120_000);
    expect(r.changed).toEqual({ kind: 'person', personId: 'p2' });
  });
  it('a recheck agreeing with the binding clears a pending change', () => {
    let r = decide(decided(7, { kind: 'me' }, 0), 7, stranger(), 60_000);
    r = decide(r.state, 7, sure(me), 120_000);
    r = decide(r.state, 7, stranger(), 180_000);
    expect(r.changed).toBeNull();
  });
  it('decide stamps the check time and clears samples', () => {
    const r = decide(decided(7, { kind: 'me' }, 0), 7, sure(me), 30_000);
    expect(r.state.byTrack[7].decidedAt).toBe(30_000);
    expect(r.state.byTrack[7].samples).toEqual([]);
  });
});

describe('samples', () => {
  it('keeps only the newest 5', () => {
    let s = resetFrameRec(1);
    for (let i = 0; i < 8; i++) s = addSamples(s, [face(7)], [7]);
    expect(s.byTrack[7].samples).toHaveLength(5);
  });
  it('averages by summing then normalizing', () => {
    let s = addSamples(resetFrameRec(1), [{ trackingId: 7, embedding: [1, 0] }], [7]);
    s = addSamples(s, [{ trackingId: 7, embedding: [0, 1] }], [7]);
    const avg = averageSamples(s.byTrack[7]);
    expect(avg[0]).toBeCloseTo(Math.SQRT1_2);
    expect(avg[1]).toBeCloseTo(Math.SQRT1_2);
  });
});

describe('bindingOf', () => {
  it('maps verdicts to bindings', () => {
    expect(bindingOf(sure(me))).toEqual({ kind: 'me' });
    expect(bindingOf(sure('p1'))).toEqual({ kind: 'person', personId: 'p1' });
    expect(bindingOf(stranger())).toEqual({ kind: 'stranger' });
    expect(bindingOf(maybe('p1'))).toBeNull();
  });
});

describe('scene changes', () => {
  it('drops samples of tracks no longer live and everything on reset', () => {
    const s = addSamples(addSamples(resetFrameRec(1), [face(7), face(8)], [7, 8]), [face(8)], [8]);
    expect(Object.keys(s.byTrack)).toEqual(['8']);
    expect(resetFrameRec(2).byTrack).toEqual({});
    expect(resetFrameRec(2).epoch).toBe(2);
  });
});

it('an empty gallery is a stranger', () => {
  expect(classifyFrame(vec(1), []).kind).toBe('stranger');
});

describe('setDecided (first meeting)', () => {
  it('the track is decided as the user, pending cleared; rechecks saying me change nothing', () => {
    let s = decided(1, { kind: 'stranger' }, 0);
    s.byTrack[1] = { ...s.byTrack[1], pending: { binding: { kind: 'stranger' }, count: 1 } };
    s = setDecided(s, 1, { kind: 'me' }, 500);
    expect(s.byTrack[1]).toMatchObject({ decided: { kind: 'me' }, pending: null });
    expect(decide(s, 1, sure(me), 1000).changed).toBeNull();
  });
  it('an unknown track changes nothing', () => {
    const s = resetFrameRec(1);
    expect(setDecided(s, 9, { kind: 'me' }, 0)).toBe(s);
  });
  it('stamps the check time, so the next recheck waits a full interval', () => {
    const s = setDecided(decided(1, { kind: 'stranger' }, 0), 1, { kind: 'me' }, 100_000);
    expect(s.byTrack[1].decidedAt).toBe(100_000);
    expect(dueTracks(s, 1, 100_000 + 59_999)).toEqual([]);
    expect(dueTracks(s, 1, 160_000)).toEqual([1]);
  });
});

describe('protectMe (no avatar of the main user yet)', () => {
  it('a track decided as the user is not rebound by stranger or person verdicts', () => {
    let r = decide(decided(1, { kind: 'me' }, 0), 1, stranger(), 60_000, { protectMe: true });
    r = decide(r.state, 1, stranger(), 120_000, { protectMe: true });
    r = decide(r.state, 1, sure('p1'), 180_000, { protectMe: true });
    r = decide(r.state, 1, sure('p1'), 240_000, { protectMe: true });
    expect(r.changed).toBeNull();
    expect(r.state.byTrack[1]).toMatchObject({ decided: { kind: 'me' }, pending: null, decidedAt: 240_000 });
  });
  it('without protection two stranger rechecks rebind the user', () => {
    let r = decide(decided(1, { kind: 'me' }, 0), 1, stranger(), 60_000);
    r = decide(r.state, 1, stranger(), 120_000);
    expect(r.changed).toEqual({ kind: 'stranger' });
  });
  it('protection only concerns tracks decided as the user', () => {
    let r = decide(decided(2, { kind: 'person', personId: 'p1' }, 0), 2, stranger(), 30_000, { protectMe: true });
    r = decide(r.state, 2, stranger(), 60_000, { protectMe: true });
    expect(r.changed).toEqual({ kind: 'stranger' });
  });
});

it('top-1 jumping between p2 and p3 resets the pending count (no rebind)', () => {
  let r = decide(decided(7, { kind: 'person', personId: 'p1' }, 0), 7, sure('p2'), 30_000);
  r = decide(r.state, 7, sure('p3'), 60_000);
  r = decide(r.state, 7, sure('p2'), 90_000);
  r = decide(r.state, 7, sure('p3'), 120_000);
  expect(r.changed).toBeNull();
  expect(r.state.byTrack[7].decided).toEqual({ kind: 'person', personId: 'p1' });
  expect(r.state.byTrack[7].pending).toEqual({ binding: { kind: 'person', personId: 'p3' }, count: 1 });
});

describe('meTaken (another kept track is already the user)', () => {
  it('a sure-me verdict draws no conclusion for this track', () => {
    let s = resetFrameRec(1);
    for (let i = 0; i < 3; i++) s = addSamples(s, [face(2)], [2]);
    const r = decide(s, 2, sure(me), 1000, { meTaken: true });
    expect(r.changed).toBeNull();
    expect(r.state.byTrack[2].decided).toBeNull();
  });
  it('does not rebind a friend to the user', () => {
    let r = decide(decided(2, { kind: 'person', personId: 'p1' }, 0), 2, sure(me), 30_000, { meTaken: true });
    r = decide(r.state, 2, sure(me), 60_000, { meTaken: true });
    expect(r.changed).toBeNull();
    expect(r.state.byTrack[2].decided).toEqual({ kind: 'person', personId: 'p1' });
  });
  it('other verdicts still bind', () => {
    let s = resetFrameRec(1);
    for (let i = 0; i < 3; i++) s = addSamples(s, [face(2)], [2]);
    expect(decide(s, 2, sure('p1'), 1000, { meTaken: true }).changed).toEqual({ kind: 'person', personId: 'p1' });
  });
});
