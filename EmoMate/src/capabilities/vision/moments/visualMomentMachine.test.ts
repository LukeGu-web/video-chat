import {
  initialVisualMomentState,
  visualMomentReducer,
  type MomentTimer,
  type VisualMomentEffect,
  type VisualMomentEvent,
  type VisualMomentState,
} from './visualMomentMachine';

function run(
  events: VisualMomentEvent[],
  from: VisualMomentState = initialVisualMomentState
): { state: VisualMomentState; effects: VisualMomentEffect[] } {
  let state = from;
  let effects: VisualMomentEffect[] = [];
  for (const event of events) {
    const out = visualMomentReducer(state, event);
    state = out.state;
    effects = out.effects;
  }
  return { state, effects };
}

const flip = (position: 'front' | 'back', now = 0): VisualMomentEvent => ({
  type: 'CAMERA_FLIPPED',
  position,
  now,
});
const face = (present: boolean, now: number): VisualMomentEvent => ({
  type: 'FACE_PRESENCE',
  present,
  now,
});
const timer = (t: MomentTimer, now = 0): VisualMomentEvent => ({ type: 'TIMER_FIRED', timer: t, now });
const captured = (momentId: string, now: number): VisualMomentEvent => ({
  type: 'PHOTO_CAPTURED',
  momentId,
  trigger: 'flip',
  photoUri: `file://${momentId}.jpg`,
  now,
});

const captures = (effects: VisualMomentEffect[]) => effects.filter((e) => e.type === 'capture');

describe('visualMomentReducer', () => {
  it('flips to back, waits to settle, then captures', () => {
    const flipped = run([flip('back', 0)]);
    expect(flipped.effects).toContainEqual({ type: 'scheduleTimer', timer: 'settle', delayMs: 1000 });

    const settled = run([timer('settle', 1000)], flipped.state);
    expect(settled.effects).toContainEqual({ type: 'capture', momentId: 'm1000', trigger: 'flip' });
    expect(settled.state.pending).toBeNull();
  });

  it('flipping back to front produces no moment', () => {
    const out = run([flip('back', 0), flip('front', 500)]);
    expect(captures(out.effects)).toEqual([]);
    expect(out.effects).toContainEqual({ type: 'clearTimer', timer: 'settle' });
    expect(captures(run([timer('settle', 1000)], out.state).effects)).toEqual([]);
  });

  it('counts an occlusion only after the face was visible for 3s', () => {
    const tooSoon = run([face(true, 0), face(false, 2999)]);
    expect(tooSoon.effects).toEqual([]);

    const occluded = run([face(true, 0), face(false, 3000)]);
    expect(occluded.effects).toContainEqual({ type: 'scheduleTimer', timer: 'settle', delayMs: 1000 });
    const settled = run([timer('settle', 4000)], occluded.state);
    expect(settled.effects).toContainEqual({ type: 'capture', momentId: 'm4000', trigger: 'occlusion' });
  });

  it('cancels a pending occlusion when the face comes back', () => {
    const back = run([face(true, 0), face(false, 3000), face(true, 3500)]);
    expect(back.effects).toContainEqual({ type: 'clearTimer', timer: 'settle' });
    expect(captures(run([timer('settle', 4000)], back.state).effects)).toEqual([]);
  });

  it('ignores face events on the back camera', () => {
    const onBack = run([flip('back', 0), timer('settle', 1000)]).state;
    const out = run([face(true, 2000), face(false, 7000)], onBack);
    expect(out.effects).toEqual([]);
  });

  it('drops the same trigger within the 5s cooldown', () => {
    const first = run([flip('back', 0), timer('settle', 1000), flip('front', 2000), flip('back', 3000)]).state;
    expect(captures(run([timer('settle', 4000)], first).effects)).toEqual([]);
    expect(captures(run([timer('settle', 6001)], first).effects)).toHaveLength(1);
  });

  it('schedules a background observation for a captured photo', () => {
    const out = run([captured('m1000', 1500)]);
    expect(out.state.moments[out.state.moments.length - 1]).toMatchObject({ id: 'm1000', used: false });
    expect(out.effects).toContainEqual({ type: 'scheduleTimer', timer: 'observe:m1000', delayMs: 8000 });
  });

  it('observes an unused moment in the background once', () => {
    const first = run([captured('m1000', 1500), timer('observe:m1000', 9500)]);
    expect(first.effects).toEqual([{ type: 'observeInBackground', momentId: 'm1000' }]);
    expect(first.state.moments[0].used).toBe(true);
    expect(run([timer('observe:m1000', 9600)], first.state).effects).toEqual([]);
  });

  // Review Focus 4: used just before the observe timer fires
  it('does not observe a moment that an utterance already used', () => {
    const used = run([captured('m1000', 1500), { type: 'MOMENT_USED', momentId: 'm1000' }]);
    expect(used.effects).toContainEqual({ type: 'clearTimer', timer: 'observe:m1000' });
    expect(run([timer('observe:m1000', 9500)], used.state).effects).toEqual([]);
  });

  it('keeps at most 10 moments', () => {
    const events = Array.from({ length: 12 }, (_, i) => captured(`m${i}`, i));
    const out = run(events);
    expect(out.state.moments).toHaveLength(10);
    expect(out.state.moments[0].id).toBe('m2');
  });

  it('ignores a failed photo', () => {
    const out = run([{ type: 'PHOTO_FAILED', momentId: 'm1' }]);
    expect(out.effects).toEqual([]);
    expect(out.state.moments).toEqual([]);
  });
});
