/**
 * AI Conversation Flow Hook
 *
 * Runs one conversation turn:
 * 1. Takes a photo when the utterance asks for one (a "look at this" phrase or an introduction)
 * 2. Plays short filler speech while a turn with a photo sent to Claude waits for its first sentence
 * 3. Recognizes people in the photo on the phone; a photo of people is told as text,
 *    only photos of things go to Claude
 * 4. Sends the message with this turn's current frame and short-term memory; on either camera,
 *    without a photo and with nobody but the user in view, lets the character call look_at_camera itself
 * 5. Records what the character saw and which observations it brought up
 *
 * @module useAIConversationFlow
 */

import { useUserStore } from '../store/userStore';
import { useCallback, useEffect, useRef } from 'react';
import { formatStoryForAI, type BackgroundContext } from '../utils/backgroundStory';
import { createSmallTalkManager, type SmallTalkManager } from '../utils/smallTalk';
import { FISH_AUDIO_CONFIG } from '../constants/ai';
import type { ChatAIConfig, SendMessageResult } from './useChatAI';
import {
  formatObservationsForPrompt,
  LOOK_TOOL_NAME,
  lookPeopleNote,
  shouldOfferLookTool,
  type AttachedMoment,
} from '../capabilities/vision/moments';
import { useObservationStore } from '../store/observationStore';
import { attachMomentPhoto, maybeCaptureSelfAvatar } from '../capabilities/people/personPhotos';
import {
  profileEntriesToOps,
  withoutMainUserEntries,
  buildFollowUpPrompt,
  canFollowUp,
  initialFollowUpState,
  listAskable,
  mainUserName,
  recordTurn,
  shouldAskName,
  type FollowUpState,
} from '../capabilities/people';
import { formatNowLine } from '../capabilities/assistant';
import type { DraftCardData } from '../capabilities/assistant/types';
import { loadKV, saveKV } from '../capabilities/people/peopleKV';
import { usePeopleStore } from '../store/peopleStore';
import { debugLog, isDebugMode } from '../utils/debug';
import { useDebugPanelStore } from '../store/debugPanelStore';
import {
  photoNeedsVision,
  RECOGNIZE_WAIT_MS,
  type UseFaceRecognitionReturn,
} from '../capabilities/people/recognition';
import { mergePresentFaces, type UsePerceptionReturn } from '../capabilities/perception';
import { canSharePrivate, formatWorkSection, selectWorkEntries, toolFillerLine, useWorkStore } from '../capabilities/assistant';
import { buildShortTermBlock, buildTurnFrame, nameSectionIncluded } from '../capabilities/prompt';
import { askedNameSession, markNameAsked } from '../capabilities/people/askNameState';

const FOLLOW_UP_KEY = 'follow_up_state';

export interface AIConversationFlowConfig {
  sendMessage: (text: string, config?: ChatAIConfig) => Promise<SendMessageResult | undefined>;

  backgroundContext: BackgroundContext | null;

  visualMoments: {
    takeForUtterance: (args: { text: string }) => Promise<AttachedMoment | null>;
    captureForLook: () => Promise<AttachedMoment | null>;
    getCameraReady: () => boolean;
  };

  setToast: (message: string, type: 'error' | 'success') => void;

  // Filler speech while the character looks at a photo
  smallTalkTTS?: {
    speak: (text: string, options?: any) => Promise<void>;
    stop: () => void;
  };

  setLooking?: (value: boolean) => void;

  /** Asks the user for a default calendar / reminder list; null = dismissed */
  pickCalendar: (entity: 'event' | 'reminder') => Promise<string | null>;

  /** Shows the card for a draft that was just saved */
  showDraft: (card: DraftCardData) => void;

  /** Face recognition: who is in this turn's photo and in view */
  recognition?: Pick<
    UseFaceRecognitionReturn,
    | 'recognizePhoto'
    | 'peopleLines'
    | 'recognizedInView'
    | 'recognizedPeopleInView'
    | 'afterReply'
    | 'captureSelfAvatar'
  >;

  /** Live camera perception: the scene right now and who is in view */
  perception: Pick<
    UsePerceptionReturn,
    'getPosition' | 'isFresh' | 'lookBlockedByPeople' | 'presentFaces' | 'sceneFacts' | 'meAlone' | 'meEmbedding' | 'meInView' | 'trackedFaces'
  >;
}

export interface UseAIConversationFlowReturn {
  startConversation: (inputText: string) => Promise<void>;
}

export const useAIConversationFlow = (
  config: AIConversationFlowConfig
): UseAIConversationFlowReturn => {
  const { sendMessage, backgroundContext, visualMoments, setToast, smallTalkTTS, setLooking, recognition, perception, pickCalendar, showDraft } =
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
    async (inputText: string) => {
      if (!inputText.trim()) return;

      const endedAt = Date.now();
      useObservationStore.getState().touch(endedAt);

      try {
        const moment = await visualMoments.takeForUtterance({ text: inputText });

        // oneLine: say only that line once (non-look tools); without it the visual small talk loops
        const startSmallTalk = (oneLine?: string) => {
          if (!smallTalkTTS) return;
          stopSmallTalk();
          const manager = createSmallTalkManager(
            (text) => smallTalkTTS.speak(text, { voiceId: FISH_AUDIO_CONFIG.voices.lanlan }),
            () => smallTalkTTS.stop(),
            'zh',
            oneLine ? { oneLine } : undefined
          );
          smallTalkManagerRef.current = manager;
          manager.start();
        };

        const position = perception.getPosition();
        const cameraReady = visualMoments.getCameraReady();
        // Who is in the photo goes into this turn's prompt (short wait, never blocks the turn)
        const momentEntry = moment
          ? useObservationStore.getState().entries.find((e) => e.id === moment.momentId)
          : undefined;
        const photoLabels =
          recognition && momentEntry
            ? await recognition.recognizePhoto(momentEntry.photoUri, position, RECOGNIZE_WAIT_MS)
            : null;
        // A photo of people is told by the recognition text; only things need Claude to see it.
        // A photo without a known trigger stays on the phone (fail closed)
        const sendImage =
          !!moment &&
          !!momentEntry?.trigger &&
          photoNeedsVision({ trigger: momentEntry.trigger, text: inputText, otherFaces: photoLabels?.length ?? null });
        if (isDebugMode()) useDebugPanelStore.getState().beginTurn(sendImage);
        if (moment) debugLog('FaceDiag',`photo route: ${sendImage ? 'sent to Claude' : 'kept on the phone'}`);

        const photoReadyAt = Date.now();
        if (sendImage) {
          setLooking?.(true);
          startSmallTalk();
        }

        // Who is here right now: tracked faces plus the faces in this turn's photo
        const presentFaces = mergePresentFaces(perception.presentFaces(), photoLabels);
        // People in view go to the current frame, people seen earlier to short-term memory
        const peopleParts = recognition?.peopleLines(presentFaces);
        const peopleBlockLook = perception.lookBlockedByPeople();
        const sceneFresh = perception.isFresh();
        const lookOffered = shouldOfferLookTool({ hasImage: !!moment, cameraReady, peopleBlockLook, sceneFresh });
        const recognizedInView = recognition?.recognizedInView(presentFaces) ?? false;
        // Recognized people go next to the look photo so she names them instead of describing strangers
        const lookPeople = recognition?.recognizedPeopleInView(presentFaces) ?? [];
        debugLog(
          'FaceDiag',
          `look ${lookOffered ? 'offered' : 'not offered'} (photo ${!!moment}, camera ${cameraReady}, fresh ${sceneFresh}, people block ${peopleBlockLook}); recognized in view ${recognizedInView}; photo names [${lookPeople.map((p) => p.name).join(', ')}]`
        );

        // Follow-up questions: only every few turns, and only about fields still empty
        const followUpState = loadKV<FollowUpState>(FOLLOW_UP_KEY, initialFollowUpState);
        const followUp = canFollowUp(followUpState)
          ? buildFollowUpPrompt(listAskable(usePeopleStore.getState().people, followUpState, endedAt))
          : undefined;

        // The main user is in view without a name: she asks it in this reply, once per chat session
        const sessionId = useObservationStore.getState().session.sessionId;
        const meInView = perception.meInView();
        const meName = mainUserName(usePeopleStore.getState().people);
        const askName = shouldAskName({
          meInView,
          meName,
          sessionId,
          askedSessionId: askedNameSession(),
        });

        // Current frame: facts from the phone right now; no fresh scene and no photo = no picture
        const frame = buildTurnFrame({
          scene: perception.sceneFacts(),
          position,
          presentLines: peopleParts?.presentLines,
          photo: sendImage ? 'sent' : moment ? 'kept-on-phone' : null,
          lookOffered,
          askName,
          nowLine: formatNowLine(new Date(), Intl.DateTimeFormat().resolvedOptions().timeZone),
          // Main user presence and the likely speaker (identity claims follow recognition)
          people: {
            meInView,
            meName,
            presentCount: presentFaces.length,
            recognizedNames: lookPeople.map((p) => p.name),
          },
        });
        debugLog(
          'FaceDiag',
          `frame people: meInView ${meInView}, present ${presentFaces.length}, recognized [${lookPeople.map((p) => p.name).join(', ')}], speaker ${frame.likelySpeaker ?? '-'}`
        );
        // Asked for this session only when the section really went into the frame block
        if (nameSectionIncluded(frame)) markNameAsked(sessionId);
        // Short-term memory: people seen earlier, recent changes, follow-up questions
        const { entries, session } = useObservationStore.getState();
        const shortTerm = buildShortTermBlock({
          recentLines: peopleParts?.recentLines,
          observations: formatObservationsForPrompt(entries, session.sessionId, Date.now()),
          followUp,
          assistantWork: formatWorkSection(
            selectWorkEntries(useWorkStore.getState().entries, Date.now()),
            canSharePrivate(perception.trackedFaces()?.faces ?? null)
          ),
        });

        // Look tool timing, measured from the end of the utterance
        let lookStartedAt: number | null = null;
        let lookPhotoReadyAt: number | null = null;
        let lookTimingLogged = false;
        // The non-look filler line is said once per reply, not once per tool round
        let toolFillerSaid = false;

        let result: SendMessageResult | undefined;
        try {
          result = await sendMessage(inputText, {
            enableTTS: true,
            isVoiceMessage: true,
            backgroundStory: backgroundContext ? formatStoryForAI(backgroundContext) : undefined,
            image: sendImage && moment ? { base64: moment.base64 } : undefined,
            momentId: moment?.momentId,
            turn: { frame, shortTerm },
            // Tool definitions are always sent (stable cache prefix); the frame block says
            // whether look is allowed this turn, and the look tool refuses when it is not
            tools: {
              ctx: {
                now: () => new Date(),
                // Re-checked whenever a tool runs: someone may walk in mid-reply
                canSharePrivate: () => canSharePrivate(perception.trackedFaces()?.faces ?? null),
                userText: inputText,
                look: {
                  offered: lookOffered,
                  peopleNote: lookPeopleNote(lookPeople),
                  capture: async () => {
                    const looked = await visualMoments.captureForLook();
                    lookPhotoReadyAt = Date.now();
                    return looked;
                  },
                },
                // useChatAI returns the looked moment as lookedMomentId
                onLookedMoment: () => {},
                showDraft,
                // The picker card waits for the user: she stops talking before it opens
                pickCalendar: (entity) => {
                  stopSmallTalk();
                  return pickCalendar(entity);
                },
              },
              onToolsStart: (names, hadSpoken) => {
                // A refused look (not offered this turn) takes no photo: no looking state
                if (names.includes(LOOK_TOOL_NAME) && lookOffered) {
                  lookStartedAt = Date.now();
                  if (isDebugMode()) useDebugPanelStore.getState().markLook();
                  setLooking?.(true);
                }
                // Nothing was said in this reply yet: fill the silence while the tools run.
                // (Once she spoke, a filler would cut into her speech: one shared audio player.)
                // Look keeps its visual small talk; other tools get one neutral line per reply
                if (!hadSpoken) {
                  const line = toolFillerLine(names, useUserStore.getState().currentLanguage);
                  if (line === null) startSmallTalk();
                  else if (!toolFillerSaid) {
                    toolFillerSaid = true;
                    startSmallTalk(line);
                  }
                }
              },
            },
            // Called once per streaming request; a tool turn has several
            onFirstSentence: () => {
              stopSmallTalk();
              const now = Date.now();
              if (sendImage) {
                // Latency of a turn with a photo, measured from the end of the utterance
                const timing = `photo ready ${photoReadyAt - endedAt}ms, first sentence ${now - endedAt}ms (Claude ${now - photoReadyAt}ms)`;
                debugLog('VisionTiming', timing);
                if (isDebugMode()) useDebugPanelStore.getState().setTiming(timing);
              } else if (lookStartedAt !== null && !lookTimingLogged) {
                lookTimingLogged = true;
                const photo = lookPhotoReadyAt !== null ? `${lookPhotoReadyAt - endedAt}ms` : 'n/a';
                const timing = `look ${lookStartedAt - endedAt}ms, photo ready ${photo}, first answer ${now - endedAt}ms`;
                debugLog('VisionTiming', timing);
                if (isDebugMode()) useDebugPanelStore.getState().setTiming(timing);
              }
            },
          });
        } finally {
          stopSmallTalk();
          if (sendImage || lookStartedAt !== null) setLooking?.(false);
        }

        // A turn without any photo may take an avatar of the main user when alone in view (limited per day);
        // the crop is the face in the photo most like the user's frame embedding, and it must be surely the user
        if (!moment && lookStartedAt === null && recognition) {
          void maybeCaptureSelfAvatar(perception.meAlone(), async () => {
            const target = perception.meEmbedding();
            return target ? recognition.captureSelfAvatar(target, perception.meAlone) : 'no-photo';
          });
        }

        if (!result) return;
        debugLog('FaceDiag',
          `reply: ${result.replyText.slice(0, 120)} | seen=${JSON.stringify(result.seenLabels)} profile=${JSON.stringify(result.profileEntries)}`
        );
        saveKV(FOLLOW_UP_KEY, recordTurn(followUpState, result.askedKeys, Date.now()));
        let applied: { photos: { personId: string; momentId: string }[]; createdIds: Record<string, string> } = {
          photos: [],
          createdIds: {},
        };
        // Someone else in view is the speaker: their sentence never changes the main user
        const profileEntries = withoutMainUserEntries(result.profileEntries, !!frame.likelySpeaker);
        if (profileEntries.length < result.profileEntries.length) {
          debugLog('FaceDiag', `dropped main user entries (speaker ${frame.likelySpeaker})`);
        }
        if (profileEntries.length > 0) {
          const { people, applyAiOps } = usePeopleStore.getState();
          applied = applyAiOps(profileEntriesToOps(profileEntries, people, moment?.momentId));
        }
        // Face crops for people the user identified replace the whole turn photo
        const overridden = recognition
          ? (
              await recognition.afterReply({
                seenLabels: result.seenLabels,
                profileEntries,
                createdIds: applied.createdIds,
                texts: [inputText, result.replyText],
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
    [sendMessage, backgroundContext, visualMoments, setToast, smallTalkTTS, setLooking, stopSmallTalk, recognition, perception, pickCalendar, showDraft]
  );

  return { startConversation };
};
