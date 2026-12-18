/**
 * Mounts both recognizers and hands out the one that runs the next session: Whisper once its
 * model is loaded (and not disabled for this run), else the iOS recognizer. The choice is made
 * inside startListening (from refs, so a start callback from an earlier render still picks
 * right), and a session counts as open from startListening until that recognizer publishes its
 * session: the engine never changes while a session starts, captures or transcribes.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSpeechToText, type SpeechSession, type UseSpeechToTextReturn } from './useSpeechToText';
import { useWhisperSpeechToText } from './whisper/useWhisperSpeechToText';
import { pickRecognizer, type RecognizerKind } from './recognizerSelection';
import { useActiveRecognizerStore } from './activeRecognizerStore';

export function useRecognizer(): UseSpeechToTextReturn & { kind: RecognizerKind } {
  const ios = useSpeechToText();
  const whisper = useWhisperSpeechToText();
  const recognizers = useRef({ ios, whisper });
  recognizers.current = { ios, whisper };

  const [kind, setKindState] = useState<RecognizerKind>(() => pickRecognizer('ios', whisper.isSupported, false));
  const kindRef = useRef(kind);
  const sessionOpenRef = useRef(false);
  const active = kind === 'whisper' ? whisper : ios;

  // Sessions published by the active recognizer, passed on once each. Kept in state so an engine
  // switch never re-publishes the other recognizer's old session.
  const [lastSession, setLastSession] = useState<SpeechSession | null>(null);
  const seenIdRef = useRef(active.lastSession?.id);

  const switchTo = useCallback((next: RecognizerKind) => {
    if (next === kindRef.current) return;
    kindRef.current = next;
    // The other recognizer's last session was already handled
    seenIdRef.current = recognizers.current[next].lastSession?.id;
    setKindState(next);
  }, []);

  const lastId = active.lastSession?.id;
  useEffect(() => {
    if (kind !== kindRef.current) return; // a switch is still rendering
    if (lastId === seenIdRef.current) return;
    seenIdRef.current = lastId;
    sessionOpenRef.current = false;
    setLastSession(recognizers.current[kind].lastSession);
  }, [lastId, kind]);

  // While idle, follow Whisper becoming usable or not (also shown in the test panel)
  const busy = sessionOpenRef.current || active.isListening;
  useEffect(() => {
    if (!busy) switchTo(pickRecognizer(kindRef.current, whisper.isSupported, false));
  }, [busy, whisper.isSupported, lastSession, switchTo]);

  // Shown on the settings page
  useEffect(() => {
    useActiveRecognizerStore.getState().setKind(kind);
  }, [kind]);
  useEffect(() => () => useActiveRecognizerStore.getState().setKind(null), []);

  const startListening = useCallback(() => {
    const current = recognizers.current[kindRef.current];
    if (!sessionOpenRef.current && !current.isListening) {
      switchTo(pickRecognizer(kindRef.current, recognizers.current.whisper.isSupported, false));
    }
    sessionOpenRef.current = true;
    recognizers.current[kindRef.current].startListening();
  }, [switchTo]);

  const stopListening = useCallback(() => recognizers.current[kindRef.current].stopListening(), []);

  return {
    ...active,
    lastSession,
    startListening,
    stopListening,
    // The machine only needs to know listening works at all: iOS stays the fallback
    isSupported: active.isSupported,
    kind,
  };
}
