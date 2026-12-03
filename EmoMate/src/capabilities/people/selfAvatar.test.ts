import { recordSelfAvatarAttempt, shouldTrySelfAvatar } from './selfAvatar';

const fresh = { day: '2026-12-03', attempts: 0, savedToday: false };

describe('shouldTrySelfAvatar', () => {
  const base = { position: 'front' as const, photoCount: 0, state: fresh, today: '2026-12-03' };

  it('tries on the front camera when nothing was saved today', () => {
    expect(shouldTrySelfAvatar(base)).toBe(true);
  });

  it('does not try on the back camera, when full, after saving today, or after three attempts', () => {
    expect(shouldTrySelfAvatar({ ...base, position: 'back' })).toBe(false);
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
    const once = recordSelfAvatarAttempt(fresh, '2026-12-03', false);
    expect(once).toEqual({ day: '2026-12-03', attempts: 1, savedToday: false });
    expect(recordSelfAvatarAttempt(once, '2026-12-03', true)).toEqual({ day: '2026-12-03', attempts: 2, savedToday: true });
    expect(recordSelfAvatarAttempt(once, '2026-12-04', false)).toEqual({ day: '2026-12-04', attempts: 1, savedToday: false });
  });
});
