import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import {
  initialListeningState,
  listeningReducer,
  type ListeningEffect,
  type ListeningEvent,
  type ListeningPhase,
  type ListeningState,
  type ReduceResult,
  type TimerId,
} from './listeningMachine';
import type { SpeechSession } from './useSpeechToText';
import { debugLog } from '../../utils/debug';

export interface UseContinuousListeningParams {
  /** False until speech recognition support is confirmed */
  enabled: boolean;
  isMuted: boolean;
  isFocused: boolean;
  /** isLoading || isGenerating || isSpeaking from useChatAI */
  busy: boolean;
  /** Live (interim) transcript of the running STT session */
  transcript: string;
  lastSession: SpeechSession | null;
  startListening: () => void;
  stopListening: () => void;
  clearTranscript: () => void;
  startConversation: (text: string) => Promise<void>;
}

/** Why and how long a backoff waits, for the Listening log; empty for other phases */
function backoffDetail(result: ReduceResult, event: ListeningEvent): string {
  if (result.state.phase !== 'backoff') return '';
  const restart = result.effects.find(
    (e) => e.type === 'scheduleTimer' && e.timer === 'restart'
  );
  const wait = restart && restart.type === 'scheduleTimer' ? restart.delayMs : '?';
  const kind = result.state.emptyStreak === 0 ? 'quick' : `fail#${result.state.emptyStreak}`;
  const session =
    event.type === 'SESSION_ENDED'
      ? ` dur=${event.durationMs} err=${event.errorCode ?? '-'}`
      : '';
  return ` wait=${wait}ms ${kind}${session}`;
}

/**
 * Runs the pure listening state machine against the real world:
 * feeds it events (gates, AI busy state, finished STT sessions, timers)
 * and executes the effects it returns (start/stop STT, send utterance, timers).
 */
export function useContinuousListening(
  params: UseContinuousListeningParams
): { phase: ListeningPhase } {
  const { enabled, isMuted, isFocused, busy, transcript, lastSession } = params;

  const [phase, setPhase] = useState<ListeningPhase>(initialListeningState.phase);
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');

  const stateRef = useRef<ListeningState>(initialListeningState);
  const timersRef = useRef<Map<TimerId, ReturnType<typeof setTimeout>>>(new Map());
  // Latest callbacks, so dispatch never goes stale
  const paramsRef = useRef(params);
  paramsRef.current = params;

  const dispatchRef = useRef<(event: ListeningEvent) => void>(() => {});

  const clearTimers = useCallback(() => {
    timersRef.current.forEach((t) => clearTimeout(t));
    timersRef.current.clear();
  }, []);

  const runEffect = useCallback(
    (effect: ListeningEffect) => {
      const p = paramsRef.current;
      switch (effect.type) {
        case 'startStt':
          p.startListening();
          break;
        case 'stopStt':
          p.stopListening();
          break;
        case 'clearTimers':
          clearTimers();
          break;
        case 'scheduleTimer': {
          const existing = timersRef.current.get(effect.timer);
          if (existing) clearTimeout(existing);
          timersRef.current.set(
            effect.timer,
            setTimeout(() => {
              timersRef.current.delete(effect.timer);
              dispatchRef.current({
                type: 'TIMER_FIRED',
                timer: effect.timer,
                now: Date.now(),
              });
            }, effect.delayMs)
          );
          break;
        }
        case 'sendUtterance':
          p.clearTranscript();
          p.startConversation(effect.text)
            .catch((err) => {
              console.warn('[ContinuousListening] startConversation failed:', err);
            })
            .finally(() => {
              dispatchRef.current({ type: 'CONVERSATION_RETURNED', now: Date.now() });
            });
          break;
      }
    },
    [clearTimers]
  );

  const dispatch = useCallback(
    (event: ListeningEvent) => {
      const result = listeningReducer(stateRef.current, event);
      if (result.state.phase !== stateRef.current.phase) {
        // Timestamps make it possible to see where a slow reply loses its time
        debugLog(
          'Listening',
          `${stateRef.current.phase} -> ${result.state.phase} (${event.type})${backoffDetail(
            result,
            event
          )} @${Date.now()}`
        );
      }
      stateRef.current = result.state;
      setPhase(result.state.phase);
      result.effects.forEach(runEffect);
    },
    [runEffect]
  );
  dispatchRef.current = dispatch;

  // Track foreground/background
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      setAppActive(next === 'active');
    });
    return () => sub.remove();
  }, []);

  const gatesOpen = enabled && !isMuted && isFocused && appActive;
  useEffect(() => {
    dispatch({ type: 'GATES_CHANGED', open: gatesOpen });
  }, [gatesOpen, dispatch]);

  useEffect(() => {
    dispatch({ type: 'BUSY_CHANGED', busy, now: Date.now() });
  }, [busy, dispatch]);

  useEffect(() => {
    dispatch({ type: 'TRANSCRIPT_UPDATED', transcript });
  }, [transcript, dispatch]);

  useEffect(() => {
    if (!lastSession) return;
    dispatch({
      type: 'SESSION_ENDED',
      transcript: lastSession.transcript,
      fatalError: lastSession.fatalError,
      durationMs: lastSession.durationMs,
      errorCode: lastSession.errorCode,
      now: Date.now(),
    });
    // Only the session id identifies a new session
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastSession?.id, dispatch]);

  // Stop everything on unmount
  useEffect(() => {
    return () => {
      clearTimers();
      if (stateRef.current.phase !== 'off') {
        paramsRef.current.stopListening();
      }
    };
  }, [clearTimers]);

  return { phase };
}
