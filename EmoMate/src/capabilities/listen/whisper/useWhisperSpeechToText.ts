/**
 * Whisper recognizer with the same interface as useSpeechToText. It never updates `transcript`
 * while listening (no interim text), so the machine's iOS endpoint timer never fires for it;
 * `transcript` and `lastSession` are set together when a session ends.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { getRecordingPermissionsAsync } from 'expo-audio';
import { debugLog } from '../../../utils/debug';
import { usePeopleStore } from '../../../store/peopleStore';
import { useChatStore } from '../../../store/chatStore';
import { ASR_BRANDS } from '../../../constants/asrVocabulary';
import type { SpeechSession, UseSpeechToTextReturn } from '../useSpeechToText';
import type { SessionReport } from '../speechSessionTracker';
import { createWhisperSession } from './whisperSession';
import { startMic, stopMic } from './micStream';
import { detectSpeech, transcribe } from './engine';
import { buildWhisperPrompt, whisperLanguage } from './prompt';
import { useWhisperModelStore } from './whisperModelStore';
import { MAX_WHISPER_FAILURES, WHISPER_FAILED } from './whisperConfig';

// Session ids in their own range, so a switch between the iOS and Whisper recognizers never
// publishes the same id twice in a row (consumers react to id changes)
const SESSION_ID_BASE = 1_000_000_000;

function promptAndLanguage() {
  const history = useChatStore.getState().chatHistory;
  let lastUser: string | null = null;
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i].role === 'user') {
      lastUser = history[i].content;
      break;
    }
  }
  const language = whisperLanguage(lastUser);
  return { prompt: buildWhisperPrompt(usePeopleStore.getState().people, ASR_BRANDS, language), language };
}

export function useWhisperSpeechToText(): UseSpeechToTextReturn {
  const status = useWhisperModelStore((s) => s.status);
  const disabledForRun = useWhisperModelStore((s) => s.disabledForRun);
  const isSupported = status === 'ready' && !disabledForRun;

  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [lastSession, setLastSession] = useState<SpeechSession | null>(null);
  const sessionIdRef = useRef(SESSION_ID_BASE);
  const failuresRef = useRef(0);

  const publish = useCallback((r: SessionReport) => {
    if (r.errorCode === WHISPER_FAILED) {
      failuresRef.current += 1;
      if (failuresRef.current >= MAX_WHISPER_FAILURES) {
        debugLog('Whisper', `${failuresRef.current} failures in a row: back to iOS recognition for this run`);
        useWhisperModelStore.getState().disableForRun();
      }
    } else if (r.errorCode === null) {
      failuresRef.current = 0;
    }
    sessionIdRef.current += 1;
    setIsListening(false);
    setError(r.errorCode ? `Speech recognition error: ${r.errorCode}` : null);
    setTranscript(r.transcript);
    setLastSession({ id: sessionIdRef.current, ...r });
  }, []);

  const publishRef = useRef(publish);
  publishRef.current = publish;

  const sessionRef = useRef<ReturnType<typeof createWhisperSession> | null>(null);
  if (!sessionRef.current) {
    sessionRef.current = createWhisperSession(
      {
        startMic,
        stopMic,
        detectSpeech,
        transcribe,
        promptAndLanguage,
        now: () => Date.now(),
        setInterval: (fn, ms) => setInterval(fn, ms),
        clearInterval: (h) => clearInterval(h as ReturnType<typeof setInterval>),
        log: (line) => debugLog('Whisper', line),
      },
      {
        onStart: () => {
          setIsListening(true);
          setError(null);
        },
        onEnd: (r) => publishRef.current(r),
      },
    );
  }
  // Unmount: release the mic
  useEffect(() => () => sessionRef.current?.stop(), []);

  const startListening = useCallback(async () => {
    setTranscript('');
    if (!isSupported) {
      publish({ transcript: '', fatalError: false, durationMs: 0, errorCode: WHISPER_FAILED });
      return;
    }
    try {
      const permission = await getRecordingPermissionsAsync();
      if (!permission.granted) {
        setError('麦克风权限未授予，请在设置中开启');
        publish({ transcript: '', fatalError: true, durationMs: 0, errorCode: null });
        return;
      }
    } catch {
      // Permission check failing is not a reason to stop listening; the mic start will tell
    }
    sessionRef.current?.start();
  }, [isSupported, publish]);

  const stopListening = useCallback(() => sessionRef.current?.stop(), []);

  const clearTranscript = useCallback(() => {
    setTranscript('');
    setError(null);
  }, []);

  return { isListening, transcript, error, startListening, stopListening, clearTranscript, isSupported, lastSession };
}
