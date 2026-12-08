import { createSessionTracker } from './speechSessionTracker';

describe('createSessionTracker', () => {
  it('reports transcript, duration and error of a normal session', () => {
    const t = createSessionTracker();
    t.begin();
    t.onStart(1000);
    t.onResult('你好');
    t.onError('no-speech', false);
    expect(t.onEnd(6000)).toEqual({
      transcript: '你好',
      fatalError: false,
      durationMs: 5000,
      errorCode: 'no-speech',
    });
  });

  it('reports 0ms when the session never started', () => {
    const t = createSessionTracker();
    t.begin();
    t.onError('audio-capture', false);
    expect(t.onEnd(5000)).toMatchObject({ durationMs: 0, errorCode: 'audio-capture' });
  });

  // Review I-1: a session that fails before `start` must not resend the previous utterance
  it('does not carry the previous transcript into a session that failed before start', () => {
    const t = createSessionTracker();
    t.begin();
    t.onStart(0);
    t.onResult('这是什么');
    t.onEnd(3000);

    t.begin();
    t.onError('audio-capture', false);
    expect(t.onEnd(3100)).toMatchObject({ transcript: '', durationMs: 0 });
  });

  it('does not carry a fatal flag into the next session', () => {
    const t = createSessionTracker();
    t.begin();
    t.onError('not-allowed', true);
    t.onEnd(100);

    t.begin();
    t.onError('audio-capture', false);
    expect(t.onEnd(200).fatalError).toBe(false);
  });

  it('does not carry an error code into the next session', () => {
    const t = createSessionTracker();
    t.begin();
    t.onStart(0);
    t.onError('busy', false);
    t.onEnd(2000);

    t.begin();
    t.onStart(3000);
    expect(t.onEnd(8000).errorCode).toBeNull();
  });

  // Review I-2: a later silence code must not hide a real failure
  it('keeps a failure code when a silence code arrives after it', () => {
    const t = createSessionTracker();
    t.begin();
    t.onStart(0);
    t.onError('audio-capture', false);
    t.onError('no-speech', false);
    expect(t.onEnd(5000).errorCode).toBe('audio-capture');
  });

  it('lets a failure code replace an earlier silence code', () => {
    const t = createSessionTracker();
    t.begin();
    t.onStart(0);
    t.onError('no-speech', false);
    t.onError('network', false);
    expect(t.onEnd(5000).errorCode).toBe('network');
  });
});
