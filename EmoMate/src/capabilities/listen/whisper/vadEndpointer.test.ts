import {
  initialVadEndpointerState,
  stepVadEndpointer,
  summarizeWindow,
  type VadEndpointerState,
} from './vadEndpointer';

const started: VadEndpointerState = { speechStarted: true, startedAtMs: 0 };

describe('summarizeWindow', () => {
  it('measures speech and the silence after it (segments in 10 ms units)', () => {
    expect(summarizeWindow([{ t0: 10, t1: 40 }], 1000)).toEqual({ speechMs: 300, silenceAfterSpeechMs: 600 });
  });

  it('reports no speech', () => {
    expect(summarizeWindow([], 1000)).toEqual({ speechMs: 0, silenceAfterSpeechMs: null });
  });

  it('adds up several segments and clamps to the window', () => {
    expect(summarizeWindow([{ t0: 0, t1: 20 }, { t0: 50, t1: 120 }], 1000)).toEqual({
      speechMs: 700,
      silenceAfterSpeechMs: 0,
    });
  });
});

describe('stepVadEndpointer', () => {
  it('does not start on 200 ms of speech', () => {
    const r = stepVadEndpointer(initialVadEndpointerState, { speechMs: 200, silenceAfterSpeechMs: 0 }, 1000);
    expect(r.event).toBe('none');
    expect(r.state.speechStarted).toBe(false);
  });

  it('starts on 300 ms of speech', () => {
    const r = stepVadEndpointer(initialVadEndpointerState, { speechMs: 300, silenceAfterSpeechMs: 0 }, 1000);
    expect(r.event).toBe('speech-start');
    expect(r.state).toEqual({ speechStarted: true, startedAtMs: 1000 });
  });

  it('keeps going after 400 ms of silence', () => {
    expect(stepVadEndpointer(started, { speechMs: 300, silenceAfterSpeechMs: 400 }, 2000).event).toBe('none');
  });

  it('ends after 500 ms of silence', () => {
    expect(stepVadEndpointer(started, { speechMs: 200, silenceAfterSpeechMs: 500 }, 2000).event).toBe('end');
  });

  it('ends on a window without speech', () => {
    expect(stepVadEndpointer(started, { speechMs: 0, silenceAfterSpeechMs: null }, 2000).event).toBe('end');
  });

  it('never ends without speech having started', () => {
    let state = initialVadEndpointerState;
    for (let t = 0; t < 60000; t += 300) {
      const r = stepVadEndpointer(state, { speechMs: 0, silenceAfterSpeechMs: null }, t);
      expect(r.event).toBe('none');
      state = r.state;
    }
  });

  it('forces an end at 30 s of talking', () => {
    expect(stepVadEndpointer(started, { speechMs: 1000, silenceAfterSpeechMs: 0 }, 29999).event).toBe('none');
    expect(stepVadEndpointer(started, { speechMs: 1000, silenceAfterSpeechMs: 0 }, 30000).event).toBe('max-length');
  });
});
