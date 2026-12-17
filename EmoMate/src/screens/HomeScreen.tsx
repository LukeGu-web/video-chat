import React, { useEffect, useCallback, useRef, useState } from 'react';
import { View, Text, ImageBackground, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useIsFocused } from '@react-navigation/native';
import { useAIStatus, useEmotionStore } from '../store';
import {
  useChatAI,
  useToast,
  useBackgroundSceneManager,
} from '../hooks/';
import { useAIConversationFlow } from '../hooks/useAIConversationFlow'; // Step 2.3: AI conversation flow hook
import { useMemoryTriggers } from '../hooks/useMemoryTriggers';
import { usePeopleStore } from '../store/peopleStore';
import { namesNeedingPhoto } from '../capabilities/people';
import { useFaceRecognition } from '../capabilities/people/recognition';
import { useRecognizer, useContinuousListening } from '../capabilities/listen';
import { useTTS } from '../capabilities/speak';
import { subscribeKeyRejected } from '../capabilities/apiKeys';
import { useVisualMoments } from '../capabilities/vision/moments';
import { usePerception, type UsePerceptionReturn } from '../capabilities/perception';
import { PERSONALITY_PROMPTS } from '../constants';
import {
  Header,
  Toast,
  CurrentSpeechBubble,
  EmotionAwareCharacter,
  StopSpeakingOverlay,
  MicMutedIndicator,
  TestPanel,
} from '../components';
import { PerceptionCamera } from '../components/vision';
import { CalendarPickerCard, type PickerCalendar } from '../components/assistant/CalendarPickerCard';
import { useLivePrivacy } from '../hooks/useLivePrivacy';
import { canSharePrivate } from '../capabilities/assistant';
import { DraftCard } from '../components/assistant/DraftCard';
import type { DraftCardData } from '../capabilities/assistant/types';
import { UndoToast } from '../components/assistant/UndoToast';
import { calendarApi } from '../capabilities/assistant/calendar/calendarApi';
import { useActionLogStore } from '../capabilities/assistant/actionLogStore';
import { createPickerQueue, type PickerQueue } from '../capabilities/assistant/pickerQueue';
import { isDebugMode, debugLog } from '../utils/debug';
import { runAudioCycleCheck } from '../capabilities/listen/whisper/audioCycleCheck';
import { audioModeManager } from '../utils/audioModeManager';
import { useListeningStore } from '../store';

// HomeScreen内容组件
const HomeScreen: React.FC = () => {
  const isFocused = useIsFocused(); // Monitor screen focus state
  // Settings menu open (pages opened from it make the screen lose focus instead)
  const [menuOpen, setMenuOpen] = useState(false);
  // Back on the home screen after a page opened from the menu: the menu is closed
  useEffect(() => {
    if (isFocused) setMenuOpen(false);
  }, [isFocused]);
  // While the user is in settings everything pauses: listening, camera, proactive lines
  // (a reply already under way finishes)
  const isActive = isFocused && !menuOpen;
  const isMicMuted = useListeningStore((state) => state.isMicMuted);
  // Debug mode only adds observation tools (test panel, overlay, logs)
  const debug = isDebugMode();

  // Background scene management (consolidates 3 useEffects)
  const {
    backgroundContext,
    isBackgroundLoading,
    backgroundError,
    backgroundSource,
  } = useBackgroundSceneManager();

  // AI Status management (new multi-dimensional state)
  const { setLooking, setBatchStates } = useAIStatus();

  const {
    isListening,
    transcript,
    error,
    startListening,
    stopListening,
    clearTranscript,
    isSupported,
    lastSession,
    kind: recognizerKind,
  } = useRecognizer();

  const {
    messages,
    isLoading: isAILoading,
    isSpeaking,
    isGenerating,
    error: aiError,
    sendMessage,
    stopSpeaking,
    currentSegment,
    sayProactively,
  } = useChatAI({
    personality: PERSONALITY_PROMPTS.gentle,
    enableTTS: true,
    proactivePaused: !isActive,
  });

  // Memory trigger system: message count, silence, background, and startup checks
  useMemoryTriggers({
    messages,
    enabled: true,
  });

  // TTS for filler speech while the character looks at a photo
  const smallTalkTTS = useTTS({
    provider: 'fishaudio',
    mode: 'simple',
    fallbackToExpo: true,
  });

  // Debug: Whisper audio-session check. Continuous listening is muted while it runs (the iOS
  // recognizer would compete for the mic and hear the test speech) and restored afterwards.
  const audioCheckRunning = useRef(false);
  const handleAudioCycleCheck = useCallback(async () => {
    if (audioCheckRunning.current) return;
    audioCheckRunning.current = true;
    const listening = useListeningStore.getState();
    const wasMuted = listening.isMicMuted;
    listening.setMicMuted(true);
    try {
      await audioModeManager.whenNotRecording(3000);
      await runAudioCycleCheck(smallTalkTTS.speak, 10, (l) => debugLog('Whisper', l));
    } finally {
      useListeningStore.getState().setMicMuted(wasMuted);
      audioCheckRunning.current = false;
    }
  }, [smallTalkTTS.speak]);

  // Toast management
  const { toastState, showError, showSuccess, dismissToast } = useToast();

  // Tell the user when a provider rejects their API key (at most once per 10 seconds)
  const lastKeyToastAtRef = useRef(0);
  useEffect(() => {
    return subscribeKeyRejected(() => {
      const now = Date.now();
      if (now - lastKeyToastAtRef.current < 10000) return;
      lastKeyToastAtRef.current = now;
      showError('API Key 无效或已过期,请在设置中更新');
    });
  }, [showError]);

  // Visual moments: photos are taken only when the user asks her to look
  const captureNowRef = useRef<(() => Promise<string | null>) | null>(null);
  const visualMoments = useVisualMoments({
    captureNowRef,
    getNamesNeedingPhoto: () => {
      const { people, photos } = usePeopleStore.getState();
      return namesNeedingPhoto(people, photos);
    },
  });

  // Face recognition: who is on camera, fed into the next turn and a one-time greeting
  const busyRef = useRef(false);
  busyRef.current = isAILoading || isGenerating || isSpeaking;
  // Perception is created after recognition (it depends on it): the ref is filled below
  const presentLabelsRef = useRef<() => string[]>(() => []);
  const trackedFacesRef = useRef<UsePerceptionReturn['trackedFaces']>(() => null);
  const bindMeRef = useRef<UsePerceptionReturn['bindMe']>(() => false);
  const faceRecognition = useFaceRecognition({
    captureNowRef,
    isBusy: () => busyRef.current,
    sayProactively,
    getPresentLabels: () => presentLabelsRef.current(),
    getTrackedFaces: () => trackedFacesRef.current(),
    bindMe: (label) => bindMeRef.current(label),
  });
  // Perception: faces, objects and events from the live camera; the user's face drives the avatar
  const setFacialEmotion = useEmotionStore((state) => state.setFacialEmotion);
  const perception = usePerception({
    recognition: faceRecognition,
    onUserEmotion: setFacialEmotion,
    isActive,
  });
  presentLabelsRef.current = () => perception.presentFaces().map((f) => f.faceLabel);
  trackedFacesRef.current = perception.trackedFaces;
  bindMeRef.current = perception.bindMe;

  // Handle errors (including background errors)
  // In continuous mode sessions end with harmless errors (e.g. no-speech) all the time;
  // only surface speech errors that retrying cannot fix
  const speechError = lastSession?.fatalError || !isSupported ? error : null;
  useEffect(() => {
    if (speechError || aiError || backgroundError) {
      const message = speechError || aiError || backgroundError?.message || '';
      showError(message);
    }
  }, [speechError, aiError, backgroundError]);

  // Sync useChatAI states to useAIStatus (multi-dimensional state model)
  // Use batch update to prevent race conditions and unnecessary re-renders
  useEffect(() => {
    setBatchStates({
      isListening,
      isThinking: isGenerating,
      isSpeaking,
    });
  }, [isListening, isGenerating, isSpeaking, setBatchStates]);

  // Stable callback for toast notifications in AI conversation flow
  const setToast = useCallback((message: string, type: 'error' | 'success') => {
    if (type === 'error') {
      showError(message);
    } else {
      showSuccess(message);
    }
    // showError and showSuccess are stable (empty deps), no need to include in deps
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Default calendar picker: the tool loop waits on this promise. One card at a time:
  // a second request (event and reminder in one round) opens after the first closes
  const [picker, setPicker] = useState<{ entity: 'event' | 'reminder'; calendars: PickerCalendar[] } | null>(null);
  const pickerQueue = useRef<PickerQueue<{ entity: 'event' | 'reminder'; calendars: PickerCalendar[] }> | null>(null);
  if (!pickerQueue.current) pickerQueue.current = createPickerQueue(setPicker);
  // Bumped by cancelPicker: a request still loading its calendars then opens no card
  const pickerEpoch = useRef(0);

  const pickCalendar = useCallback(async (entity: 'event' | 'reminder'): Promise<string | null> => {
    const epoch = pickerEpoch.current;
    // Access was already checked by the tool before it resolves the calendar
    const calendars = await calendarApi.writableCalendars(entity);
    if (calendars.length === 0 || epoch !== pickerEpoch.current) return null;
    return pickerQueue.current!.request({ entity, calendars });
  }, []);

  const finishPick = useCallback((id: string | null) => pickerQueue.current!.finish(id), []);

  // Closes the open card and every queued one (stop button, screen going away)
  const cancelPicker = useCallback(() => {
    pickerEpoch.current++;
    pickerQueue.current!.cancelAll();
  }, []);

  // Never leave the tool loop hanging when the screen goes away
  useEffect(() => cancelPicker, [cancelPicker]);

  // Draft card: one at a time, a new draft replaces it
  const [draft, setDraft] = useState<DraftCardData | null>(null);
  const closeDraft = useCallback(() => setDraft(null), []);
  // The card's privacy follows who is in view right now, not only the moment it was saved
  const canShareNow = useLivePrivacy(
    draft !== null,
    () => canSharePrivate(perception.trackedFaces()?.faces ?? null)
  );
  // Closes on navigation blur only; opening Gmail backgrounds the app and keeps the card
  useEffect(() => {
    if (!isFocused) setDraft(null);
  }, [isFocused]);

  // Stop: aborts the reply's tool loop, and the picker it may be waiting on answers null
  const handleStop = useCallback(() => {
    stopSpeaking();
    cancelPicker();
    setDraft(null);
  }, [stopSpeaking, cancelPicker]);

  const lastAction = useActionLogStore((s) => s.lastAction);
  const undoAction = useActionLogStore((s) => s.undo);
  const clearLastAction = useActionLogStore((s) => s.clearLast);

  // One conversation turn, with the photo that belongs to it
  const { startConversation } = useAIConversationFlow({
    sendMessage,
    backgroundContext,
    visualMoments,
    setToast,
    smallTalkTTS,
    setLooking,
    pickCalendar,
    showDraft: setDraft,
    recognition: faceRecognition,
    perception,
  });

  // Continuous half-duplex listening
  const { phase: listeningPhase } = useContinuousListening({
    // Wait for the async support check; starting earlier fails with "not supported"
    enabled: isSupported,
    isMuted: isMicMuted,
    isFocused: isActive,
    busy: isAILoading || isGenerating || isSpeaking,
    transcript,
    lastSession,
    startListening,
    stopListening,
    clearTranscript,
    startConversation,
  });

  // Show loading indicator while background is loading
  if (isBackgroundLoading) {
    return (
      <View className='items-center justify-center flex-1 bg-background'>
        <ActivityIndicator size='large' color='#3B82F6' />
        <Text className='mt-4 text-gray-600'>加载背景场景...</Text>
      </View>
    );
  }

  return (
    <ImageBackground
      source={backgroundSource}
      className='flex-1'
      resizeMode='cover'
    >
      <SafeAreaView className='flex-1'>
        {/* Toast (Error/Success) */}
        <Toast
          message={toastState.message}
          isVisible={toastState.isVisible}
          onDismiss={dismissToast}
          duration={4000}
          type={toastState.type}
        />

        <Header onMenuOpenChange={setMenuOpen} />

        {/* Main Content Area - Full screen with character at bottom */}
        <View className='justify-end flex-1'>
          {/* Current Speech Bubble - Above character's head */}
          <View className='min-h-[120px] justify-end px-4'>
            {isSpeaking && currentSegment && (
              <CurrentSpeechBubble currentMessage={currentSegment} />
            )}
          </View>

          {/* Avatar Character - Standing at the bottom, extends beyond bottom edge */}
          <View className='items-center -mb-24'>
            <EmotionAwareCharacter
              size={450}
              className='shadow-lg'
              enableEmotionMapping={true}
            />
          </View>
        </View>

        {picker && (
          <CalendarPickerCard
            entity={picker.entity}
            calendars={picker.calendars}
            onPick={finishPick}
            onCancel={() => finishPick(null)}
          />
        )}
        <DraftCard
          draft={draft ? { ...draft, private: draft.private || !canShareNow } : null}
          onOpen={() => {}} onDelete={undoAction} onClose={closeDraft} />
        <UndoToast action={lastAction} onUndo={undoAction} onDismiss={clearLastAction} />

        {/* Stop chip only while the character speaks */}
        <StopSpeakingOverlay visible={isSpeaking} onStop={handleStop} />
        <MicMutedIndicator visible={isMicMuted} />

        {/* Camera perception - only active when screen is focused */}
        <PerceptionCamera
          onSnapshot={perception.onSnapshot}
          captureNowRef={captureNowRef}
          onCameraPositionChange={perception.onCameraPositionChange}
          isActive={isActive} // Paused while the user is in settings
        />

        {/* Debug mode: test panel for on-device testing */}
        {debug && <TestPanel listeningPhase={listeningPhase} recognizerKind={recognizerKind} onAudioCycleCheck={handleAudioCycleCheck} />}
      </SafeAreaView>
    </ImageBackground>
  );
};

export default HomeScreen;
