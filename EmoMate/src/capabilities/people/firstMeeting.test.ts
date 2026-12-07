import {
  firstMeetingLine,
  firstMeetingWaiting,
  holdSilenceTopics,
  silenceTopicsHeld,
  withoutFirstMeetFace,
  initialFirstMeetState,
  recordFirstMeetingAsked,
  shouldStartFirstMeeting,
  firstMeetingOver,
  type FirstMeetState,
} from './firstMeeting';
import {
  FIRST_MEET_GONE_GRACE_MS,
  FIRST_MEET_KEY,
  FIRST_MEET_MAX_PER_DAY,
  FIRST_MEET_RETRY_MS,
  FIRST_MEET_STABLE_MS,
} from './peopleConfig';
import { resolveFaceTags } from './recognition/faceTag';
import { ME_ID } from './types';
import { buildFrameBlock, type FrameInput } from '../prompt/frameBlock';

const today = '2026-12-07';
const tomorrow = '2026-12-08';
const now = 10_000_000;
const fresh: FirstMeetState = initialFirstMeetState;
const stranger = (label: string, sinceMs: number) => ({ label, isMe: false, stranger: true, sinceMs });
const ok = {
  mePhotoCount: 0,
  position: 'front' as const,
  faces: [stranger('f1', 2000)],
  idle: true,
  state: fresh,
  today,
  now,
};
const base: FrameInput = {
  camera: 'front',
  unrecognizedOthers: 0,
  faceEmotion: null,
  objects: [],
  photo: null,
  lookOffered: false,
};

describe('first meeting constants', () => {
  it('match the plan', () => {
    expect(FIRST_MEET_STABLE_MS).toBe(2000);
    expect(FIRST_MEET_RETRY_MS).toBe(3 * 60_000);
    expect(FIRST_MEET_MAX_PER_DAY).toBe(2);
    expect(FIRST_MEET_KEY).toBe('first_meeting_v1');
  });
});

describe('shouldStartFirstMeeting', () => {
  it('starts only with no main avatar, one stranger face on the front camera, idle, stable', () => {
    expect(shouldStartFirstMeeting(ok)).toBe('f1');
    expect(shouldStartFirstMeeting({ ...ok, mePhotoCount: 1 })).toBeNull();
    expect(shouldStartFirstMeeting({ ...ok, position: 'back' })).toBeNull();
    expect(shouldStartFirstMeeting({ ...ok, faces: [stranger('f1', 2000), stranger('f2', 2000)] })).toBeNull();
    expect(shouldStartFirstMeeting({ ...ok, faces: [stranger('f1', 1999)] })).toBeNull();
    expect(shouldStartFirstMeeting({ ...ok, idle: false })).toBeNull();
  });

  it('needs the face to be a stranger with a label, not the user', () => {
    expect(shouldStartFirstMeeting({ ...ok, position: null })).toBeNull();
    expect(shouldStartFirstMeeting({ ...ok, faces: [] })).toBeNull();
    expect(shouldStartFirstMeeting({ ...ok, faces: [{ ...stranger('f1', 5000), isMe: true }] })).toBeNull();
    expect(shouldStartFirstMeeting({ ...ok, faces: [{ ...stranger('f1', 5000), stranger: false }] })).toBeNull();
    expect(shouldStartFirstMeeting({ ...ok, faces: [{ ...stranger('f1', 5000), label: null }] })).toBeNull();
  });

  it('asks at most twice a day, 3 minutes apart', () => {
    const once = recordFirstMeetingAsked(fresh, today, 0);
    expect(shouldStartFirstMeeting({ ...ok, state: once, now: 179_999 })).toBeNull();
    expect(shouldStartFirstMeeting({ ...ok, state: once, now: 180_000 })).toBe('f1');
    const twice = recordFirstMeetingAsked(once, today, 180_000);
    expect(shouldStartFirstMeeting({ ...ok, state: twice, now: 999_999 })).toBeNull();
    expect(shouldStartFirstMeeting({ ...ok, state: twice, today: tomorrow, now: 999_999 })).toBe('f1');
  });

  it('a new day starts the count over', () => {
    const twice = recordFirstMeetingAsked(recordFirstMeetingAsked(fresh, today, 0), today, 180_000);
    expect(recordFirstMeetingAsked(twice, tomorrow, 999_999)).toEqual({ day: tomorrow, asked: 1, lastAskedAt: 999_999 });
  });
});

describe('me.face', () => {
  it('me.face counts only for the first-meeting face', () => {
    expect(resolveFaceTags(['me.face=f2'], {}, ['f2'], ['f2'], null)).toEqual([]);
    expect(resolveFaceTags(['me.face=f2'], {}, ['f2'], ['f2'], 'f3')).toEqual([]);
    expect(resolveFaceTags(['me.face=f2'], {}, ['f2'], ['f2'], 'f2')).toEqual([{ personId: ME_ID, label: 'f2' }]);
  });

  it('someone else saying "this is me" outside first meeting is ignored, other faces still resolve', () => {
    expect(resolveFaceTags(['me.face=f1', 'p3.face=f2'], {}, ['f1', 'f2'], ['f1'], null)).toEqual([
      { personId: 'p3', label: 'f2' },
    ]);
  });
});

describe('first meeting in the frame block', () => {
  it('frame block carries the first-meeting section', () => {
    const t = buildFrameBlock({ ...base, firstMeeting: { label: 'f1', name: null } }, 'neutral', 'x');
    expect(t).toContain('# 初次见面');
    expect(t).toContain('me.name=称呼; me.face=f1');
    // Last in the block: the emotion, objects, photo and length lines do not fall under its heading
    expect(t.indexOf('# 初次见面')).toBeGreaterThan(t.indexOf('这次回答:x。'));
    expect(t).toContain(
      '# 初次见面\n画面里的 [f1] 应该就是这部手机的主人,你们是第一次见面,你刚才问了他怎么称呼。\n他说出自己的称呼时,写 <profile>me.name=称呼; me.face=f1</profile>。他说不是、或者没回答,就不写 me.face。'
    );
  });

  it('with a name it asks for a confirmation', () => {
    const t = buildFrameBlock({ ...base, presentLines: '- [f1] X', firstMeeting: { label: 'f1', name: 'Luke' } }, 'neutral', 'x');
    expect(t).toContain(
      '这次回答:x。\n# 初次见面\n画面里的 [f1] 应该就是这部手机的主人,你刚才问了他是不是Luke。\n他确认就是Luke时,写 <profile>me.face=f1</profile>。他说不是、或者没回答,就不写 me.face。'
    );
    expect(t.endsWith('就不写 me.face。')).toBe(true);
  });

  it('no section without first meeting', () => {
    expect(buildFrameBlock(base, 'neutral', 'x')).not.toContain('初次见面');
  });
});

describe('firstMeetingLine', () => {
  it('first-meeting lines', () => {
    expect(firstMeetingLine(null)).toBe('你好呀,我是兰兰~第一次见面,我该怎么称呼你呀?');
    expect(firstMeetingLine('Luke')).toBe('是Luke吗?好像还没好好看过你的样子~');
  });
});

describe('first meeting face is not listed as a stranger', () => {
  it('drops only the first-meeting face', () => {
    const faces = [{ label: 'f1' }, { label: 'f2' }];
    expect(withoutFirstMeetFace(faces, 'f1')).toEqual([{ label: 'f2' }]);
    expect(withoutFirstMeetFace(faces, null)).toBe(faces);
  });
});

describe('silence topics wait for the first meeting', () => {
  afterEach(() => holdSilenceTopics(null));
  it('waiting while asked and within the retry time', () => {
    expect(firstMeetingWaiting(null, 0)).toBe(false);
    expect(firstMeetingWaiting({ askedAt: 1000 }, 1000 + FIRST_MEET_RETRY_MS - 1)).toBe(true);
    expect(firstMeetingWaiting({ askedAt: 1000 }, 1000 + FIRST_MEET_RETRY_MS)).toBe(false);
  });
  it('held until the first meeting ends or its retry time passes', () => {
    expect(silenceTopicsHeld(0)).toBe(false);
    holdSilenceTopics({ askedAt: 1000 });
    expect(silenceTopicsHeld(2000)).toBe(true);
    expect(silenceTopicsHeld(1000 + FIRST_MEET_RETRY_MS)).toBe(false);
    holdSilenceTopics(null);
    expect(silenceTopicsHeld(2000)).toBe(false);
  });
});

describe('firstMeetingOver', () => {
  const base = { askedAt: 0, lastInViewAt: 0, mePhotoCount: 0 };
  it('goes on while the face is in view or gone for less than the grace period', () => {
    expect(firstMeetingOver({ ...base, now: 1000, inView: true })).toBe(false);
    // Leaning in: the tracking id changed and the new track has no label yet
    expect(firstMeetingOver({ ...base, lastInViewAt: 1000, now: 1000 + FIRST_MEET_GONE_GRACE_MS - 1, inView: false })).toBe(false);
  });
  it('is over once the face has been gone for the grace period', () => {
    expect(firstMeetingOver({ ...base, lastInViewAt: 1000, now: 1000 + FIRST_MEET_GONE_GRACE_MS, inView: false })).toBe(true);
  });
  it('is over after the retry time or once the main user has an avatar', () => {
    expect(firstMeetingOver({ ...base, now: FIRST_MEET_RETRY_MS, lastInViewAt: FIRST_MEET_RETRY_MS, inView: true })).toBe(true);
    expect(firstMeetingOver({ ...base, mePhotoCount: 1, now: 10, inView: true })).toBe(true);
  });
});
