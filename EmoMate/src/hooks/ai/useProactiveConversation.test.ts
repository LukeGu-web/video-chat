jest.mock('../../constants/ai', () => ({
  PROACTIVE_CONVERSATION_CONFIG: {
    silenceDetection: { shortPause: 60000, mediumPause: 120000, longPause: 180000 },
  },
  selectProactiveTopic: (stage: string) => `topic-${stage}`,
  FISH_AUDIO_CONFIG: { voices: { lanlan: 'v' } },
}));
jest.mock('../../capabilities/speak', () => ({
  TTSQueue: jest.fn().mockImplementation(() => ({
    enqueue: jest.fn(async () => {}),
    waitForCompletion: jest.fn(async () => {}),
    cancel: jest.fn(async () => {}),
    getStatus: () => ({ pending: 0, ready: 0, synthesizing: 0 }),
  })),
}));
jest.mock('../../capabilities/motion', () => ({
  motionCoordinator: { onVisemes: jest.fn(), onStopVisemes: jest.fn() },
}));
jest.mock('../../capabilities/speak/textToViseme', () => ({
  textToViseme: () => ({ visemes: [], totalDuration: 0 }),
}));
jest.mock('./useTopicSeeds', () => ({ useTopicSeeds: () => [] }));
jest.mock('../../utils/audioModeManager', () => ({
  audioModeManager: { whenNotRecording: jest.fn(async () => true) },
}));

import { act, renderHook } from '@testing-library/react-native';
import { useProactiveConversation } from './useProactiveConversation';

const messages = [{ id: '1', role: 'user', content: 'hi', timestamp: 0 }] as never[];

describe('useProactiveConversation while the user is in settings (paused)', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  const setup = async (paused: boolean) => {
    const onProactiveMessage = jest.fn(async () => {});
    const hook = await renderHook(
      ({ paused: p }: { paused: boolean }) =>
        useProactiveConversation({
          enabled: true,
          paused: p,
          messages,
          isLoading: false,
          isSpeaking: false,
          onProactiveMessage,
        }),
      { initialProps: { paused } }
    );
    return { ...hook, onProactiveMessage };
  };

  it('says nothing while paused, even when the timer is started', async () => {
    const { result, onProactiveMessage } = await setup(true);
    await act(async () => {
      result.current.startTimer();
      jest.advanceTimersByTime(200000);
    });
    expect(onProactiveMessage).not.toHaveBeenCalled();
  });

  it('pausing clears a running timer', async () => {
    const { result, rerender, onProactiveMessage } = await setup(false);
    await act(async () => {
      result.current.startTimer();
      jest.advanceTimersByTime(50000);
    });
    await rerender({ paused: true });
    await act(async () => {
      jest.advanceTimersByTime(200000);
    });
    expect(onProactiveMessage).not.toHaveBeenCalled();
  });

  it('a line asked for while paused (a greeting) is not said', async () => {
    const { result, onProactiveMessage } = await setup(true);
    await act(async () => {
      await result.current.speak('Tracy来啦!');
    });
    expect(onProactiveMessage).not.toHaveBeenCalled();
  });

  it('back on the home screen the silence is counted from that moment', async () => {
    const { result, rerender, onProactiveMessage } = await setup(false);
    await act(async () => {
      result.current.startTimer();
      jest.advanceTimersByTime(50000);
    });
    await rerender({ paused: true });
    await act(async () => {
      jest.advanceTimersByTime(30000);
    });
    await rerender({ paused: false });
    await act(async () => {
      jest.advanceTimersByTime(59000);
    });
    expect(onProactiveMessage).not.toHaveBeenCalled();
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(onProactiveMessage).toHaveBeenCalledWith('topic-short');
  });
});
