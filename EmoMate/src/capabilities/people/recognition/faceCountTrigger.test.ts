import { initialTriggerState, onFaceCount, type TriggerState } from './faceCountTrigger';

/** Feeds face counts at times and returns the times at which a recognition fired */
function run(events: [number, number][], start: TriggerState = initialTriggerState) {
  let state = start;
  const fired: number[] = [];
  for (const [now, count] of events) {
    const r = onFaceCount(state, count, now);
    state = r.state;
    if (r.fire) fired.push(now);
  }
  return { fired, state };
}

describe('onFaceCount', () => {
  it('does not fire for the user alone', () => {
    expect(run([[0, 1], [5000, 1]]).fired).toEqual([]);
  });

  it('fires once a second face has stayed for a second', () => {
    const { fired, state } = run([[0, 2], [500, 2], [1000, 2], [1500, 2]]);
    expect(fired).toEqual([1000]);
    expect(state.baseline).toBe(2);
  });

  it('does not fire for a face that leaves within a second', () => {
    expect(run([[0, 2], [600, 1], [1200, 1]]).fired).toEqual([]);
  });

  it('lowers the baseline when a face leaves', () => {
    const { state } = run([[0, 2], [1000, 2], [2000, 1]]);
    expect(state.baseline).toBe(1);
  });

  it('waits a minute between recognitions', () => {
    const { fired } = run([
      [0, 2],
      [1000, 2],
      [2000, 1],
      [3000, 2],
      [4500, 2],
      [61_000, 2],
    ]);
    expect(fired).toEqual([1000, 61_000]);
  });

  it('fires again for a third face', () => {
    const { fired } = run([[0, 2], [1000, 2], [70_000, 3], [71_000, 3]]);
    expect(fired).toEqual([1000, 71_000]);
  });

  it('restarts the wait when the count changes', () => {
    expect(run([[0, 2], [800, 3], [1500, 3], [1800, 3]]).fired).toEqual([1800]);
  });
});
