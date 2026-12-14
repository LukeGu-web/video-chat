/**
 * Listening state machine for continuous (half-duplex) voice conversation.
 *
 * Pure reducer: it never touches timers, React or Expo. It returns the next
 * state plus a list of effects that the caller (useContinuousListening) executes.
 *
 * Phases:
 *   off         - not listening (muted, backgrounded, unfocused, fatal error)
 *   listening   - a speech-recognition session is (or should be) running
 *   backoff     - last session produced nothing useful; waiting before restarting
 *                 (short after a healthy end, growing after failed sessions)
 *   processing  - a valid utterance was sent; the AI turn has not produced sound yet
 *   speaking    - the AI is loading / generating / speaking
 *   cooldown    - AI just finished; short pause so the speaker tail is not picked up
 */

import { filterUtterance } from './speechFilter';
import { isHealthyEmptySession } from './speechErrors';
import {
  BACKOFF_STEPS_MS,
  COOLDOWN_MS,
  END_OF_SPEECH_SILENCE_MS,
  QUICK_RESTART_MS,
  TURN_TIMEOUT_MS,
} from './listeningConfig';

export type ListeningPhase =
  | 'off'
  | 'listening'
  | 'backoff'
  | 'processing'
  | 'speaking'
  | 'cooldown';

export type TimerId = 'restart' | 'cooldown' | 'turnTimeout' | 'endpoint';

export interface ListeningState {
  phase: ListeningPhase;
  /** enabled && !muted && foreground && focused */
  gatesOpen: boolean;
  /** Permission/unsupported error; blocks restarts until the gates change */
  fatal: boolean;
  /** AI is loading, generating or speaking */
  busy: boolean;
  /** The startConversation promise has settled for the current turn */
  conversationReturned: boolean;
  emptyStreak: number;
  lastTurnEndedAt: number | null;
}

export type ListeningEvent =
  | { type: 'GATES_CHANGED'; open: boolean }
  | { type: 'TRANSCRIPT_UPDATED'; transcript: string }
  | {
      type: 'SESSION_ENDED';
      transcript: string;
      fatalError: boolean;
      /** From the recognizer's start event to its end; 0 if it never started */
      durationMs: number;
      /** Non-fatal error reported during the session, if any */
      errorCode: string | null;
      now: number;
    }
  | { type: 'BUSY_CHANGED'; busy: boolean; now: number }
  | { type: 'CONVERSATION_RETURNED'; now: number }
  | { type: 'TIMER_FIRED'; timer: TimerId; now: number };

export type ListeningEffect =
  | { type: 'startStt' }
  | { type: 'stopStt' }
  | { type: 'clearTimers' }
  | { type: 'sendUtterance'; text: string }
  | { type: 'scheduleTimer'; timer: TimerId; delayMs: number };

export interface ReduceResult {
  state: ListeningState;
  effects: ListeningEffect[];
}

export const initialListeningState: ListeningState = {
  phase: 'off',
  gatesOpen: false,
  fatal: false,
  busy: false,
  conversationReturned: false,
  emptyStreak: 0,
  lastTurnEndedAt: null,
};

const turnTimeoutEffect: ListeningEffect = {
  type: 'scheduleTimer',
  timer: 'turnTimeout',
  delayMs: TURN_TIMEOUT_MS,
};

function enterCooldown(state: ListeningState, now: number): ReduceResult {
  return {
    state: { ...state, phase: 'cooldown', lastTurnEndedAt: now },
    effects: [
      { type: 'clearTimers' },
      { type: 'scheduleTimer', timer: 'cooldown', delayMs: COOLDOWN_MS },
    ],
  };
}

function startListening(state: ListeningState): ReduceResult {
  return {
    state: { ...state, phase: 'listening' },
    effects: [{ type: 'clearTimers' }, { type: 'startStt' }],
  };
}

export function listeningReducer(
  state: ListeningState,
  event: ListeningEvent
): ReduceResult {
  switch (event.type) {
    case 'GATES_CHANGED': {
      if (!event.open) {
        const next = { ...state, gatesOpen: false, fatal: false };
        if (state.phase === 'off') return { state: next, effects: [] };
        return {
          state: { ...next, phase: 'off' },
          effects: [{ type: 'clearTimers' }, { type: 'stopStt' }],
        };
      }
      const next = { ...state, gatesOpen: true, fatal: false };
      if (state.phase !== 'off') return { state: next, effects: [] };
      if (state.busy) {
        // The AI is mid-turn: wait for it to finish instead of listening over it
        return {
          state: { ...next, phase: 'speaking' },
          effects: [turnTimeoutEffect],
        };
      }
      return startListening(next);
    }

    case 'SESSION_ENDED': {
      // Sessions ending in any other phase were caused by our own stopStt
      if (state.phase !== 'listening') return { state, effects: [] };
      if (event.fatalError) {
        return {
          state: { ...state, phase: 'off', fatal: true },
          effects: [{ type: 'clearTimers' }],
        };
      }
      const msSinceTurnEnd =
        state.lastTurnEndedAt === null ? null : event.now - state.lastTurnEndedAt;
      if (filterUtterance(event.transcript, msSinceTurnEnd).accepted) {
        return {
          state: {
            ...state,
            phase: 'processing',
            conversationReturned: false,
            emptyStreak: 0,
          },
          effects: [
            { type: 'clearTimers' },
            { type: 'stopStt' },
            { type: 'sendUtterance', text: event.transcript },
            turnTimeoutEffect,
          ],
        };
      }
      if (isHealthyEmptySession(event.durationMs, event.errorCode)) {
        // The user was just quiet: listen again right away so the next words are not missed
        return {
          state: { ...state, phase: 'backoff', emptyStreak: 0 },
          effects: [
            { type: 'clearTimers' },
            { type: 'scheduleTimer', timer: 'restart', delayMs: QUICK_RESTART_MS },
          ],
        };
      }
      // Failed session: back off so a broken mic or recognizer cannot spin in a restart loop
      const delayMs =
        BACKOFF_STEPS_MS[Math.min(state.emptyStreak, BACKOFF_STEPS_MS.length - 1)];
      return {
        state: { ...state, phase: 'backoff', emptyStreak: state.emptyStreak + 1 },
        effects: [
          { type: 'clearTimers' },
          { type: 'scheduleTimer', timer: 'restart', delayMs },
        ],
      };
    }

    case 'BUSY_CHANGED': {
      const next = { ...state, busy: event.busy };
      if (event.busy) {
        if (state.phase === 'listening' || state.phase === 'backoff' || state.phase === 'cooldown') {
          // The AI started on its own (e.g. proactive talk) or resumed between sentences
          return {
            state: { ...next, phase: 'speaking', conversationReturned: true },
            effects: [{ type: 'clearTimers' }, { type: 'stopStt' }, turnTimeoutEffect],
          };
        }
        if (state.phase === 'processing') {
          return { state: { ...next, phase: 'speaking' }, effects: [] };
        }
        return { state: next, effects: [] };
      }
      if (
        (state.phase === 'processing' || state.phase === 'speaking') &&
        state.conversationReturned
      ) {
        return enterCooldown(next, event.now);
      }
      if (state.phase === 'cooldown') {
        // The turn timeout ended the turn while she was still speaking, so the cooldown
        // timer was ignored: start a fresh cooldown now that she has stopped
        return enterCooldown(next, event.now);
      }
      return { state: next, effects: [] };
    }

    case 'CONVERSATION_RETURNED': {
      const next = { ...state, conversationReturned: true };
      if ((state.phase === 'processing' || state.phase === 'speaking') && !state.busy) {
        return enterCooldown(next, event.now);
      }
      return { state: next, effects: [] };
    }

    case 'TRANSCRIPT_UPDATED': {
      // Every change restarts the silence countdown; the timer firing means the user stopped talking
      if (state.phase !== 'listening' || event.transcript.trim().length === 0) {
        return { state, effects: [] };
      }
      return {
        state,
        effects: [
          { type: 'scheduleTimer', timer: 'endpoint', delayMs: END_OF_SPEECH_SILENCE_MS },
        ],
      };
    }

    case 'TIMER_FIRED': {
      if (event.timer === 'endpoint') {
        // Stop the recognizer to get its final result; SESSION_ENDED then moves the phase on
        return {
          state,
          effects: state.phase === 'listening' ? [{ type: 'stopStt' }] : [],
        };
      }
      if (event.timer === 'turnTimeout') {
        if (state.phase === 'processing' || state.phase === 'speaking') {
          return enterCooldown({ ...state, conversationReturned: true }, event.now);
        }
        return { state, effects: [] };
      }
      const expectedPhase = event.timer === 'restart' ? 'backoff' : 'cooldown';
      if (state.phase !== expectedPhase || !state.gatesOpen || state.busy) {
        return { state, effects: [] };
      }
      return startListening(state);
    }
  }
}
