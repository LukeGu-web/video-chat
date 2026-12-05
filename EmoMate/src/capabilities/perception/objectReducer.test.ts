import {
  initialObjectState,
  onObjects,
  objectsInView,
  type ObjectState,
} from './objectReducer';
import { OBJECT_GONE_MS } from './perceptionConfig';
import type { ObjectDetection, PerceptionEventDraft } from './types';

const box = { x: 0, y: 0, width: 0.1, height: 0.1 };
const det = (label: string, score = 0.9): ObjectDetection => ({ label, score, box });

function run(
  steps: Array<[number, ObjectDetection[]]>,
  from: ObjectState = initialObjectState,
) {
  let state = from;
  const events: PerceptionEventDraft[] = [];
  for (const [t, d] of steps) {
    const r = onObjects(state, d, t);
    state = r.state;
    events.push(...r.events);
  }
  return { state, events };
}

describe('objectReducer', () => {
  it('label seen in 3 of 3 runs appears once', () => {
    const { events } = run([
      [0, [det('cup')]],
      [1000, [det('cup')]],
      [2000, [det('cup')]],
    ]);
    const appeared = events.filter((e) => e.type === 'object-appeared');
    expect(appeared).toHaveLength(1);
    expect(appeared[0]).toMatchObject({ subjectKey: 'obj:cup', objectLabel: 'cup', at: 1000 });
  });

  it('single detection does not appear', () => {
    const { events } = run([[0, [det('cup')]]]);
    expect(events).toHaveLength(0);
  });

  it('flickering label logs a single appearance', () => {
    const steps: Array<[number, ObjectDetection[]]> = [];
    for (let t = 0; t <= 20000; t += 1000) {
      steps.push([t, (t / 1000) % 2 === 0 ? [det('cup')] : []]);
    }
    const { events } = run(steps);
    expect(events.filter((e) => e.type === 'object-appeared')).toHaveLength(1);
    expect(events.filter((e) => e.type === 'object-gone')).toHaveLength(0);
  });

  it('object-gone after OBJECT_GONE_MS without hits', () => {
    const a = run([
      [0, [det('cup')]],
      [1000, [det('cup')]],
    ]);
    const before = onObjects(a.state, [], 1000 + OBJECT_GONE_MS);
    expect(before.events).toHaveLength(0);
    const after = onObjects(before.state, [], 1000 + OBJECT_GONE_MS + 1);
    expect(after.events).toEqual([
      expect.objectContaining({ type: 'object-gone', subjectKey: 'obj:cup', objectLabel: 'cup' }),
    ]);
    expect(objectsInView(after.state)).toEqual([]);
  });

  it('person and low scores are ignored', () => {
    const { events, state } = run([
      [0, [det('person'), det('cup', 0.3)]],
      [1000, [det('person'), det('cup', 0.3)]],
      [2000, [det('person'), det('cup', 0.3)]],
    ]);
    expect(events).toHaveLength(0);
    expect(objectsInView(state)).toEqual([]);
  });

  it('two cups count as one cup', () => {
    const { events } = run([
      [0, [det('cup'), det('cup')]],
      [1000, [det('cup'), det('cup')]],
    ]);
    expect(events.filter((e) => e.type === 'object-appeared')).toHaveLength(1);
  });

  it('ignores labels without a Chinese name', () => {
    const { events } = run([
      [0, [det('unicorn')]],
      [1000, [det('unicorn')]],
    ]);
    expect(events).toHaveLength(0);
  });

  it('objectsInView lists Chinese names by first appearance', () => {
    const { state } = run([
      [0, [det('cup')]],
      [1000, [det('cup'), det('cell phone')]],
      [2000, [det('cup'), det('cell phone')]],
      [3000, [det('cup'), det('cell phone')]],
    ]);
    expect(objectsInView(state)).toEqual(['杯子', '手机']);
  });
});
