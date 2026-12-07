import type { Person } from '../people/types';
import { initialEmotionStabilizer } from './emotionStabilizer';
import {
  lookBlockedByTracks,
  meAloneInTracks,
  mergePresentFaces,
  nameForFace,
  presentFacesFromTracks,
  trackableFaces,
  unrecognizedOthersCount,
  userEmotionFromTracks,
} from './presentPeople';
import type { Track } from './trackReducer';
import type { FaceSample } from './types';

const person = (id: string, name: string): Person => ({
  id,
  isMe: false,
  aliases: [],
  fields: { name: { value: name } } as Person['fields'],
  createdAt: 0,
  updatedAt: 0,
  lastMentionedAt: null,
});

const track = (over: Partial<Track>): Track => ({
  trackingId: 1,
  box: { x: 0, y: 0, width: 0.1, height: 0.1 },
  firstSeenAt: 0,
  lastSeenAt: 0,
  isMe: false,
  faceLabel: null,
  emotion: initialEmotionStabilizer,
  ...over,
});

const face = (trackingId: number): FaceSample => ({
  trackingId,
  box: { x: 0, y: 0, width: 0.1, height: 0.1 },
  smilingProbability: 0,
  avgEyeOpen: 1,
  yaw: 0,
  pitch: 0,
  roll: 0,
});

describe('nameForFace', () => {
  const faces = [
    { label: 'f1', personId: 'p1' },
    { label: 'f2', personId: null },
    { label: 'f3', personId: 'gone' },
  ];
  const people = [person('p1', 'Tracy')];

  it('uses the name of the person bound to the face', () => {
    expect(nameForFace('f1', faces, people)).toBe('Tracy');
  });

  it('strangers, unknown labels and deleted people are a stranger', () => {
    expect(nameForFace('f2', faces, people)).toBe('一个陌生人');
    expect(nameForFace('f9', faces, people)).toBe('一个陌生人');
    expect(nameForFace('f3', faces, people)).toBe('一个陌生人');
    expect(nameForFace('', faces, people)).toBe('一个陌生人');
  });
});

describe('trackableFaces', () => {
  it('drops faces without a tracking id', () => {
    expect(trackableFaces([face(-1), face(3), face(-1)]).map((f) => f.trackingId)).toEqual([3]);
  });
});

describe('track selectors', () => {
  const joy = { ...initialEmotionStabilizer, current: 'joy' as const };
  const tracks = [
    track({ trackingId: 1, isMe: true, emotion: joy }),
    track({ trackingId: 2, faceLabel: 'f1', emotion: joy }),
    track({ trackingId: 3 }),
    track({ trackingId: 4, faceLabel: 'f1' }),
  ];

  it('present faces are the labelled tracks, one per label', () => {
    expect(presentFacesFromTracks(tracks)).toEqual([{ faceLabel: 'f1', emotion: 'joy' }]);
  });

  it('user emotion comes from the isMe track only', () => {
    expect(userEmotionFromTracks(tracks)).toBe('joy');
    expect(userEmotionFromTracks(tracks.slice(1))).toBeNull();
  });

  it('a lone face never blocks look, recognized or not', () => {
    expect(lookBlockedByTracks([tracks[1]])).toBe(false); // someone else, alone
    expect(lookBlockedByTracks([{ ...tracks[1], faceLabel: null }])).toBe(false); // unrecognized, alone
    expect(lookBlockedByTracks([])).toBe(false);
  });
  it('two or more faces block look when one of them is not the user', () => {
    expect(lookBlockedByTracks(tracks)).toBe(true); // user + someone
    expect(lookBlockedByTracks([tracks[1], { ...tracks[1], trackingId: 99, faceLabel: null }])).toBe(true);
  });

  it('counts tracked others without a label, never the user or labelled ones', () => {
    expect(unrecognizedOthersCount(tracks)).toBe(1);
    expect(unrecognizedOthersCount([tracks[0], tracks[1]])).toBe(0);
  });
});

describe('mergePresentFaces', () => {
  it('keeps tracked faces first and adds photo labels as neutral, without duplicates', () => {
    expect(
      mergePresentFaces([{ faceLabel: 'f1', emotion: 'joy' }], ['f1', 'f2', 'f2'])
    ).toEqual([
      { faceLabel: 'f1', emotion: 'joy' },
      { faceLabel: 'f2', emotion: 'neutral' },
    ]);
  });

  it('no photo labels', () => {
    expect(mergePresentFaces([{ faceLabel: 'f1', emotion: 'joy' }], null)).toEqual([
      { faceLabel: 'f1', emotion: 'joy' },
    ]);
  });
});

describe('meAloneInTracks', () => {
  it('is true only for exactly one tracked face that is the user', () => {
    expect(meAloneInTracks([track({ isMe: true })])).toBe(true);
    expect(meAloneInTracks([])).toBe(false);
    expect(meAloneInTracks([track({ isMe: false })])).toBe(false);
    expect(meAloneInTracks([track({ isMe: true }), track({ trackingId: 2, isMe: false })])).toBe(false);
  });
});
