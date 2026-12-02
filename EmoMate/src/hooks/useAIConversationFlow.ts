/**
 * AI Conversation Flow Hook
 *
 * Runs one conversation turn:
 * 1. Finds the photo that belongs to the utterance (a visual moment, or one taken now)
 * 2. Plays short filler speech while a turn with a photo waits for its first sentence
 * 3. Sends the message with the photo and the session's observations
 * 4. Records what the character saw and which observations it brought up
 *
 * @module useAIConversationFlow
 */

import { useCallback, useEffect, useRef } from 'react';
import { formatStoryForAI, type BackgroundContext } from '../utils/backgroundStory';
import { createSmallTalkManager, type SmallTalkManager } from '../utils/smallTalk';
import { FISH_AUDIO_CONFIG } from '../constants/ai';
import type { ChatAIConfig, SendMessageResult } from './useChatAI';
import {
  buildVisionContext,
  DEFAULT_UTTERANCE_MS,
  formatObservationsForPrompt,
  type AttachedMoment,
} from '../capabilities/vision/moments';
import { useObservationStore } from '../store/observationStore';

export interface AIConversationFlowConfig {
  sendMessage: (text: string, config?: ChatAIConfig) => Promise<SendMessageResult | undefined>;

  backgroundContext: BackgroundContext | null;

  visualMoments: {
    takeForUtterance: (args: {
      text: string;
      startedAt: number;
      endedAt: number;
    }) => Promise<AttachedMoment | null>;
  };

  setToast: (message: string, type: 'error' | 'success') => void;

  // Filler speech while the character looks at a photo
  smallTalkTTS?: {
    speak: (text: string, options?: any) => Promise<void>;
    stop: () => void;
  };

  setLooking?: (value: boolean) => void;
}

export interface UseAIConversationFlowReturn {
  startConversation: (inputText: string, meta?: { startedAt?: number }) => Promise<void>;
}

export const useAIConversationFlow = (
  config: AIConversationFlowConfig
): UseAIConversationFlowReturn => {
  const { sendMessage, backgroundContext, visualMoments, setToast, smallTalkTTS, setLooking } =
    config;

  const smallTalkManagerRef = useRef<SmallTalkManager | null>(null);

  const stopSmallTalk = useCallback(() => {
    if (smallTalkManagerRef.current) {
      smallTalkManagerRef.current.stop();
      smallTalkManagerRef.current = null;
    }
  }, []);

  // Stop filler speech on unmount
  useEffect(() => stopSmallTalk, [stopSmallTalk]);

  const startConversation = useCallback(
    async (inputText: string, meta?: { startedAt?: number }) => {
      if (!inputText.trim()) return;

      const endedAt = Date.now();
      const startedAt = meta?.startedAt ?? endedAt - DEFAULT_UTTERANCE_MS;
      useObservationStore.getState().touch(endedAt);

      try {
        const moment = await visualMoments.takeForUtterance({
          text: inputText,
          startedAt,
          endedAt,
        });

        const photoReadyAt = Date.now();
        if (moment) {
          setLooking?.(true);
          if (smallTalkTTS) {
            const manager = createSmallTalkManager(
              (text) => smallTalkTTS.speak(text, { voiceId: FISH_AUDIO_CONFIG.voices.lanlan }),
              () => smallTalkTTS.stop()
            );
            smallTalkManagerRef.current = manager;
            manager.start();
          }
        }

        const { entries, session } = useObservationStore.getState();
        const visionContext = buildVisionContext({
          hasImage: !!moment,
          observationsText: formatObservationsForPrompt(entries, session.sessionId),
        });

        let result: SendMessageResult | undefined;
        try {
          result = await sendMessage(inputText, {
            enableTTS: true,
            isVoiceMessage: true,
            backgroundStory: backgroundContext ? formatStoryForAI(backgroundContext) : undefined,
            image: moment ? { base64: moment.base64 } : undefined,
            visionContext,
            onFirstSentence: () => {
              stopSmallTalk();
              if (moment) {
                const now = Date.now();
                // Latency of a turn with a photo, measured from the end of the utterance
                console.log(
                  `[VisionTiming] photo ready ${photoReadyAt - endedAt}ms, first sentence ${now - endedAt}ms (Claude ${now - photoReadyAt}ms)`
                );
              }
            },
          });
        } finally {
          stopSmallTalk();
          if (moment) setLooking?.(false);
        }

        if (!result) return;
        const store = useObservationStore.getState();
        if (moment) {
          store.recordReply(moment.momentId, {
            userText: inputText,
            replyText: result.replyText,
            observation: result.observation,
          });
        }
        store.markMentioned(result.mentionedLabels);
      } catch (error) {
        console.error('[AIConversationFlow] Error:', error);
        setToast(error instanceof Error ? error.message : '对话处理失败', 'error');
      }
    },
    [sendMessage, backgroundContext, visualMoments, setToast, smallTalkTTS, setLooking, stopSmallTalk]
  );

  return { startConversation };
};
