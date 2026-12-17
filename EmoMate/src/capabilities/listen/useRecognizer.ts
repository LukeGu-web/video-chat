/**
 * Mounts both recognizers and hands out the one that runs the next session: Whisper once its
 * model is loaded (and not disabled for this run), else the iOS recognizer. A session counts as
 * running from startListening until that recognizer publishes its session, so the switch never
 * happens while a session starts, captures or transcribes.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSpeechToText, type SpeechSession, type UseSpeechToTextReturn } from './useSpeechToText';
import { useWhisperSpeechToText } from './whisper/useWhisperSpeechToText';
import { pickRecognizer, type RecognizerKind } from './recognizerSelection';

export function useRecognizer(): UseSpeechToTextReturn & { kind: RecognizerKind } {
  const ios = useSpeechToText();
  const whisper = useWhisperSpeechToText();
  const [kind, setKind] = useState<RecognizerKind>(() => pickRecognizer('ios', whisper.isSupported, false));
  const [sessionOpen, setSessionOpen] = useState(false);
  const active = kind === 'whisper' ? whisper : ios;

  // Sessions published by the active recognizer, passed on once each. Kept in state so an engine
  // switch never re-publishes the other recognizer's old session.
  const [lastSession, setLastSession] = useState<SpeechSession | null>(null);
  const lastId = active.lastSession?.id;
  const seenIdRef = useRef(lastId);
  useEffect(() => {
    if (lastId === seenIdRef.current) return;
    seenIdRef.current = lastId;
    setSessionOpen(false);
    setLastSession(active.lastSession);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastId]);

  const busy = sessionOpen || active.isListening;
  useEffect(() => {
    const next = pickRecognizer(kind, whisper.isSupported, busy);
    if (next !== kind) {
      // The other recognizer's last session was already handled
      seenIdRef.current = (next === 'whisper' ? whisper : ios).lastSession?.id;
      setKind(next);
    }
  }, [kind, whisper.isSupported, busy, whisper, ios]);

  const activeStart = active.startListening;
  const startListening = useCallback(() => {
    setSessionOpen(true);
    activeStart();
  }, [activeStart]);

  return {
    ...active,
    lastSession,
    startListening,
    // The machine only needs to know listening works at all: iOS stays the fallback
    isSupported: active.isSupported,
    kind,
  };
}
