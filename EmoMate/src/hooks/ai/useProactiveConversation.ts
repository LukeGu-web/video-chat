/**
 * Proactive Conversation Hook
 *
 * This module manages the proactive conversation system, which automatically
 * initiates conversation when the user is silent for a certain period.
 *
 * Features:
 * - Graduated silence detection (short, medium, long pauses)
 * - Context-aware topic selection based on conversation history
 * - Automatic TTS playback for proactive messages
 * - Enable/disable control with proper cleanup
 *
 * @module useProactiveConversation
 */

import { useRef, useCallback, useEffect } from 'react';
import {
  PROACTIVE_CONVERSATION_CONFIG,
  selectProactiveTopic,
  FISH_AUDIO_CONFIG,
} from '../../constants/ai';
import { TTSQueue } from '../../capabilities/speak';
import { motionCoordinator } from '../../capabilities/motion';
import { textToViseme } from '../../capabilities/speak/textToViseme';
import { ChatMessage } from '../useChatAI';
import { useTopicSeeds } from './useTopicSeeds';
import { speakProactiveLine } from './proactiveSpeech';
import { audioModeManager } from '../../utils/audioModeManager';

// Longest wait for continuous listening to release the mic before a proactive line plays
const MIC_OFF_WAIT_MS = 2000;

/**
 * Proactive conversation hook configuration
 */
export interface ProactiveConversationConfig {
  enabled: boolean;
  /** The user is away from the home screen (settings menu or a page opened from it):
   *  no timer and no new lines; a line already playing finishes. Back: silence counts from then */
  paused?: boolean;
  messages: ChatMessage[];
  isLoading: boolean;
  isSpeaking: boolean;
  onProactiveMessage: (content: string) => Promise<void>;
  onSpeakingStateChange?: (isSpeaking: boolean, segment: string) => void;
}

/**
 * Proactive conversation hook return value
 */
export interface UseProactiveConversationReturn {
  startTimer: () => void;
  stopTimer: () => void;
  /** Clears the silence timer only; a proactive line that is playing keeps playing */
  pauseTimer: () => void;
  resetTimer: () => void;
  isActive: boolean;
  /** Says a line on her own (added to the chat history and spoken), e.g. a greeting */
  speak: (content: string) => Promise<void>;
}

/**
 * Custom hook for managing proactive conversation
 *
 * Automatically triggers conversation starters after periods of silence:
 * - Short pause: Gentle check-in
 * - Medium pause: Topic-specific follow-up
 * - Long pause: Deeper engagement attempt
 *
 * @param config - Proactive conversation configuration
 * @returns Control interface for proactive conversation
 */
export const useProactiveConversation = (
  config: ProactiveConversationConfig
): UseProactiveConversationReturn => {
  const {
    enabled,
    paused = false,
    messages,
    isLoading,
    isSpeaking,
    onProactiveMessage,
    onSpeakingStateChange,
  } = config;

  const topicSeeds = useTopicSeeds();

  // State refs
  const lastUserMessageTime = useRef<number>(Date.now());
  const proactiveTimer = useRef<NodeJS.Timeout | null>(null);
  const hasShownProactiveMessage = useRef<boolean>(false);
  const proactiveTTSQueue = useRef<TTSQueue | null>(null);
  // Bumped by stopTimer: a line still waiting for the mic must not play afterwards
  const proactiveSpeechGen = useRef(0);
  // Read inside timer callbacks, which keep the values of the render that started them
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  /**
   * Clear the proactive conversation timer
   */
  const clearTimer = useCallback(() => {
    if (proactiveTimer.current) {
      clearTimeout(proactiveTimer.current);
      proactiveTimer.current = null;
    }
  }, []);

  /**
   * Send a proactive message with TTS
   */
  const sendProactiveMessageInternal = useCallback(
    async (content: string) => {
      if (!content.trim() || !enabled || pausedRef.current) return;

      // Call the parent's message handler
      await onProactiveMessage(content);

      // Play TTS for proactive message
      const gen = proactiveSpeechGen.current;
      setTimeout(async () => {
        try {
          await speakProactiveLine(content, {
            onSpeaking: (speaking, segment) => {
              onSpeakingStateChange?.(speaking, segment);
              // A failed playback never reaches onItemEnd: close the mouth here too
              if (!speaking) motionCoordinator.onStopVisemes();
            },
            waitMicOff: () => audioModeManager.whenNotRecording(MIC_OFF_WAIT_MS),
            speak: async () => {
              if (gen !== proactiveSpeechGen.current) return; // stopped while waiting
              const voiceId = FISH_AUDIO_CONFIG.voices.lanlan;
              const ttsQueue = new TTSQueue({
                onItemStart: (item) => {
                  onSpeakingStateChange?.(true, item.text);
                  const { visemes, totalDuration } = textToViseme(item.text);
                  motionCoordinator.onVisemes({ visemes, totalDuration });
                },
                onItemEnd: () => {
                  const status = ttsQueue.getStatus();
                  const isLastItem =
                    status.pending === 0 &&
                    status.ready === 0 &&
                    status.synthesizing === 0;
                  if (isLastItem) {
                    onSpeakingStateChange?.(false, '');
                    motionCoordinator.onStopVisemes();
                  }
                },
              });
              proactiveTTSQueue.current = ttsQueue;

              await ttsQueue.enqueue(content, { voiceId, emotion: 'caring' });
              await ttsQueue.waitForCompletion();
            },
          });
        } catch (error) {
          // TTS error handled silently
          console.warn('[ProactiveConversation] TTS error:', error);
        } finally {
          proactiveTTSQueue.current = null;
        }
      }, 300);
    },
    [enabled, onProactiveMessage, onSpeakingStateChange]
  );

  /**
   * Start the proactive conversation timer
   * Implements graduated silence detection
   */
  const startTimer = useCallback(() => {
    if (!enabled || pausedRef.current || isLoading || isSpeaking) {
      console.log('[ProactiveConversation] Timer not started:', {
        enabled,
        paused: pausedRef.current,
        isLoading,
        isSpeaking,
      });
      return;
    }

    clearTimer();
    hasShownProactiveMessage.current = false;

    console.log('[ProactiveConversation] Starting timer...');

    // Short pause detection
    proactiveTimer.current = setTimeout(() => {
      if (!hasShownProactiveMessage.current && enabled) {
        console.log('[ProactiveConversation] Short pause detected');
        hasShownProactiveMessage.current = true;
        const memoryHook = messages.length === 0 ? topicSeeds[0]?.hook : undefined;
        const topic = memoryHook ?? selectProactiveTopic('short', messages);
        sendProactiveMessageInternal(topic);

        // Medium pause detection
        proactiveTimer.current = setTimeout(() => {
          if (enabled) {
            console.log('[ProactiveConversation] Medium pause detected');
            const mediumTopic = selectProactiveTopic('medium', messages);
            sendProactiveMessageInternal(mediumTopic);

            // Long pause detection
            proactiveTimer.current = setTimeout(() => {
              if (enabled) {
                console.log('[ProactiveConversation] Long pause detected');
                const longTopic = selectProactiveTopic('long', messages);
                sendProactiveMessageInternal(longTopic);
              }
            }, PROACTIVE_CONVERSATION_CONFIG.silenceDetection.longPause - PROACTIVE_CONVERSATION_CONFIG.silenceDetection.mediumPause);
          }
        }, PROACTIVE_CONVERSATION_CONFIG.silenceDetection.mediumPause - PROACTIVE_CONVERSATION_CONFIG.silenceDetection.shortPause);
      }
    }, PROACTIVE_CONVERSATION_CONFIG.silenceDetection.shortPause);
  }, [
    enabled,
    isLoading,
    isSpeaking,
    messages,
    topicSeeds,
    clearTimer,
    sendProactiveMessageInternal,
  ]);

  /**
   * Stop the proactive conversation timer
   */
  const stopTimer = useCallback(() => {
    console.log('[ProactiveConversation] Stopping timer');
    clearTimer();
    proactiveSpeechGen.current++;

    // Also stop any ongoing proactive TTS
    if (proactiveTTSQueue.current) {
      proactiveTTSQueue.current.cancel();
      // Close VRM mouth immediately since onItemEnd is not called on cancel
      motionCoordinator.onStopVisemes();
      proactiveTTSQueue.current = null;
    }
  }, [clearTimer]);

  /**
   * Reset the timer (restart from beginning)
   */
  const resetTimer = useCallback(() => {
    console.log('[ProactiveConversation] Resetting timer');
    lastUserMessageTime.current = Date.now();
    stopTimer();
    if (enabled && !isLoading && !isSpeaking) {
      setTimeout(() => {
        startTimer();
      }, 1000);
    }
  }, [enabled, isLoading, isSpeaking, startTimer, stopTimer]);

  // Away from the home screen: drop the silence timer (a playing line finishes).
  // Back: count the silence from now
  const startTimerRef = useRef(startTimer);
  startTimerRef.current = startTimer;
  const wasPaused = useRef(paused);
  useEffect(() => {
    if (paused === wasPaused.current) return;
    wasPaused.current = paused;
    if (paused) {
      clearTimer();
    } else {
      lastUserMessageTime.current = Date.now();
      startTimerRef.current();
    }
  }, [paused, clearTimer]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopTimer();
    };
  }, [stopTimer]);

  return {
    startTimer,
    stopTimer,
    pauseTimer: clearTimer,
    resetTimer,
    isActive: proactiveTimer.current !== null,
    speak: sendProactiveMessageInternal,
  };
};
