import {
  captureRetryMs,
  keepCaptureTries,
  mainUserName,
  recordCaptureTry,
  shouldAskName,
  shouldCaptureMainUser,
} from './firstMeeting';
import type { Person } from './types';
import { FIRST_MEET_CAPTURE_BACKOFF_MS, FIRST_MEET_STABLE_MS } from './peopleConfig';
import { resolveFaceTags } from './recognition/faceTag';
import { buildFrameBlock, type FrameInput } from '../prompt/frameBlock';

const now = 10_000_000;
const stranger = (label: string, sinceMs: number) => ({ label, isMe: false, stranger: true, sinceMs });
const ok = {
  mePhotoCount: 0,
  position: 'front' as const,
  faces: [stranger('f1', 2000)],
  tries: null,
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

const ASK_NAME =
  '# 称呼\n你还不知道用户(这部手机的主人)怎么称呼。在这一轮回答里顺带简单介绍一下自己,再自然地问一句他怎么称呼。他说出称呼时,写 <profile>me.name=称呼</profile>。';

describe('first meeting constants', () => {
  it('match the plan', () => {
    expect(FIRST_MEET_STABLE_MS).toBe(2000);
    expect(FIRST_MEET_CAPTURE_BACKOFF_MS).toEqual([10_000, 30_000, 120_000]);
  });
});

describe('shouldCaptureMainUser', () => {
  it('captures with no main avatar and one stable stranger face on the front camera', () => {
    expect(shouldCaptureMainUser(ok)).toBe('f1');
  });

  it('does not need her to be idle (there is no idle input at all)', () => {
    expect(shouldCaptureMainUser({ ...ok, faces: [stranger('f1', FIRST_MEET_STABLE_MS)] })).toBe('f1');
  });

  it('never with an avatar of the main user, on the back camera, with no frame, or not exactly one face', () => {
    expect(shouldCaptureMainUser({ ...ok, mePhotoCount: 1 })).toBeNull();
    expect(shouldCaptureMainUser({ ...ok, position: 'back' })).toBeNull();
    expect(shouldCaptureMainUser({ ...ok, position: null })).toBeNull();
    expect(shouldCaptureMainUser({ ...ok, faces: [] })).toBeNull();
    expect(shouldCaptureMainUser({ ...ok, faces: [stranger('f1', 5000), stranger('f2', 5000)] })).toBeNull();
  });

  it('needs a stranger with a label, not the user, in view long enough', () => {
    expect(shouldCaptureMainUser({ ...ok, faces: [stranger('f1', FIRST_MEET_STABLE_MS - 1)] })).toBeNull();
    expect(shouldCaptureMainUser({ ...ok, faces: [{ ...stranger('f1', 5000), isMe: true }] })).toBeNull();
    expect(shouldCaptureMainUser({ ...ok, faces: [{ ...stranger('f1', 5000), stranger: false }] })).toBeNull();
    expect(shouldCaptureMainUser({ ...ok, faces: [{ ...stranger('f1', 5000), label: null }] })).toBeNull();
  });

  it('a failed try of the same face is retried only after its backoff', () => {
    const tries = { label: 'f1', sessionId: 's1', failures: 2, lastTryAt: now - 30_000 + 1 };
    expect(shouldCaptureMainUser({ ...ok, tries })).toBeNull();
    expect(shouldCaptureMainUser({ ...ok, tries: { ...tries, lastTryAt: now - 30_000 } })).toBe('f1');
  });

  it('tries of another face do not hold this one back', () => {
    const tries = { label: 'f2', sessionId: 's1', failures: 3, lastTryAt: now };
    expect(shouldCaptureMainUser({ ...ok, tries })).toBe('f1');
  });
});

describe('shouldAskName', () => {
  const ask = { meInView: true, meName: null, sessionId: 's1', askedSessionId: null };
  it('asks when the confirmed main user is in view and has no name', () => {
    expect(shouldAskName(ask)).toBe(true);
  });
  it('only for the main user: strangers and acquaintances in view do not count', () => {
    expect(shouldAskName({ ...ask, meInView: false })).toBe(false);
  });
  it('not when the main user already has a name', () => {
    expect(shouldAskName({ ...ask, meName: 'Luke' })).toBe(false);
  });
  it('once per chat session; a new session asks again', () => {
    expect(shouldAskName({ ...ask, askedSessionId: 's1' })).toBe(false);
    expect(shouldAskName({ ...ask, askedSessionId: 's0' })).toBe(true);
  });
});

describe('me.face is always ignored', () => {
  it('someone saying "this is me" never becomes the main user, other faces still resolve', () => {
    expect(resolveFaceTags(['me.face=f2'], {}, ['f2'], ['f2'])).toEqual([]);
    expect(resolveFaceTags(['me.face=f1'], { new: 'p9' }, ['f1'], ['f1'])).toEqual([]);
    expect(resolveFaceTags(['me.face=f1', 'p3.face=f2'], {}, ['f1', 'f2'], ['f1'])).toEqual([
      { personId: 'p3', label: 'f2' },
    ]);
  });
});

describe('asking the name in the frame block', () => {
  it('adds the name section verbatim at the end', () => {
    const t = buildFrameBlock({ ...base, presentLines: '- [f1] X', askName: true }, 'neutral', 'x');
    expect(t).toContain(`这次回答:x。\n${ASK_NAME}`);
    expect(t.endsWith(ASK_NAME)).toBe(true);
  });
  it('no section without askName, and no first-meeting block any more', () => {
    const t = buildFrameBlock(base, 'neutral', 'x');
    expect(t).not.toContain('# 称呼');
    expect(t).not.toContain('初次见面');
    expect(t).not.toContain('me.face');
  });
  it('no section without a picture', () => {
    expect(buildFrameBlock({ ...base, camera: null, askName: true }, 'neutral', 'x')).not.toContain('# 称呼');
  });
});

describe('mainUserName', () => {
  const me = (fields: Person['fields'], aliases: string[] = []): Person => ({
    id: 'me',
    isMe: true,
    aliases,
    fields,
    createdAt: 0,
    updatedAt: 0,
    lastMentionedAt: null,
  });
  it('is null without the main user or without a name', () => {
    expect(mainUserName([])).toBeNull();
    expect(mainUserName([me({})])).toBeNull();
    expect(mainUserName([me({ name: { value: '  ', source: 'ai', state: 'normal', updatedAt: 0 } })])).toBeNull();
  });
  it('is the name field, else the first alias', () => {
    expect(mainUserName([me({ name: { value: 'Luke', source: 'ai', state: 'normal', updatedAt: 0 } })])).toBe('Luke');
    expect(mainUserName([me({}, ['小陆'])])).toBe('小陆');
  });
});

describe('main-user capture backoff', () => {
  it('backs off 10 s, 30 s, then 2 min', () => {
    expect(captureRetryMs(0)).toBe(10_000);
    expect(captureRetryMs(1)).toBe(10_000);
    expect(captureRetryMs(2)).toBe(30_000);
    expect(captureRetryMs(3)).toBe(120_000);
    expect(captureRetryMs(9)).toBe(120_000);
  });

  it('counts failures of the same face in the same session; a try without a photo is not a failure', () => {
    const one = recordCaptureTry(null, 'f1', 's1', 100, true);
    expect(one).toEqual({ label: 'f1', sessionId: 's1', failures: 1, lastTryAt: 100 });
    const two = recordCaptureTry(one, 'f1', 's1', 200, true);
    expect(two.failures).toBe(2);
    expect(recordCaptureTry(two, 'f1', 's1', 300, false)).toEqual({ label: 'f1', sessionId: 's1', failures: 2, lastTryAt: 300 });
    // Another face or another session starts over
    expect(recordCaptureTry(two, 'f2', 's1', 300, true).failures).toBe(1);
    expect(recordCaptureTry(two, 'f1', 's2', 300, true).failures).toBe(1);
  });

  it('resets when the face leaves or the session changes', () => {
    const tries = { label: 'f1', sessionId: 's1', failures: 3, lastTryAt: 0 };
    expect(keepCaptureTries(tries, ['f1'], 's1')).toBe(tries);
    expect(keepCaptureTries(tries, [null], 's1')).toBeNull();
    expect(keepCaptureTries(tries, [], 's1')).toBeNull();
    expect(keepCaptureTries(tries, ['f1'], 's2')).toBeNull();
    expect(keepCaptureTries(null, ['f1'], 's1')).toBeNull();
  });
});
