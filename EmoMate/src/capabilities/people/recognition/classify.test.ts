import { assignFaces, classifyScores, scorePeople } from './classify';
import type { GalleryFace } from './gallery';

/** Unit vector at an angle: cosine of two of them is cos(difference) */
const unit = (deg: number) => new Float32Array([Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)]);
const g = (personId: string | null, deg: number, photoId = `${personId}${deg}`): GalleryFace => ({
  photoId,
  faceIndex: 0,
  personId,
  embedding: unit(deg),
});

describe('scorePeople', () => {
  it('takes the best avatar per person, best first', () => {
    const scores = scorePeople(unit(0), [g('p1', 80), g('p1', 10), g('me', 60)]);
    expect(scores.map((s) => s.personId)).toEqual(['p1', 'me']);
    expect(scores[0].score).toBeCloseTo(Math.cos((10 * Math.PI) / 180));
  });

  it('ignores faces with no owner', () => {
    expect(scorePeople(unit(0), [g(null, 0)])).toEqual([]);
  });
});

describe('classifyScores', () => {
  it('is sure with a high score and a clear lead', () => {
    expect(classifyScores([{ personId: 'p1', score: 0.5 }, { personId: 'p2', score: 0.2 }])).toEqual({
      kind: 'sure',
      personId: 'p1',
      score: 0.5,
    });
  });

  it('is only maybe when the runner-up is close', () => {
    expect(classifyScores([{ personId: 'p1', score: 0.5 }, { personId: 'p2', score: 0.45 }]).kind).toBe('maybe');
  });

  it('is maybe between the two thresholds', () => {
    expect(classifyScores([{ personId: 'p1', score: 0.35 }])).toEqual({ kind: 'maybe', personId: 'p1', score: 0.35 });
  });

  it('is a stranger when everyone scores low', () => {
    expect(classifyScores([{ personId: 'p1', score: 0.29 }])).toEqual({ kind: 'stranger', personId: null, score: 0.29 });
  });

  it('is a stranger with an empty gallery', () => {
    expect(classifyScores([])).toEqual({ kind: 'stranger', personId: null, score: 0 });
  });
});

describe('assignFaces', () => {
  const gallery = [g('me', 0), g('p1', 90)];

  it('marks the face recognized as the user', () => {
    const v = assignFaces(
      [
        { embedding: unit(5), clear: true },
        { embedding: unit(85), clear: true },
      ],
      gallery,
      'front'
    );
    expect(v.map((x) => [x.index, x.isMe, x.personId])).toEqual([
      [0, true, 'me'],
      [1, false, 'p1'],
    ]);
  });

  it('on the front camera treats the face most like the user as the user', () => {
    // Neither face is sure to be "me"; the one at 40 degrees is closest
    const v = assignFaces(
      [
        { embedding: unit(150), clear: true },
        { embedding: unit(40), clear: true },
      ],
      gallery,
      'front'
    );
    expect(v.find((x) => x.isMe)?.index).toBe(1);
  });

  it('on the front camera without any avatar of the user takes the largest face', () => {
    const v = assignFaces(
      [
        { embedding: unit(200), clear: true },
        { embedding: unit(250), clear: true },
      ],
      [g('p1', 90)],
      'front'
    );
    expect(v.find((x) => x.isMe)?.index).toBe(0);
  });

  it('does not assume the user is there on the back camera', () => {
    const v = assignFaces([{ embedding: unit(150), clear: true }], gallery, 'back');
    expect(v[0].isMe).toBe(false);
  });

  it('drops faces that are not clear', () => {
    const v = assignFaces(
      [
        { embedding: unit(0), clear: true },
        { embedding: unit(90), clear: false },
      ],
      gallery,
      'front'
    );
    expect(v.map((x) => x.index)).toEqual([0]);
  });
});
