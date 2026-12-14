// Runs the player's inline WebView script against fake Web Audio objects.
jest.mock('react-native-webview', () => 'WebView');

import { HTML } from './AmplifiedAudioPlayer';

type Listener = () => void;

function setup(initialState: string, resumeBehavior: 'resolve' | 'hang') {
  const posted: any[] = [];
  const audios: FakeAudio[] = [];
  const createMediaElementSource = jest.fn(() => ({ connect: jest.fn(), disconnect: jest.fn() }));

  class FakeAudio {
    src = '';
    listeners: Record<string, Listener[]> = {};
    constructor() {
      audios.push(this);
    }
    addEventListener(name: string, fn: Listener) {
      (this.listeners[name] ||= []).push(fn);
    }
    play() {
      return Promise.resolve();
    }
    pause() {}
    fire(name: string) {
      (this.listeners[name] || []).forEach((fn) => fn());
    }
  }

  const ctx: any = {
    state: initialState,
    destination: {},
    createGain: () => ({ gain: { value: 1 }, connect: jest.fn() }),
    createMediaElementSource,
    resume: jest.fn(() =>
      resumeBehavior === 'resolve'
        ? Promise.resolve().then(() => {
            ctx.state = 'running';
          })
        : new Promise(() => {}),
    ),
  };

  const win: any = {
    ReactNativeWebView: { postMessage: (s: string) => posted.push(JSON.parse(s)) },
    AudioContext: function () {
      return ctx;
    },
  };

  const script = HTML.split('<script>')[1].split('</script>')[0];
  new Function('window', 'Audio', 'setTimeout', 'clearTimeout', script)(win, FakeAudio, setTimeout, clearTimeout);

  const play = () => {
    win.handleNativeMessage(JSON.stringify({ type: 'play', id: 'p1', gain: 3, data: '' }));
    audios[audios.length - 1].fire('play');
  };
  const started = () => posted.filter((m) => m.type === 'started');
  const stop = () => win.handleNativeMessage(JSON.stringify({ type: 'stop' }));
  return { ctx, play, stop, started, createMediaElementSource };
}

describe('AmplifiedAudioPlayer script', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('resumes an interrupted context before routing audio through the gain node', async () => {
    const t = setup('interrupted', 'resolve');
    t.play();
    await jest.runAllTimersAsync();
    expect(t.ctx.resume).toHaveBeenCalled();
    expect(t.createMediaElementSource).toHaveBeenCalledTimes(1);
    expect(t.started()).toHaveLength(1);
  });

  it('plays without the gain node when the context does not come back', async () => {
    const t = setup('interrupted', 'hang');
    t.play();
    await jest.runAllTimersAsync();
    // A non-running graph would swallow the sound, so the element plays on its own.
    expect(t.createMediaElementSource).not.toHaveBeenCalled();
    expect(t.started()).toHaveLength(1);
  });

  it('drops a waiting play that was replaced before the context came back', async () => {
    const t = setup('interrupted', 'hang');
    t.play();
    t.stop();
    await jest.runAllTimersAsync();
    expect(t.createMediaElementSource).not.toHaveBeenCalled();
    expect(t.started()).toHaveLength(0);
  });

  it('connects right away when the context is running', async () => {
    const t = setup('running', 'resolve');
    t.play();
    await jest.runAllTimersAsync();
    expect(t.ctx.resume).not.toHaveBeenCalled();
    expect(t.createMediaElementSource).toHaveBeenCalledTimes(1);
    expect(t.started()).toHaveLength(1);
  });
});
