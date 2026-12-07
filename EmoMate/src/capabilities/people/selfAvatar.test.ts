import { recordSelfAvatarAttempt, shouldTrySelfAvatar } from './selfAvatar';

const fresh = { day: '2026-12-03', attempts: 0, savedToday: false };

describe('shouldTrySelfAvatar', () => {
  const today = '2026-12-03';
  const base = { meAlone: true, photoCount: 0, state: fresh, today };

  it('self avatar only when the confirmed user is alone in view', () => {
    expect(shouldTrySelfAvatar({ meAlone: false, photoCount: 0, state: fresh, today })).toBe(false);
    expect(shouldTrySelfAvatar({ meAlone: true, photoCount: 0, state: fresh, today })).toBe(true);
  });

  it('does not try when full, after saving today, or after three attempts', () => {
    expect(shouldTrySelfAvatar({ ...base, photoCount: 5 })).toBe(false);
    expect(shouldTrySelfAvatar({ ...base, state: { ...fresh, savedToday: true } })).toBe(false);
    expect(shouldTrySelfAvatar({ ...base, state: { ...fresh, attempts: 3 } })).toBe(false);
  });

  it('a new day resets the limits', () => {
    expect(
      shouldTrySelfAvatar({ ...base, state: { day: '2026-12-02', attempts: 3, savedToday: true } })
    ).toBe(true);
  });
});

describe('recordSelfAvatarAttempt', () => {
  it('counts attempts and resets on a new day', () => {
    const once = recordSelfAvatarAttempt(fresh, '2026-12-03', 'not-saved');
    expect(once).toEqual({ day: '2026-12-03', attempts: 1, savedToday: false });
    expect(recordSelfAvatarAttempt(once, '2026-12-03', 'saved')).toEqual({ day: '2026-12-03', attempts: 2, savedToday: true });
    expect(recordSelfAvatarAttempt(once, '2026-12-04', 'not-saved')).toEqual({ day: '2026-12-04', attempts: 1, savedToday: false });
  });

  it('no photo taken (no target, no longer alone, camera off, user photo first): nothing counted', () => {
    const once = recordSelfAvatarAttempt(fresh, '2026-12-03', 'not-saved');
    expect(recordSelfAvatarAttempt(once, '2026-12-03', 'no-photo')).toBe(once);
    expect(recordSelfAvatarAttempt(fresh, '2026-12-03', 'no-photo')).toBe(fresh);
  });
});
