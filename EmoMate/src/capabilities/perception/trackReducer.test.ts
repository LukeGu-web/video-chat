import { RECOGNIZE_RETRY_MS } from './perceptionConfig';
import type { FaceSample, PerceptionEventDraft } from './types';
import {
  initialTrackState,
  matchFacesToTracks,
  onCameraFlipped,
  onFaces,
  onRecognitionStarted,
  onRecognitionSkipped,
  onRecognized,
  RecognizedFace,
  TrackState,
} from './trackReducer';

/** Neutral face by default; x is the left edge of a 0.2 x 0.3 box */
function face(
  id: number,
  x: number,
  opts: Partial<Omit<FaceSample, 'trackingId'>> = {}
): FaceSample {
  return {
    trackingId: id,
    box: { x, y: 0.3, width: 0.2, height: 0.3 },
    smilingProbability: 0.2,
    avgEyeOpen: 0.6,
    mouthAspectRatio: 2.2,
    yaw: 0,
    pitch: 0,
    ...opts,
  };
}

const joy = { smilingProbability: 0.9, avgEyeOpen: 0.8 };

/** Center of the box built by face(id, x) */
function centerOf(x: number) {
  return { x: x + 0.1, y: 0.45 };
}

/** Feed snapshots every `step` ms over [from, to], collecting events and recognize lists */
function run(
  s: TrackState,
  from: number,
  to: number,
  facesAt: (t: number) => FaceSample[],
  step = 100
) {
  const events: PerceptionEventDraft[] = [];
  const recognize: { at: number; ids: number[] }[] = [];
  let state = s;
  for (let t = from; t <= to; t += step) {
    const r = onFaces(state, facesAt(t), t);
    state = r.state;
    events.push(...r.events);
    recognize.push({ at: t, ids: r.recognize });
  }
  return { state, events, recognize };
}

const back: TrackState = { ...initialTrackState, position: 'back' };

/** Back camera: track 2 seen from 0 to 1000, then bound to f1 */
function boundF1(at = 1000) {
  const r = run(back, 0, at, () => [face(2, 0.4)]);
  const started = onRecognitionStarted(r.state, [2]);
  return onRecognized(
    started,
    [2],
    [{ faceLabel: 'f1', isMe: false, center: centerOf(0.4) }],
    at
  );
}

describe('trackReducer', () => {
  it('single front face becomes me and is never recognized', () => {
    const r = run(initialTrackState, 0, 1500, () => [face(1, 0.4)]);
    expect(r.recognize.every((x) => x.ids.length === 0)).toBe(true);
    expect(r.state.tracks).toHaveLength(1);
    expect(r.state.tracks[0].isMe).toBe(true);
  });

  it('second face is recognized after TRACK_STABLE_MS', () => {
    // track 1 established as me first
    let s = onFaces(initialTrackState, [face(1, 0.1)], -500).state;
    const a = onFaces(s, [face(1, 0.1), face(2, 0.6)], 0);
    s = a.state;
    const b = onFaces(s, [face(1, 0.1), face(2, 0.6)], 900);
    const c = onFaces(b.state, [face(1, 0.1), face(2, 0.6)], 1000);
    expect(a.recognize).toEqual([]);
    expect(b.recognize).toEqual([]);
    expect(c.recognize).toEqual([2]);
  });

  it('back camera recognizes a single face', () => {
    const a = onFaces(back, [face(3, 0.4)], 0);
    const b = onFaces(a.state, [face(3, 0.4)], 1000);
    expect(a.recognize).toEqual([]);
    expect(b.recognize).toEqual([3]);
    expect(b.state.tracks[0].isMe).toBe(false);
  });

  it('does not ask again while recognizing', () => {
    const a = onFaces(back, [face(3, 0.4)], 0);
    const s = onRecognitionStarted(a.state, [3]);
    expect(onFaces(s, [face(3, 0.4)], 1000).recognize).toEqual([]);
  });

  it('binding logs person-appeared', () => {
    const r = boundF1();
    expect(r.events).toEqual([
      expect.objectContaining({
        type: 'person-appeared',
        faceLabel: 'f1',
        subjectKey: 'f1',
        at: 1000,
      }),
    ]);
    expect(r.state.tracks[0].faceLabel).toBe('f1');
    expect(r.state.tracks[0].recognizing).toBe(false);
    expect(r.state.tracks[0].recognizeAttempts).toBe(1);
  });

  it('a recognized face flagged isMe makes the track me', () => {
    const a = run(back, 0, 1000, () => [face(2, 0.4)]);
    const r = onRecognized(
      a.state,
      [2],
      [{ faceLabel: null, isMe: true, center: centerOf(0.4) }],
      1000
    );
    expect(r.state.tracks[0].isMe).toBe(true);
    expect(r.state.tracks[0].faceLabel).toBeNull();
    expect(r.events).toEqual([]);
  });

  it('stops asking to recognize after MAX_RECOGNIZE_ATTEMPTS', () => {
    let s = run(back, 0, 1000, () => [face(2, 0.4)]).state;
    s = onRecognized(onRecognitionStarted(s, [2]), [2], null, 1000).state;
    s = onRecognized(onRecognitionStarted(s, [2]), [2], null, 1000 + RECOGNIZE_RETRY_MS).state;
    const r = run(s, 1100 + RECOGNIZE_RETRY_MS, 4000 + 2 * RECOGNIZE_RETRY_MS, () => [face(2, 0.4)]);
    expect(r.recognize.every((x) => x.ids.length === 0)).toBe(true);
    expect(r.state.tracks[0].recognizeAttempts).toBe(2);
    expect(r.state.tracks[0].faceLabel).toBeNull();
  });

  it('a skipped recognition clears the flag without using an attempt', () => {
    const a = run(back, 0, 1000, () => [face(2, 0.4)]);
    const s = onRecognitionSkipped(onRecognitionStarted(a.state, [2]), [2]);
    expect(s.tracks[0].recognizing).toBe(false);
    expect(s.tracks[0].recognizeAttempts).toBe(0);
    expect(onFaces(s, [face(2, 0.4)], 1100).recognize).toEqual([2]);
  });

  it('waits RECOGNIZE_RETRY_MS after a failed attempt before asking again', () => {
    let s = run(back, 0, 1000, () => [face(2, 0.4)]).state;
    s = onRecognized(onRecognitionStarted(s, [2]), [2], null, 1000).state;
    const early = onFaces(s, [face(2, 0.4)], 1000 + RECOGNIZE_RETRY_MS - 100);
    expect(early.recognize).toEqual([]);
    expect(onFaces(early.state, [face(2, 0.4)], 1000 + RECOGNIZE_RETRY_MS).recognize).toEqual([2]);
  });

  it('rebinding the same face within PERSON_LEFT_CONFIRM_MS logs nothing', () => {
    let s = boundF1(1000).state;
    // f1 vanishes at 1100; track dropped after TRACK_LOST_MS
    const gone = run(s, 1100, 4000, () => []);
    expect(gone.state.tracks).toHaveLength(0);
    expect(gone.state.departed).toEqual([
      expect.objectContaining({ faceLabel: 'f1', logged: false }),
    ]);
    // new tracking id at 4100, stable by 5100, bound to f1 then
    const back2 = run(gone.state, 4100, 5100, () => [face(7, 0.5)]);
    expect(back2.recognize[back2.recognize.length - 1].ids).toEqual([7]);
    const rebound = onRecognized(
      onRecognitionStarted(back2.state, [7]),
      [7],
      [{ faceLabel: 'f1', isMe: false, center: centerOf(0.5) }],
      5100
    );
    expect(rebound.events).toEqual([]);
    expect(rebound.state.departed).toEqual([]);
    const later = run(rebound.state, 5200, 20_000, () => [face(7, 0.5)], 500);
    s = later.state;
    expect([...gone.events, ...back2.events, ...later.events]).toEqual([]);
    expect(s.tracks[0].faceLabel).toBe('f1');
  });

  it('person-left after PERSON_LEFT_CONFIRM_MS', () => {
    const s = boundF1(1000).state;
    // last seen at 1000; dropped at 2500; left confirmed at 12500
    const r = run(s, 1100, 20_000, () => []);
    const left = r.events.filter((e) => e.type === 'person-left');
    expect(left).toEqual([
      expect.objectContaining({
        type: 'person-left',
        faceLabel: 'f1',
        subjectKey: 'f1',
        at: 12_500,
      }),
    ]);
    expect(r.events).toHaveLength(1);
  });

  it('camera flip clears tracks without person-left events', () => {
    const s = boundF1(1000).state;
    const flipped = onCameraFlipped(s, 'front', 2000);
    expect(flipped.events).toEqual([
      { type: 'camera-flipped', at: 2000, subjectKey: 'camera', position: 'front' },
    ]);
    expect(flipped.state).toEqual({ position: 'front', tracks: [], departed: [] });
    const r = run(flipped.state, 2100, 20_000, () => [], 500);
    expect(r.events).toEqual([]);
  });

  it('stable emotion change of a recognized face logs emotion-changed', () => {
    // joy from t=0, bound to f1 at 1000, samples at 0 / 2500 / 5000
    const first = run(back, 0, 1000, () => [face(2, 0.4, joy)]);
    const bound = onRecognized(
      onRecognitionStarted(first.state, [2]),
      [2],
      [{ faceLabel: 'f1', isMe: false, center: centerOf(0.4) }],
      1000
    );
    const r = run(bound.state, 1100, 8000, () => [face(2, 0.4, joy)]);
    const changes = [...first.events, ...r.events].filter(
      (e) => e.type === 'emotion-changed'
    );
    expect(changes).toEqual([
      expect.objectContaining({
        type: 'emotion-changed',
        emotion: 'joy',
        faceLabel: 'f1',
        subjectKey: 'f1',
        at: 5000,
      }),
    ]);
  });

  it('emotion of me logs with subjectKey me', () => {
    const r = run(initialTrackState, 0, 6000, () => [face(1, 0.4, joy)]);
    expect(r.events).toEqual([
      expect.objectContaining({ type: 'emotion-changed', emotion: 'joy', subjectKey: 'me' }),
    ]);
  });

  it('unrecognized face emits no emotion events but keeps state', () => {
    const r = run(back, 0, 6000, () => [face(2, 0.4, joy)]);
    expect(r.events).toEqual([]);
    expect(r.state.tracks[0].emotion.current).toBe('joy');
  });

  it('new tracking id bound to a label still held by the old track logs nothing', () => {
    // A (id 2) bound to f1 at 1000, vanishes; B (id 8) appears 100 ms later
    const a = boundF1(1000);
    const appear = run(a.state, 1100, 2100, () => [face(8, 0.42)]);
    expect(appear.recognize[appear.recognize.length - 1].ids).toEqual([8]);
    // B bound to f1 at +1200 from A's last sighting, before A is dropped
    const bound = onRecognized(
      onRecognitionStarted(appear.state, [8]),
      [8],
      [{ faceLabel: 'f1', isMe: false, center: centerOf(0.42) }],
      2200
    );
    expect(bound.state.tracks.map((t) => t.trackingId)).toContain(2);
    const later = run(bound.state, 2300, 20_000, () => [face(8, 0.42)]);
    expect([...appear.events, ...bound.events, ...later.events]).toEqual([]);
    expect(later.state.departed).toEqual([]);
    expect(later.state.tracks).toEqual([
      expect.objectContaining({ trackingId: 8, faceLabel: 'f1' }),
    ]);
  });

  it('front camera: isMe moves to the new lone face after a tracking id change', () => {
    const a = run(initialTrackState, 0, 1000, () => [face(1, 0.4)]);
    expect(a.state.tracks[0].isMe).toBe(true);
    // A vanishes, B appears alone 100 ms later
    const b = run(a.state, 1100, 4000, () => [face(9, 0.42)]);
    expect(b.recognize.every((x) => x.ids.length === 0)).toBe(true);
    expect(b.state.tracks).toEqual([
      expect.objectContaining({ trackingId: 9, isMe: true }),
    ]);
    expect(b.events).toEqual([]);
  });

  it('matchFacesToTracks ignores faces farther than MATCH_MAX_DISTANCE', () => {
    const tracks = [
      { trackingId: 1, box: { x: 0.0, y: 0.3, width: 0.2, height: 0.3 } },
      { trackingId: 2, box: { x: 0.6, y: 0.3, width: 0.2, height: 0.3 } },
    ];
    const near: RecognizedFace = { faceLabel: 'f1', isMe: false, center: { x: 0.75, y: 0.5 } };
    const far: RecognizedFace = { faceLabel: 'f2', isMe: false, center: { x: 0.1, y: 0.95 } };
    const m = matchFacesToTracks([near, far], tracks);
    expect(m.get(2)).toBe(near);
    expect(m.has(1)).toBe(false);
    expect(m.size).toBe(1);
  });

  it('matchFacesToTracks pairs each face with one track, nearest first', () => {
    const tracks = [
      { trackingId: 1, box: { x: 0.3, y: 0.3, width: 0.2, height: 0.3 } },
      { trackingId: 2, box: { x: 0.5, y: 0.3, width: 0.2, height: 0.3 } },
    ];
    const a: RecognizedFace = { faceLabel: 'f1', isMe: false, center: { x: 0.58, y: 0.45 } };
    const b: RecognizedFace = { faceLabel: 'f2', isMe: false, center: { x: 0.45, y: 0.45 } };
    const m = matchFacesToTracks([a, b], tracks);
    expect(m.get(2)).toBe(a);
    expect(m.get(1)).toBe(b);
  });
});
