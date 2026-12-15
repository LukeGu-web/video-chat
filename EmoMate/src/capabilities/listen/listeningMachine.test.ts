import {
  initialListeningState,
  listeningReducer,
  type ListeningEffect,
  type ListeningEvent,
  type ListeningState,
} from './listeningMachine';

interface RunResult {
  state: ListeningState;
  /** Effects emitted by the last event only */
  effects: ListeningEffect[];
}

function run(
  events: ListeningEvent[],
  from: ListeningState = initialListeningState
): RunResult {
  let state = from;
  let effects: ListeningEffect[] = [];
  for (const event of events) {
    const out = listeningReducer(state, event);
    state = out.state;
    effects = out.effects;
  }
  return { state, effects };
}

const open: ListeningEvent = { type: 'GATES_CHANGED', open: true };
const close: ListeningEvent = { type: 'GATES_CHANGED', open: false };
const ended = (
  transcript: string,
  opts: {
    now?: number;
    fatalError?: boolean;
    durationMs?: number;
    errorCode?: string | null;
  } = {}
): ListeningEvent => ({
  type: 'SESSION_ENDED',
  transcript,
  fatalError: opts.fatalError ?? false,
  // Default: a healthy session that ran for a while
  durationMs: opts.durationMs ?? 5000,
  errorCode: opts.errorCode ?? null,
  now: opts.now ?? 0,
});
/** A session that failed: too short (never really started) or ended by an error */
const failed = (errorCode: string | null = null, durationMs = 0): ListeningEvent =>
  ended('', { durationMs, errorCode });
const busy = (value: boolean, now = 0): ListeningEvent => ({
  type: 'BUSY_CHANGED',
  busy: value,
  now,
});
const returned = (now = 0): ListeningEvent => ({
  type: 'CONVERSATION_RETURNED',
  now,
});
const transcriptUpdated = (transcript: string): ListeningEvent => ({
  type: 'TRANSCRIPT_UPDATED',
  transcript,
});
const timer = (
  id: 'restart' | 'cooldown' | 'turnTimeout' | 'endpoint',
  now = 0
): ListeningEvent => ({ type: 'TIMER_FIRED', timer: id, now });

const has = (effects: ListeningEffect[], type: ListeningEffect['type']) =>
  effects.some((e) => e.type === type);

const restartDelay = (effects: ListeningEffect[]) => {
  const e = effects.find(
    (x) => x.type === 'scheduleTimer' && x.timer === 'restart'
  );
  return e && e.type === 'scheduleTimer' ? e.delayMs : undefined;
};

describe('listeningReducer', () => {
  it('starts off and begins listening when the gates open', () => {
    expect(initialListeningState.phase).toBe('off');
    const { state, effects } = run([open]);
    expect(state.phase).toBe('listening');
    expect(has(effects, 'startStt')).toBe(true);
  });

  it('sends a meaningful utterance and moves to processing', () => {
    const { state, effects } = run([open, ended('这是什么')]);
    expect(state.phase).toBe('processing');
    expect(effects).toContainEqual({ type: 'sendUtterance', text: '这是什么' });
    expect(has(effects, 'stopStt')).toBe(true);
  });

  it('backs off after a failed session', () => {
    const { state, effects } = run([open, failed()]);
    expect(state.phase).toBe('backoff');
    expect(restartDelay(effects)).toBe(500);
  });

  it('grows the restart delay over failed sessions up to the cap and resets after a valid utterance', () => {
    let state = run([open]).state;
    const delays: (number | undefined)[] = [];
    for (let i = 0; i < 7; i++) {
      const out = run([failed()], state);
      delays.push(restartDelay(out.effects));
      state = run([timer('restart')], out.state).state;
    }
    expect(delays).toEqual([500, 1000, 2000, 4000, 8000, 10000, 10000]);

    state = run([ended('你好吗')], state).state;
    expect(state.emptyStreak).toBe(0);
  });

  it('restarts quickly after a healthy empty session', () => {
    const { state, effects } = run([open, ended('')]);
    expect(state.phase).toBe('backoff');
    expect(restartDelay(effects)).toBe(300);
    expect(state.emptyStreak).toBe(0);

    const restarted = run([timer('restart')], state);
    expect(restarted.state.phase).toBe('listening');
    expect(has(restarted.effects, 'startStt')).toBe(true);
  });

  it('restarts quickly after a long session whose text was filtered out', () => {
    // Outside the short-reply window, a lone filler is rejected
    const { state, effects } = run([open, ended('嗯', { now: 60000 })]);
    expect(state.phase).toBe('backoff');
    expect(restartDelay(effects)).toBe(300);
  });

  it('keeps 300ms for many healthy empty sessions in a row', () => {
    let state = run([open]).state;
    const delays: (number | undefined)[] = [];
    for (let i = 0; i < 7; i++) {
      const out = run([ended('')], state);
      delays.push(restartDelay(out.effects));
      state = run([timer('restart')], out.state).state;
    }
    expect(delays).toEqual([300, 300, 300, 300, 300, 300, 300]);
  });

  it('backs off on a long session that ended with audio-capture', () => {
    const { state, effects } = run([open, ended('', { errorCode: 'audio-capture' })]);
    expect(state.phase).toBe('backoff');
    expect(restartDelay(effects)).toBe(500);
    expect(state.emptyStreak).toBe(1);
  });

  it('resets the failure streak after a healthy empty session', () => {
    let state = run([open]).state;
    const delays: (number | undefined)[] = [];
    for (const event of [failed(), failed(), ended(''), failed()]) {
      const out = run([event], state);
      delays.push(restartDelay(out.effects));
      state = run([timer('restart')], out.state).state;
    }
    expect(delays).toEqual([500, 1000, 300, 500]);
  });

  // Review Focus 3: a fatal error must not turn into a restart loop
  it('stops on a fatal error and does not restart until the gates change', () => {
    const { state, effects } = run([open, ended('', { fatalError: true })]);
    expect(state.phase).toBe('off');
    expect(state.fatal).toBe(true);
    expect(has(effects, 'startStt')).toBe(false);
    expect(restartDelay(effects)).toBeUndefined();

    const resumed = run([close, open], state);
    expect(resumed.state.phase).toBe('listening');
    expect(resumed.state.fatal).toBe(false);
  });

  it('completes a full turn: processing -> speaking -> cooldown -> listening', () => {
    const base = run([open, ended('这是什么', { now: 100 })]).state;
    expect(base.phase).toBe('processing');

    const speaking = run([busy(true, 200)], base).state;
    expect(speaking.phase).toBe('speaking');

    const afterReturn = run([returned(300)], speaking).state;
    expect(afterReturn.phase).toBe('speaking');

    const cooldown = run([busy(false, 5000)], afterReturn).state;
    expect(cooldown.phase).toBe('cooldown');
    expect(cooldown.lastTurnEndedAt).toBe(5000);

    const resumed = run([timer('cooldown', 5500)], cooldown);
    expect(resumed.state.phase).toBe('listening');
    expect(has(resumed.effects, 'startStt')).toBe(true);
  });

  it('stays in processing while busy is false but the conversation has not returned', () => {
    const base = run([open, ended('这是什么')]).state;
    const out = run([busy(false)], base);
    expect(out.state.phase).toBe('processing');
  });

  it('ends the turn when the conversation returns while the AI is idle', () => {
    const base = run([open, ended('这是什么')]).state;
    const out = run([returned(700)], base);
    expect(out.state.phase).toBe('cooldown');
    expect(out.state.lastTurnEndedAt).toBe(700);
  });

  // Review Focus 5: busy flickers false -> true between sentences
  it('returns to speaking if the AI becomes busy again during cooldown', () => {
    const base = run([
      open,
      ended('这是什么'),
      busy(true),
      returned(),
      busy(false, 1000),
    ]).state;
    expect(base.phase).toBe('cooldown');

    const again = run([busy(true, 1100)], base);
    expect(again.state.phase).toBe('speaking');
    expect(has(again.effects, 'stopStt')).toBe(true);

    const stale = run([timer('cooldown', 1500)], again.state);
    expect(stale.state.phase).toBe('speaking');
    expect(has(stale.effects, 'startStt')).toBe(false);
  });

  it('stops listening when the AI starts talking on its own (proactive talk)', () => {
    const out = run([open, busy(true)]);
    expect(out.state.phase).toBe('speaking');
    expect(has(out.effects, 'stopStt')).toBe(true);
  });

  it('accepts a short reply right after a turn and rejects it later', () => {
    const turnEnded = run([
      open,
      ended('这是什么', { now: 0 }),
      busy(true, 100),
      returned(200),
      busy(false, 1000),
      timer('cooldown', 1500),
    ]).state;
    expect(turnEnded.phase).toBe('listening');

    const soon = run([ended('好', { now: 5000 })], turnEnded);
    expect(soon.state.phase).toBe('processing');

    const late = run([ended('好', { now: 20000 })], turnEnded);
    expect(late.state.phase).toBe('backoff');
  });

  // Review Focus 4: mute / background during the AI's turn
  it('does not resume listening after a turn that ended while the gates were closed', () => {
    const muted = run([open, ended('这是什么'), busy(true), close]).state;
    expect(muted.phase).toBe('off');

    const out = run([returned(), busy(false, 9000)], muted);
    expect(out.state.phase).toBe('off');
    expect(has(out.effects, 'startStt')).toBe(false);
  });

  it('waits for the AI to finish when the gates reopen mid-turn', () => {
    const muted = run([open, ended('这是什么'), busy(true), close]).state;
    const out = run([open], muted);
    expect(out.state.phase).toBe('speaking');
    expect(has(out.effects, 'startStt')).toBe(false);
  });

  it('forces the turn to end when the turn timeout fires in processing', () => {
    const base = run([open, ended('这是什么')]).state;
    const out = run([timer('turnTimeout', 45000)], base);
    expect(out.state.phase).toBe('cooldown');
  });

  it('listens again after a reply that is still speaking when the turn timeout fires', () => {
    // Reply longer than the turn timeout: the cooldown timer fires while she still speaks
    const base = run([open, ended('读一下邮件'), busy(true), returned()]).state;
    const timedOut = run([timer('turnTimeout', 45000), timer('cooldown', 45500)], base);
    expect(timedOut.state.phase).toBe('cooldown');
    expect(has(timedOut.effects, 'startStt')).toBe(false);
    // Speech ends: a fresh cooldown, then listening
    const done = run([busy(false, 49000)], timedOut.state);
    expect(done.state.phase).toBe('cooldown');
    expect(done.effects).toContainEqual({ type: 'scheduleTimer', timer: 'cooldown', delayMs: 500 });
    const out = run([timer('cooldown', 49500)], done.state);
    expect(out.state.phase).toBe('listening');
    expect(has(out.effects, 'startStt')).toBe(true);
  });

  it('ignores a turn timeout while listening', () => {
    const base = run([open]).state;
    const out = run([timer('turnTimeout')], base);
    expect(out.state.phase).toBe('listening');
  });

  it('ignores a session end while off (e.g. caused by stopStt)', () => {
    const out = run([ended('你好吗')]);
    expect(out.state.phase).toBe('off');
    expect(out.effects).toEqual([]);
  });

  describe('end-of-speech detection', () => {
    const endpointDelay = (effects: ListeningEffect[]) => {
      const e = effects.find(
        (x) => x.type === 'scheduleTimer' && x.timer === 'endpoint'
      );
      return e && e.type === 'scheduleTimer' ? e.delayMs : undefined;
    };

    it('schedules the endpoint timer when the transcript changes while listening', () => {
      const out = run([open, transcriptUpdated('你好')]);
      expect(out.state.phase).toBe('listening');
      expect(endpointDelay(out.effects)).toBe(1200);
    });

    it('does not schedule the endpoint timer for an empty transcript', () => {
      const out = run([open, transcriptUpdated('  ')]);
      expect(out.effects).toEqual([]);
    });

    it('stops the recognizer when the endpoint timer fires, and stays in listening until the session ends', () => {
      const out = run([open, transcriptUpdated('你好'), timer('endpoint')]);
      expect(out.state.phase).toBe('listening');
      expect(out.effects).toEqual([{ type: 'stopStt' }]);
    });

    it('ignores transcript updates and endpoint timers outside listening', () => {
      const processing = run([open, ended('这是什么')]).state;
      expect(run([transcriptUpdated('你好')], processing).effects).toEqual([]);
      expect(run([timer('endpoint')], processing).effects).toEqual([]);
      expect(run([transcriptUpdated('你好')]).effects).toEqual([]);
    });
  });

  it('sends only the text of the utterance', () => {
    const out = run([open, transcriptUpdated('你'), ended('你好吗', { now: 900 })]);
    expect(out.effects.find((e) => e.type === 'sendUtterance')).toEqual({ type: 'sendUtterance', text: '你好吗' });
  });
});
