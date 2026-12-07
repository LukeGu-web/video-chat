import {
  formatObservationsForPrompt,
  nextLabel,
  addEventDecision,
  levelOf,
  selectExpired,
  touchSession,
  type EventInput,
  type ObservationEntry,
} from './observationLog';

const DAY = 24 * 60 * 60 * 1000;

// 14:10 on the same local day as the default createdAt (14:02)
const NOW = new Date(2026, 11, 2, 14, 10).getTime();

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
      's1',
      NOW
    );
    expect(text).toBe('[e1] 14:02 你给我看了一个蓝色马克杯(已提过)\n[e2] 14:02 你在窗边(还没提过)');
  });

  it('skips entries without an observation', () => {
    expect(formatObservationsForPrompt([entry({ observation: null })], 's1', NOW)).toBe('');
  });

  // Review Focus 5: a finished session never reaches the prompt
  it('does not format entries of another session', () => {
    expect(formatObservationsForPrompt([entry({ sessionId: 's0' })], 's1', NOW)).toBe('');
  });

  it('keeps only the newest 10', () => {
    const entries = Array.from({ length: 12 }, (_, i) =>
      entry({ id: `m${i}`, label: `e${i + 1}`, createdAt: NOW - 20 * 60_000 + i * 1000 })
    );
    const lines = formatObservationsForPrompt(entries, 's1', NOW).split('\n');
    expect(lines).toHaveLength(10);
    expect(lines[0].startsWith('[e3]')).toBe(true);
  });
});

describe('events', () => {
  const ev = (over: Partial<ObservationEntry>) =>
    entry({ kind: 'event', photoUri: '', observation: null, eventType: 'person-appeared', subjectKey: 'f1', text: 'Tracy 出现了', ...over });

  it('event lines use their text', () => {
    expect(formatObservationsForPrompt([ev({ label: 'e3' })], 's1', NOW)).toBe('[e3] 14:02 Tracy 出现了(还没提过)');
  });

  it('deleted event is not in the prompt', () => {
    const entries = [ev({ id: 'a', label: 'e1' }), ev({ id: 'b', label: 'e2', text: 'Tracy 离开了' })];
    const after = entries.filter((e) => e.id !== 'a');
    expect(formatObservationsForPrompt(after, 's1', NOW)).toBe('[e2] 14:02 Tracy 离开了(还没提过)');
  });

  it('skips events without text', () => {
    expect(formatObservationsForPrompt([ev({ text: undefined })], 's1', NOW)).toBe('');
  });
});

const evt = (type: ObservationEntry['eventType'], over: Partial<ObservationEntry> = {}) =>
  entry({ kind: 'event', photoUri: '', observation: null, eventType: type, subjectKey: 'f1', text: `${type} text`, ...over });
const photo = (id: string, over: Partial<ObservationEntry> = {}) => entry({ id, ...over });
const input = (type: EventInput['type']): EventInput => ({ type, subjectKey: 'k', text: 'new', at: 1 });
const nOf = (n: number, type: ObservationEntry['eventType']) =>
  Array.from({ length: n }, (_, i) => evt(type, { id: `n${i}`, label: `e${i + 100}`, createdAt: i + 1 }));
const nOfPhotos = (n: number) =>
  Array.from({ length: n }, (_, i) => photo(`p${i}`, { label: `e${i + 200}`, createdAt: i + 1 }));

describe('observation levels', () => {
  it('ranks photo > people > objects > emotion > camera', () => {
    expect(
      [photo('p'), evt('person-left'), evt('object-gone'), evt('emotion-changed'), evt('camera-flipped')].map(levelOf)
    ).toEqual([5, 4, 3, 2, 1]);
  });
});

describe('addEventDecision at the session cap', () => {
  it('adds freely below the cap', () => {
    expect(addEventDecision([], 's1', input('camera-flipped'), 0)).toEqual({ add: true, evictId: null });
  });
  it('evicts the earliest analyzed entry of the lowest level below the new one', () => {
    const entries = [
      ...nOf(58, 'person-appeared'),
      evt('camera-flipped', { id: 'c1', createdAt: 5 }),
      evt('emotion-changed', { id: 'm1', createdAt: 3 }),
    ];
    expect(addEventDecision(entries, 's1', input('object-appeared'), 100)).toEqual({ add: true, evictId: 'c1' });
  });
  it('drops the new event when nothing lower is analyzed', () => {
    const entries = [...nOf(59, 'person-appeared'), evt('camera-flipped', { id: 'c1', createdAt: 500 })];
    expect(addEventDecision(entries, 's1', input('object-appeared'), 100)).toEqual({ add: false, evictId: null });
  });
  it('never evicts photos or people for a lower event', () => {
    const entries = [...nOf(30, 'person-appeared'), ...nOfPhotos(30)];
    expect(addEventDecision(entries, 's1', input('emotion-changed'), 10_000)).toEqual({ add: false, evictId: null });
  });
  it('keeps the existing duplicate-emotion rule', () => {
    const entries = [evt('emotion-changed', { subjectKey: 'f1', text: 'Tracy看起来开心' })];
    expect(
      addEventDecision(entries, 's1', { ...input('emotion-changed'), subjectKey: 'f1', text: 'Tracy看起来开心' }, 0).add
    ).toBe(false);
    expect(
      addEventDecision(entries, 's1', { ...input('emotion-changed'), subjectKey: 'f1', text: '难过' }, 0).add
    ).toBe(true);
  });
});

describe('formatObservationsForPrompt by level and age', () => {
  it('leaves out entries older than 30 minutes', () => {
    const now = new Date(2026, 11, 2, 14, 40).getTime();
    const text = formatObservationsForPrompt(
      [
        evt('person-appeared', { label: 'e1', createdAt: now - 35 * 60_000 }),
        evt('person-left', { label: 'e2', createdAt: now - 20 * 60_000 }),
      ],
      's1',
      now
    );
    expect(text).not.toContain('[e1]');
    expect(text).toContain('[e2]');
  });
  it('picks 10 by level then newest, shown oldest first', () => {
    const NOW2 = new Date(2026, 11, 2, 14, 30).getTime();
    const people = [1, 2, 3].map((i) =>
      evt('person-appeared', { id: `p${i}`, label: `e${i}`, createdAt: NOW2 - (25 + i) * 60_000 + 3 * 60_000 })
    );
    const emotions = Array.from({ length: 12 }, (_, i) =>
      evt('emotion-changed', { id: `m${i}`, label: `m${i + 1}`, createdAt: NOW2 - (i + 1) * 60_000 })
    );
    const text = formatObservationsForPrompt([...emotions, ...people], 's1', NOW2);
    expect(text.split('\n')).toHaveLength(10);
    expect(text).toContain('[e1]');
    const times = text.split('\n').map((l) => l.split(' ')[1]);
    expect([...times].sort()).toEqual(times);
  });
});

describe('selectExpired', () => {
  it('expires analyzed events after 30 minutes; photos keep 7 days', () => {
    const now = 31 * 60_000;
    const out = selectExpired(
      [evt('person-left', { id: 'a', createdAt: 0 }), photo('b', { createdAt: 0 })],
      now,
      now
    ).map((e) => e.id);
    expect(out).toEqual(['a']);
  });
  it('keeps an old event that memory extraction has not read yet', () => {
    const now = 31 * 60_000;
    expect(selectExpired([evt('person-left', { id: 'a', createdAt: 0 })], now, 0)).toEqual([]);
  });
  it('keeps a recent analyzed event', () => {
    const now = 10 * 60_000;
    expect(selectExpired([evt('person-left', { id: 'a', createdAt: 0 })], now, now)).toEqual([]);
  });
  it('expires photos older than 7 days', () => {
    const now = 10 * DAY;
    const fresh = photo('fresh', { createdAt: now - 7 * DAY });
    const old = photo('old', { createdAt: now - 7 * DAY - 1 });
    expect(selectExpired([fresh, old], now, 0).map((e) => e.id)).toEqual(['old']);
  });
});
