import type { FaceVerdict } from './classify';
import {
  greetingText,
  hasRecognizedPresent,
  markGreeted,
  markSeen,
  mergeRecognition,
  mergeRecognitionWithLabels,
  newSession,
  pickGreeting,
  recognizedPresentPeople,
  facesInView,
  recordAutoSave,
  refreshMentioned,
  touchInView,
  shouldAutoSave,
  attachCrop,
  autoSaveTarget,
  removeFace,
  type RecognizedFace,
} from './sessionFaces';

const unit = (deg: number) => new Float32Array([Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)]);

function face(over: Partial<FaceVerdict> & { deg?: number } = {}): RecognizedFace {
  const { deg = 0, ...rest } = over;
  return {
    kind: 'sure',
    personId: 'p1',
    score: 0.6,
    index: 0,
    isMe: false,
    scores: [],
    embedding: unit(deg),
    cropUri: `file:///tmp/${deg}.jpg`,
    ...rest,
  };
}

describe('mergeRecognition', () => {
  it('frame verdicts merge without a crop', () => {
    const { cropUri: _crop, ...verdict } = face();
    const s = mergeRecognition(newSession('s1'), 's1', [{ ...verdict, embedding: unit(1) }], 0);
    expect(s.faces).toHaveLength(1);
    expect(s.faces[0].cropUri).toBeUndefined();
  });

  it('a frame verdict keeps the crop of an earlier photo of the same face', () => {
    const { cropUri: _crop, ...verdict } = face();
    let s = mergeRecognition(newSession('s1'), 's1', [face()], 0);
    s = mergeRecognition(s, 's1', [{ ...verdict, score: 0.7 }], 100);
    expect(s.faces).toHaveLength(1);
    expect(s.faces[0]).toMatchObject({ label: 'f1', cropUri: 'file:///tmp/0.jpg', score: 0.7, seenAt: 100 });
  });

  it('gives each new face a label', () => {
    const s = mergeRecognition(newSession('s1'), 's1', [face(), face({ personId: 'p2', index: 1 })], 100);
    expect(s.faces.map((f) => [f.label, f.personId])).toEqual([
      ['f1', 'p1'],
      ['f2', 'p2'],
    ]);
  });

  it('drops the user', () => {
    const s = mergeRecognition(newSession('s1'), 's1', [face({ personId: 'me', isMe: true })], 100);
    expect(s.faces).toEqual([]);
  });

  it('keeps the label of a person seen again and updates the time', () => {
    let s = mergeRecognition(newSession('s1'), 's1', [face({ kind: 'maybe', score: 0.35 })], 100);
    s = mergeRecognition(s, 's1', [face({ score: 0.7 })], 200);
    expect(s.faces).toHaveLength(1);
    expect(s.faces[0]).toMatchObject({ label: 'f1', kind: 'sure', score: 0.7, seenAt: 200 });
  });

  it('recognizes the same stranger again', () => {
    const stranger = (deg: number) => face({ kind: 'stranger', personId: null, score: 0.1, deg });
    let s = mergeRecognition(newSession('s1'), 's1', [stranger(0)], 100);
    s = mergeRecognition(s, 's1', [stranger(20)], 200);
    expect(s.faces.map((f) => f.label)).toEqual(['f1']);
    s = mergeRecognition(s, 's1', [stranger(90)], 300);
    expect(s.faces.map((f) => f.label)).toEqual(['f1', 'f2']);
  });

  it('ignores results of another chat session', () => {
    const s = newSession('s2');
    expect(mergeRecognition(s, 's1', [face()], 100)).toBe(s);
  });
});

describe('facesInView and markSeen', () => {
  it('keeps mentioned faces in view but flags them, so a correction can still name them', () => {
    let s = mergeRecognition(newSession('s1'), 's1', [face(), face({ personId: 'p2', index: 1 })], 100);
    expect(facesInView(s, 200).map((f) => [f.label, f.mentioned])).toEqual([
      ['f1', false],
      ['f2', false],
    ]);
    s = markSeen(s, ['f1', 'f9']);
    expect(facesInView(s, 200).map((f) => [f.label, f.mentioned])).toEqual([
      ['f1', true],
      ['f2', false],
    ]);
    expect(s.mentionedPeople).toEqual(['p1']);
  });

  it('keeps a face the tracker still sees even when recognized long ago', () => {
    const s = mergeRecognition(newSession('s1'), 's1', [face(), face({ personId: 'p2', index: 1 })], 0);
    const later = 40 * 60_000;
    expect(facesInView(s, later, ['f2']).map((f) => [f.label, f.presentNow])).toEqual([['f2', true]]);
  });

  it('drops faces not seen for 30 minutes', () => {
    const s = mergeRecognition(newSession('s1'), 's1', [face()], 0);
    expect(facesInView(s, 30 * 60_000 + 1)).toEqual([]);
  });
});

describe('shouldAutoSave', () => {
  const s = mergeRecognition(newSession('s1'), 's1', [face()], 100);
  const f = s.faces[0];

  it('saves a recognized face that adds something new', () => {
    expect(shouldAutoSave(f, s, [{ singleFace: true, embedding: unit(60) }])).toBe(true);
  });

  it('does not save an uncertain face', () => {
    expect(shouldAutoSave({ ...f, kind: 'maybe' }, s, [])).toBe(false);
  });

  it('saves at most one face per person per chat', () => {
    expect(shouldAutoSave(f, recordAutoSave(s, 'f1', 'p1', 'ph1'), [])).toBe(false);
  });

  it('does not save when the person has five single-face avatars', () => {
    const five = Array.from({ length: 5 }, () => ({ singleFace: true, embedding: unit(90) }));
    expect(shouldAutoSave(f, s, five)).toBe(false);
  });

  it('does not save a face almost the same as an avatar', () => {
    expect(shouldAutoSave(f, s, [{ singleFace: true, embedding: unit(10) }])).toBe(false);
  });

  it('remembers which photo was saved for a label', () => {
    expect(recordAutoSave(s, 'f1', 'p1', 'ph1').autoPhotoByLabel).toEqual({ f1: 'ph1' });
  });
});

describe('hasRecognizedPresent', () => {
  const s = mergeRecognition(
    newSession('s1'),
    's1',
    [face(), face({ kind: 'stranger', personId: null, deg: 90, index: 1 })],
    1000
  );

  it('is true when a recognized person is in view right now', () => {
    expect(hasRecognizedPresent(s, 2000, ['f1'])).toBe(true);
  });

  it('is false when only a stranger is in view', () => {
    expect(hasRecognizedPresent(s, 2000, ['f2'])).toBe(false);
  });

  it('is false when the recognized person was only seen earlier', () => {
    expect(hasRecognizedPresent(s, 2000, [])).toBe(false);
  });

  it('is false when the tracker label belongs to no face of this session (a new session)', () => {
    expect(hasRecognizedPresent(newSession('s2'), 2000, ['f1'])).toBe(false);
  });
});

describe('recognizedPresentPeople', () => {
  const s = mergeRecognition(
    newSession('s1'),
    's1',
    [
      face(),
      face({ kind: 'maybe', personId: 'p2', score: 0.35, deg: 90, index: 1 }),
      face({ kind: 'stranger', personId: null, deg: 180, index: 2 }),
    ],
    1000
  );

  it('lists the people surely recognized in view right now, not maybes or strangers', () => {
    expect(recognizedPresentPeople(s, 2000, ['f1', 'f2', 'f3'])).toEqual(['p1']);
  });

  it('leaves out people seen earlier but not in view now', () => {
    expect(recognizedPresentPeople(s, 2000, [])).toEqual([]);
  });
});

describe('pickGreeting', () => {
  const s = mergeRecognition(newSession('s1'), 's1', [face()], 1000);

  it('greets a recognized person after five quiet seconds', () => {
    expect(pickGreeting(s, 6000, 0, false, ['f1'])?.label).toBe('f1');
  });

  it('waits for five seconds after the last activity', () => {
    expect(pickGreeting(s, 6000, 2000, false, ['f1'])).toBeNull();
  });

  it('does not greet while busy', () => {
    expect(pickGreeting(s, 6000, 0, true, ['f1'])).toBeNull();
  });

  it('greets each person once', () => {
    expect(pickGreeting(markGreeted(s, 'f1'), 6000, 0, false, ['f1'])).toBeNull();
  });

  it('does not greet someone already mentioned', () => {
    expect(pickGreeting(markSeen(s, ['f1']), 6000, 0, false, ['f1'])).toBeNull();
  });

  it('does not greet an uncertain face', () => {
    const maybe = mergeRecognition(newSession('s1'), 's1', [face({ kind: 'maybe', score: 0.35 })], 1000);
    expect(pickGreeting(maybe, 6000, 0, false, ['f1'])).toBeNull();
  });

  it('does not greet someone who is no longer in view', () => {
    expect(pickGreeting(s, 6000, 0, false, [])).toBeNull();
  });

  it('does not greet again when a greeted person comes back', () => {
    // Greeted, left the view, then recognized again: the same person keeps label f1
    const back = mergeRecognitionWithLabels(markGreeted(s, 'f1'), 's1', [face()], 60_000);
    expect(back.labels).toEqual(['f1']);
    expect(pickGreeting(back.state, 66_000, 0, false, ['f1'])).toBeNull();
  });

  it('greets a person still in view even when recognized more than five minutes ago', () => {
    expect(pickGreeting(s, 1000 + 6 * 60_000, 0, false, ['f1'])?.label).toBe('f1');
  });
});

describe('greetingText', () => {
  it('uses the name in a template', () => {
    expect(greetingText('小雨', 0)).toBe('小雨来啦!');
    expect(greetingText('小雨', 4)).toBe('嗨,小雨~');
  });
});

describe('mergeRecognitionWithLabels', () => {
  it('returns the labels of the faces in this photo, not the user', () => {
    const before = mergeRecognition(newSession('s1'), 's1', [face({ personId: 'p2' })], 50);
    const { state, labels } = mergeRecognitionWithLabels(
      before,
      's1',
      [face({ personId: 'p2' }), face({ personId: null, kind: 'stranger', deg: 90, index: 1 }), face({ personId: 'me', isMe: true, index: 2 })],
      100
    );
    expect(labels).toEqual(['f1', 'f2']);
    expect(state.faces.map((f) => f.label)).toEqual(['f1', 'f2']);
  });

  it('returns no labels for a photo from an old session', () => {
    expect(mergeRecognitionWithLabels(newSession('s1'), 's0', [face()], 100).labels).toEqual([]);
  });
});

describe('facesInView with the people present now', () => {
  it('flags the faces in view right now', () => {
    const s = mergeRecognition(newSession('s1'), 's1', [face(), face({ personId: 'p2', index: 1 })], 100);
    expect(facesInView(s, 100, ['f2']).map((f) => [f.label, f.presentNow])).toEqual([
      ['f1', false],
      ['f2', true],
    ]);
  });
});

describe('short-term people', () => {
  const s = mergeRecognition(newSession('s1'), 's1', [face()], 0);
  it('keeps a person seen in the last 30 minutes, drops one after', () => {
    expect(facesInView(s, 29 * 60_000).map((f) => f.label)).toEqual(['f1']);
    expect(facesInView(s, 31 * 60_000)).toEqual([]);
  });
  it('a person still in view never expires and leaves the clock at the moment they leave', () => {
    const stayed = touchInView(s, ['f1'], 40 * 60_000);
    expect(facesInView(stayed, 65 * 60_000).map((f) => f.lastInViewAt)).toEqual([40 * 60_000]);
  });
  it('a mention restarts the 30 minutes but keeps the last time in view', () => {
    const talked = refreshMentioned(s, ['p1'], 20 * 60_000);
    const [f] = facesInView(talked, 45 * 60_000);
    expect(f.lastInViewAt).toBe(0);
    expect(f.refreshedAt).toBe(20 * 60_000);
  });
});

describe('autoSaveTarget', () => {
  const s = mergeRecognition(newSession('s1'), 's1', [face()], 100);

  it('gives the face while it is still the same sure person of the same session', () => {
    expect(autoSaveTarget(s, 'f1', { sessionId: 's1', personId: 'p1' })?.label).toBe('f1');
  });

  it('gives null after the session changed, the face was reassigned or became unsure', () => {
    expect(autoSaveTarget({ ...s, sessionId: 's2' }, 'f1', { sessionId: 's1', personId: 'p1' })).toBeNull();
    const reassigned = { ...s, faces: s.faces.map((f) => ({ ...f, personId: 'p2' })) };
    expect(autoSaveTarget(reassigned, 'f1', { sessionId: 's1', personId: 'p1' })).toBeNull();
    const unsure = { ...s, faces: s.faces.map((f) => ({ ...f, kind: 'maybe' as const })) };
    expect(autoSaveTarget(unsure, 'f1', { sessionId: 's1', personId: 'p1' })).toBeNull();
    expect(autoSaveTarget(s, 'f9', { sessionId: 's1', personId: 'p1' })).toBeNull();
  });
});

describe('attachCrop', () => {
  const { cropUri: _crop, ...verdict } = face();
  const s = mergeRecognition(newSession('s1'), 's1', [verdict], 100);

  it('attaches the crop to the face of the same session that has none', () => {
    const r = attachCrop(s, 's1', 'f1', 'file:///new.jpg');
    expect(r.kept).toBe(true);
    expect(r.state.faces[0].cropUri).toBe('file:///new.jpg');
  });

  it('does not attach in another session (labels restart) or over an existing crop', () => {
    const other = attachCrop({ ...s, sessionId: 's2' }, 's1', 'f1', 'file:///new.jpg');
    expect(other.kept).toBe(false);
    expect(other.state.faces[0].cropUri).toBeUndefined();
    const withCrop = { ...s, faces: s.faces.map((f) => ({ ...f, cropUri: 'file:///old.jpg' })) };
    const r = attachCrop(withCrop, 's1', 'f1', 'file:///new.jpg');
    expect(r.kept).toBe(false);
    expect(r.state.faces[0].cropUri).toBe('file:///old.jpg');
  });
});

describe('removeFace', () => {
  it('drops the face and every mark of its label', () => {
    let s = mergeRecognition(newSession('s1'), 's1', [face({ kind: 'stranger', personId: null }), face({ personId: 'p2', index: 1, deg: 90 })], 0);
    s = markGreeted(markSeen(s, ['f1']), 'f1');
    s = recordAutoSave(s, 'f1', 'p1', 'ph1');
    const r = removeFace(s, 'f1');
    expect(r.faces.map((f) => f.label)).toEqual(['f2']);
    expect(r.mentioned).not.toContain('f1');
    expect(r.greeted).not.toContain('f1');
    expect(r.autoPhotoByLabel).toEqual({});
    expect(r.nextLabel).toBe(s.nextLabel);
  });

  it('an unknown label changes nothing', () => {
    const s = mergeRecognition(newSession('s1'), 's1', [face()], 0);
    expect(removeFace(s, 'f9')).toBe(s);
  });
});
