import {
  formatObservationsForPrompt,
  nextLabel,
  shouldAddEvent,
  selectExpired,
  touchSession,
  type ObservationEntry,
} from './observationLog';

const DAY = 24 * 60 * 60 * 1000;

const entry = (over: Partial<ObservationEntry>): ObservationEntry => ({
  id: 'm1',
  sessionId: 's1',
  label: 'e1',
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
  it('labels are e-numbered per session', () => {
    const entries = [
      entry({ id: 'a', label: 'e1' }),
      entry({ id: 'b', label: 'e2' }),
      entry({ id: 'c', label: 'e1', sessionId: 's0' }),
    ];
    expect(nextLabel(entries, 's1')).toBe('e3');
    expect(nextLabel(entries, 's9')).toBe('e1');
  });
});

describe('nextLabel after deletion', () => {
  it('never reuses a live label', () => {
    const all = [entry({ id: 'a', label: 'e1' }), entry({ id: 'b', label: 'e2' }), entry({ id: 'c', label: 'e3' })];
    expect(nextLabel(all.filter((e) => e.id !== 'a'), 's1')).toBe('e4');
    expect(nextLabel(all.filter((e) => e.id !== 'b'), 's1')).toBe('e4');
    expect(nextLabel([entry({ label: 'o7' })], 's1')).toBe('e1');
  });
});

describe('formatObservationsForPrompt', () => {
  it('lists observations of the current session with their mention state', () => {
    const text = formatObservationsForPrompt(
      [
        entry({ id: 'a', label: 'e1', mentioned: true }),
        entry({ id: 'b', label: 'e2', observation: '你在窗边', mentioned: false }),
      ],
      's1'
    );
    expect(text).toBe('[e1] 14:02 你给我看了一个蓝色马克杯(已提过)\n[e2] 14:02 你在窗边(还没提过)');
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
      entry({ id: `m${i}`, label: `e${i + 1}`, createdAt: i })
    );
    const lines = formatObservationsForPrompt(entries, 's1').split('\n');
    expect(lines).toHaveLength(10);
    expect(lines[0].startsWith('[e3]')).toBe(true);
  });
});

describe('events', () => {
  const ev = (over: Partial<ObservationEntry>) =>
    entry({ kind: 'event', photoUri: '', observation: null, eventType: 'person-appeared', subjectKey: 'f1', text: 'Tracy 出现了', ...over });

  it('event lines use their text', () => {
    expect(formatObservationsForPrompt([ev({ label: 'e3' })], 's1')).toBe('[e3] 14:02 Tracy 出现了(还没提过)');
  });

  it('deleted event is not in the prompt', () => {
    const entries = [ev({ id: 'a', label: 'e1' }), ev({ id: 'b', label: 'e2', text: 'Tracy 离开了' })];
    const after = entries.filter((e) => e.id !== 'a');
    expect(formatObservationsForPrompt(after, 's1')).toBe('[e2] 14:02 Tracy 离开了(还没提过)');
  });

  it('skips events without text', () => {
    expect(formatObservationsForPrompt([ev({ text: undefined })], 's1')).toBe('');
  });

  it('caps events per session', () => {
    const entries = Array.from({ length: 60 }, (_, i) => ev({ id: `x${i}`, label: `e${i + 1}` }));
    const input = { type: 'person-left' as const, subjectKey: 'f1', text: 'x', at: 1 };
    expect(shouldAddEvent(entries, 's1', input)).toBe(false);
    expect(shouldAddEvent(entries, 's2', input)).toBe(true);
  });

  it('skips a repeated emotion of the same person', () => {
    const entries = [ev({ eventType: 'emotion-changed', subjectKey: 'me', text: '你看起来开心' })];
    const input = { type: 'emotion-changed' as const, subjectKey: 'me', text: '你看起来开心', at: 1 };
    expect(shouldAddEvent(entries, 's1', input)).toBe(false);
    expect(shouldAddEvent(entries, 's1', { ...input, text: '你看起来难过' })).toBe(true);
    expect(shouldAddEvent(entries, 's1', { ...input, subjectKey: 'f1' })).toBe(true);
    expect(shouldAddEvent(entries, 's2', input)).toBe(true);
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
