import { useEffect, useRef } from 'react';
import { AppState, AppStateStatus } from 'react-native';
import { useMemoryStore } from '../store/memoryStore';
import { useMemoryExtraction } from './useMemoryExtraction';
import { ChatMessage } from '../store/chatStore';
import { selectUnanalyzed, shouldExtractBeforeExpiry } from '../capabilities/people';
import { debugLog } from '../utils/debug';

const SILENCE_THRESHOLD_MS = 5 * 60 * 1000; // 5 minutes

interface UseMemoryTriggersProps {
  messages: ChatMessage[];
  enabled?: boolean;
}

/**
 * Decides when memory extraction runs. Which messages it reads is decided by the
 * persisted cursor in memoryStore, so triggers never overlap or re-read old messages.
 */
export function useMemoryTriggers({ messages, enabled = true }: UseMemoryTriggersProps): void {
  const { extractNew } = useMemoryExtraction();
  const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Startup: catch up on whatever the last session left (including a pending background trigger)
  useEffect(() => {
    if (!enabled) return;
    void extractNew();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // run once on mount

  // Before-expiry trigger: unanalyzed messages are about to leave the chat window
  useEffect(() => {
    if (!enabled) return;
    const unanalyzed = selectUnanalyzed(messages, useMemoryStore.getState().analyzedCursor);
    if (shouldExtractBeforeExpiry(unanalyzed, Date.now())) {
      debugLog('useMemoryTriggers', 'Before-expiry trigger fired', { count: unanalyzed.length });
      void extractNew();
    }
  }, [messages, enabled, extractNew]);

  // Silence trigger: restart the timer whenever messages change
  useEffect(() => {
    if (!enabled || messages.length === 0) return;
    if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
    silenceTimerRef.current = setTimeout(() => {
      debugLog('useMemoryTriggers', 'Silence trigger fired');
      void extractNew();
    }, SILENCE_THRESHOLD_MS);
  }, [messages, enabled, extractNew]);

  // Background trigger: only mark pending (no async work while backgrounding); startup handles it
  useEffect(() => {
    if (!enabled) return;
    const subscription = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (nextState === 'background' || nextState === 'inactive') {
        useMemoryStore.getState().setPendingExtraction(true);
      }
    });
    return () => {
      subscription.remove();
      if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
    };
  }, [enabled]);
}
