/**
 * AI Conversation Flow Hook
 *
 * Runs one conversation turn:
 * 1. Finds the photo that belongs to the utterance (a visual moment, or one taken now)
 * 2. Plays short filler speech while a turn with a photo waits for its first sentence
 * 3. Sends the message with the photo and the session's observations; on the front
 *    camera without a photo, lets the character call look_at_camera itself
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
  shouldOfferLookTool,
  type AttachedMoment,
  type CameraPosition,
} from '../capabilities/vision/moments';
import { useObservationStore } from '../store/observationStore';
import { attachMomentPhoto, maybeCaptureSelfAvatar } from '../capabilities/people/personPhotos';
import {
  buildProfileTagRules,
  profileEntriesToOps,
  buildFollowUpPrompt,
  canFollowUp,
  initialFollowUpState,
  listAskable,
  recordTurn,
  type FollowUpState,
} from '../capabilities/people';
import { loadKV, saveKV } from '../capabilities/people/peopleKV';
import { usePeopleStore } from '../store/peopleStore';
import { RECOGNIZE_WAIT_MS, type UseFaceRecognitionReturn } from '../capabilities/people/recognition';

const FOLLOW_UP_KEY = 'follow_up_state';

export interface AIConversationFlowConfig {
  sendMessage: (text: string, config?: ChatAIConfig) => Promise<SendMessageResult | undefined>;

  backgroundContext: BackgroundContext | null;

  visualMoments: {
    takeForUtterance: (args: {
      text: string;
      startedAt: number;
      endedAt: number;
    }) => Promise<AttachedMoment | null>;
    captureForLook: () => Promise<AttachedMoment | null>;
    captureSelfAvatar: () => Promise<boolean>;
    getCameraState: () => { position: CameraPosition; cameraReady: boolean };
  };

  setToast: (message: string, type: 'error' | 'success') => void;

  // Filler speech while the character looks at a photo
  smallTalkTTS?: {
    speak: (text: string, options?: any) => Promise<void>;
    stop: () => void;
  };

  setLooking?: (value: boolean) => void;

  /** Face recognition: who is in this turn's photo and in view */
  recognition?: Pick<UseFaceRecognitionReturn, 'recognizePhoto' | 'contextBlock' | 'afterReply'>;
}

export interface UseAIConversationFlowReturn {
  startConversation: (inputText: string, meta?: { startedAt?: number }) => Promise<void>;
}

export const useAIConversationFlow = (
  config: AIConversationFlowConfig
): UseAIConversationFlowReturn => {
  const { sendMessage, backgroundContext, visualMoments, setToast, smallTalkTTS, setLooking, recognition } =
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

        const startSmallTalk = () => {
          if (!smallTalkTTS) return;
          stopSmallTalk();
          const manager = createSmallTalkManager(
            (text) => smallTalkTTS.speak(text, { voiceId: FISH_AUDIO_CONFIG.voices.lanlan }),
            () => smallTalkTTS.stop()
          );
          smallTalkManagerRef.current = manager;
          manager.start();
        };

        const photoReadyAt = Date.now();
        if (moment) {
          setLooking?.(true);
          startSmallTalk();
        }

        const { position, cameraReady } = visualMoments.getCameraState();
        // Who is in the photo goes into this turn's prompt (short wait, never blocks the turn)
        const momentPhotoUri = moment
          ? useObservationStore.getState().entries.find((e) => e.id === moment.momentId)?.photoUri
          : undefined;
        if (recognition && momentPhotoUri) {
          await recognition.recognizePhoto(momentPhotoUri, position, RECOGNIZE_WAIT_MS);
        }
        const lookOffered = shouldOfferLookTool({ position, hasImage: !!moment, cameraReady });

        const { entries, session } = useObservationStore.getState();
        const visionContext = [
          buildVisionContext({
            hasImage: !!moment,
            observationsText: formatObservationsForPrompt(entries, session.sessionId),
            lookOffered,
          }),
          recognition?.contextBlock(),
        ]
          .filter(Boolean)
          .join('\n\n');

        // Follow-up questions: only every few turns, and only about fields still empty
        const followUpState = loadKV<FollowUpState>(FOLLOW_UP_KEY, initialFollowUpState);
        const followUpPrompt = canFollowUp(followUpState)
          ? buildFollowUpPrompt(listAskable(usePeopleStore.getState().people, followUpState, endedAt))
          : undefined;
        // Profile tag rules ride on every turn so fields update right after the user says them
        const followUpContext = [buildProfileTagRules(), followUpPrompt].filter(Boolean).join('\n\n');

        // Look tool timing, measured from the end of the utterance
        let lookStartedAt: number | null = null;
        let lookPhotoReadyAt: number | null = null;
        let lookTimingLogged = false;

        let result: SendMessageResult | undefined;
        try {
          result = await sendMessage(inputText, {
            enableTTS: true,
            isVoiceMessage: true,
            backgroundStory: backgroundContext ? formatStoryForAI(backgroundContext) : undefined,
            image: moment ? { base64: moment.base64 } : undefined,
            momentId: moment?.momentId,
            visionContext,
            followUpContext,
            // Always sent so the tool definition keeps the cache prefix stable
            look: {
              offer: lookOffered,
              capture: async () => {
                const looked = await visualMoments.captureForLook();
                lookPhotoReadyAt = Date.now();
                return looked;
              },
              onLookStart: (hadPreText) => {
                lookStartedAt = Date.now();
                setLooking?.(true);
                // Nothing was said before the tool call: fill the silence while she looks
                if (!hadPreText) startSmallTalk();
              },
            },
            // Called once per streaming request; a look turn has two
            onFirstSentence: () => {
              stopSmallTalk();
              const now = Date.now();
              if (moment) {
                // Latency of a turn with a photo, measured from the end of the utterance
                console.log(
                  `[VisionTiming] photo ready ${photoReadyAt - endedAt}ms, first sentence ${now - endedAt}ms (Claude ${now - photoReadyAt}ms)`
                );
              } else if (lookStartedAt !== null && !lookTimingLogged) {
                lookTimingLogged = true;
                const photo = lookPhotoReadyAt !== null ? `${lookPhotoReadyAt - endedAt}ms` : 'n/a';
                console.log(
                  `[VisionTiming] look ${lookStartedAt - endedAt}ms, photo ready ${photo}, first answer ${now - endedAt}ms`
                );
              }
            },
          });
        } finally {
          stopSmallTalk();
          if (moment || lookStartedAt !== null) setLooking?.(false);
        }

        // A turn without any photo may take an avatar of the main user (limited per day)
        if (!moment && lookStartedAt === null) {
          void maybeCaptureSelfAvatar(position, visualMoments.captureSelfAvatar);
        }

        if (!result) return;
        saveKV(FOLLOW_UP_KEY, recordTurn(followUpState, result.askedKeys, Date.now()));
        let applied: { photos: { personId: string; momentId: string }[]; createdIds: Record<string, string> } = {
          photos: [],
          createdIds: {},
        };
        if (result.profileEntries.length > 0) {
          const { people, applyAiOps } = usePeopleStore.getState();
          applied = applyAiOps(profileEntriesToOps(result.profileEntries, people, moment?.momentId));
        }
        // Face crops for people the user identified replace the whole turn photo
        const overridden = recognition
          ? (
              await recognition.afterReply({
                seenLabels: result.seenLabels,
                profileEntries: result.profileEntries,
                createdIds: applied.createdIds,
              })
            ).overriddenPersonIds
          : [];
        // The photo of an introduction goes to that person right away
        for (const { personId, momentId } of applied.photos) {
          if (!overridden.includes(personId)) void attachMomentPhoto(personId, momentId);
        }
        const store = useObservationStore.getState();
        const recordedId = moment?.momentId ?? result.lookedMomentId;
        if (recordedId) {
          store.recordReply(recordedId, {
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
    [sendMessage, backgroundContext, visualMoments, setToast, smallTalkTTS, setLooking, stopSmallTalk, recognition]
  );

  return { startConversation };
};
