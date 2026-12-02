import {
  formatObservationsForPrompt,
  nextLabel,
  selectExpired,
  touchSession,
  type ObservationEntry,
} from './observationLog';

const DAY = 24 * 60 * 60 * 1000;

const entry = (over: Partial<ObservationEntry>): ObservationEntry => ({
  id: 'm1',
  sessionId: 's1',
  label: 'o1',
  trigger: 'flip',
  photoUri: 'file://m1.jpg',
  createdAt: new Date(2026, 11, 2, 14, 2).getTime(),
  observation: '你给我看了一个蓝色马克杯',
  observedBy: 'reply',
  mentioned: false,
  ...over,
});

describe('touchSession', () => {
  it('keeps the session within 30 minutes of activity', () => {
    const s = touchSession({ sessionId: 's0', lastActivityAt: 0 }, 30 * 60 * 1000);
    expect(s).toEqual({ sessionId: 's0', lastActivityAt: 30 * 60 * 1000 });
  });

  it('starts a new session after 30 idle minutes', () => {
    const now = 30 * 60 * 1000 + 1;
    expect(touchSession({ sessionId: 's0', lastActivityAt: 0 }, now)).toEqual({
      sessionId: `s${now}`,
      lastActivityAt: now,
    });
  });
});

describe('nextLabel', () => {
  it('numbers labels per session', () => {
    const entries = [
      entry({ id: 'a', label: 'o1' }),
      entry({ id: 'b', label: 'o2' }),
      entry({ id: 'c', label: 'o1', sessionId: 's0' }),
    ];
    expect(nextLabel(entries, 's1')).toBe('o3');
    expect(nextLabel(entries, 's9')).toBe('o1');
  });
});

describe('formatObservationsForPrompt', () => {
  it('lists observations of the current session with their mention state', () => {
    const text = formatObservationsForPrompt(
      [
        entry({ id: 'a', label: 'o1', mentioned: true }),
        entry({ id: 'b', label: 'o2', observation: '你在窗边', mentioned: false }),
      ],
      's1'
    );
    expect(text).toBe('[o1] 14:02 你给我看了一个蓝色马克杯(已提过)\n[o2] 14:02 你在窗边(还没提过)');
  });

  it('skips entries without an observation', () => {
    expect(formatObservationsForPrompt([entry({ observation: null })], 's1')).toBe('');
  });

  // Review Focus 5: a finished session never reaches the prompt
  it('does not format entries of another session', () => {
    expect(formatObservationsForPrompt([entry({ sessionId: 's0' })], 's1')).toBe('');
  });

  it('keeps only the newest 10', () => {
    const entries = Array.from({ length: 12 }, (_, i) =>
      entry({ id: `m${i}`, label: `o${i + 1}`, createdAt: i })
    );
    const lines = formatObservationsForPrompt(entries, 's1').split('\n');
    expect(lines).toHaveLength(10);
    expect(lines[0].startsWith('[o3]')).toBe(true);
  });
});

describe('selectExpired', () => {
  it('expires entries older than 7 days', () => {
    const now = 10 * DAY;
    const fresh = entry({ id: 'fresh', createdAt: now - 7 * DAY });
    const old = entry({ id: 'old', createdAt: now - 7 * DAY - 1 });
    expect(selectExpired([fresh, old], now).map((e) => e.id)).toEqual(['old']);
  });
});
