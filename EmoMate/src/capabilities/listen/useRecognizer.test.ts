import { act, renderHook } from '@testing-library/react-native';
import type { SpeechSession, UseSpeechToTextReturn } from './useSpeechToText';

function fake(): UseSpeechToTextReturn & { starts: number; stops: number } {
  const r = {
    isListening: false,
    transcript: '',
    error: null,
    isSupported: true,
    lastSession: null as SpeechSession | null,
    starts: 0,
    stops: 0,
    startListening: () => {
      r.starts += 1;
    },
    stopListening: () => {
      r.stops += 1;
    },
    clearTranscript: () => {},
  };
  return r;
}

let mockIos = fake();
let mockWhisper = fake();
jest.mock('./useSpeechToText', () => ({ useSpeechToText: () => ({ ...mockIos }) }));
jest.mock('./whisper/useWhisperSpeechToText', () => ({ useWhisperSpeechToText: () => ({ ...mockWhisper }) }));

import { useRecognizer } from './useRecognizer';
import { useActiveRecognizerStore } from './activeRecognizerStore';

const session = (id: number, transcript: string): SpeechSession => ({
  id,
  transcript,
  fatalError: false,
  durationMs: 2000,
  errorCode: null,
});

describe('useRecognizer', () => {
  beforeEach(() => {
    mockIos = fake();
    mockWhisper = fake();
    mockWhisper.isSupported = false;
  });

  it('starts Whisper as soon as it is usable, even through a start callback from before', async () => {
    const { result, rerender } = await renderHook(() => useRecognizer());
    expect(result.current.kind).toBe('ios');
    const staleStart = result.current.startListening;
    mockWhisper.isSupported = true;
    await rerender({});
    await act(async () => staleStart());
    expect(mockWhisper.starts).toBe(1);
    expect(mockIos.starts).toBe(0);
  });

  it('publishes the recognizer in use for the settings page, and clears it on unmount', async () => {
    const { rerender, unmount } = await renderHook(() => useRecognizer());
    expect(useActiveRecognizerStore.getState().kind).toBe('ios');
    mockWhisper.isSupported = true;
    await rerender({});
    expect(useActiveRecognizerStore.getState().kind).toBe('whisper');
    await unmount();
    expect(useActiveRecognizerStore.getState().kind).toBeNull();
  });

  it('sends stop to the recognizer that was started', async () => {
    const { result, rerender } = await renderHook(() => useRecognizer());
    const { startListening, stopListening } = result.current;
    mockWhisper.isSupported = true;
    await rerender({});
    await act(async () => startListening());
    await act(async () => stopListening());
    expect(mockWhisper.stops).toBe(1);
    expect(mockIos.stops).toBe(0);
  });

  it('passes on the started recognizer session and no old one', async () => {
    mockWhisper.lastSession = session(1_000_000_001, 'old whisper');
    mockIos.lastSession = session(3, 'old ios');
    const { result, rerender } = await renderHook(() => useRecognizer());
    expect(result.current.lastSession).toBeNull();
    mockWhisper.isSupported = true;
    await rerender({});
    await act(async () => result.current.startListening());
    await rerender({});
    expect(result.current.lastSession).toBeNull();
    mockWhisper.lastSession = session(1_000_000_002, '用 GitHub 看看');
    await rerender({});
    expect(result.current.lastSession?.transcript).toBe('用 GitHub 看看');
  });

  it('keeps the engine while a session is open', async () => {
    mockWhisper.isSupported = true;
    const { result, rerender } = await renderHook(() => useRecognizer());
    expect(result.current.kind).toBe('whisper');
    await act(async () => result.current.startListening());
    mockWhisper.isSupported = false;
    await rerender({});
    expect(result.current.kind).toBe('whisper');
    mockWhisper.lastSession = session(1_000_000_005, '');
    await rerender({});
    await rerender({});
    expect(result.current.kind).toBe('ios');
  });
});
