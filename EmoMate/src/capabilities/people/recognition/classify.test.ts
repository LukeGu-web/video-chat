import { ME_ID } from '../types';
import { acceptSelfAvatarFace, assignFaces, classifyScores, isSureMe, scorePeople } from './classify';
import type { GalleryFace } from './gallery';
import { SELF_AVATAR_MIN_SCORE } from './recognitionConfig';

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
  const clear = (embedding: Float32Array) => ({ embedding, clear: true });
  /** A face scoring `score` against an avatar at 0 degrees */
  const vecNear = (score: number) => unit((Math.acos(score) * 180) / Math.PI);
  const galleryWithMe = () => [g('me', 0)];

  it('marks the face recognized as the user', () => {
    const v = assignFaces([clear(unit(5)), clear(unit(85))], gallery);
    expect(v.map((x) => [x.index, x.isMe, x.personId])).toEqual([
      [0, true, 'me'],
      [1, false, 'p1'],
    ]);
  });

  it('no fallback: on a front photo nobody is the user unless sure', () => {
    const v = assignFaces([clear(vecNear(0.35))], galleryWithMe());
    expect(v[0].kind).toBe('maybe');
    expect(v[0].isMe).toBe(false);
  });

  it('no fallback with several faces, none of them sure to be the user', () => {
    const v = assignFaces([clear(unit(150)), clear(unit(45))], gallery);
    expect(v.map((x) => x.kind)).toEqual(['sure', 'maybe']);
    expect(v.some((x) => x.isMe)).toBe(false);
  });

  it('no fallback without any avatar of the user', () => {
    const v = assignFaces([clear(unit(200)), clear(unit(250))], [g('p1', 90)]);
    expect(v.some((x) => x.isMe)).toBe(false);
  });

  it('drops faces that are not clear', () => {
    const v = assignFaces(
      [
        { embedding: unit(0), clear: true },
        { embedding: unit(90), clear: false },
      ],
      gallery
    );
    expect(v.map((x) => x.index)).toEqual([0]);
  });
});

describe('isSureMe', () => {
  it('is true only when the face is surely the main user', () => {
    expect(isSureMe(unit(0), [g(ME_ID, 5), g('p1', 80)])).toBe(true);
    expect(isSureMe(unit(0), [g('p1', 5), g(ME_ID, 80)])).toBe(false); // someone else
    expect(isSureMe(unit(0), [g(ME_ID, 5), g('p1', 8)])).toBe(false); // no clear lead: maybe
    expect(isSureMe(unit(0), [])).toBe(false);
  });
});

describe('acceptSelfAvatarFace', () => {
  it('with avatars of the main user: only a face surely the main user', () => {
    expect(acceptSelfAvatarFace(unit(0), [g(ME_ID, 5), g('p1', 80)])).toBe(true);
    expect(acceptSelfAvatarFace(unit(0), [g('p1', 5), g(ME_ID, 80)])).toBe(false);
  });
  it('with avatars of the main user: a sure match below SELF_AVATAR_MIN_SCORE is not saved (single-person gallery)', () => {
    // Only the main user in the gallery: no runner-up, so the margin protects nothing
    const at = (score: number) => unit((Math.acos(score) * 180) / Math.PI);
    expect(acceptSelfAvatarFace(at(0.45), [g(ME_ID, 0)])).toBe(false);
    expect(acceptSelfAvatarFace(at(SELF_AVATAR_MIN_SCORE - 0.01), [g(ME_ID, 0)])).toBe(false);
    expect(acceptSelfAvatarFace(at(SELF_AVATAR_MIN_SCORE + 0.01), [g(ME_ID, 0)])).toBe(true);
    expect(isSureMe(at(0.45), [g(ME_ID, 0)])).toBe(true); // binding rules unchanged
  });
  it('without any avatar of the main user (right after the first-meeting avatar, before the gallery sync): the picked face is accepted', () => {
    expect(acceptSelfAvatarFace(unit(0), [])).toBe(true);
    expect(acceptSelfAvatarFace(unit(0), [g('p1', 80)])).toBe(true);
  });
});
