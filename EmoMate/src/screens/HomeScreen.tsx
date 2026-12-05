import React, { useEffect, useCallback, useState, useRef } from 'react';
import { View, Text, ImageBackground, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useIsFocused } from '@react-navigation/native';
import { useAIStatus, useEmotionStore } from '../store';
import {
  useChatAI,
  useToast,
  useBackgroundSceneManager,
  useVoiceConversationManager,
} from '../hooks/';
import { useAIConversationFlow } from '../hooks/useAIConversationFlow'; // Step 2.3: AI conversation flow hook
import { useMemoryTriggers } from '../hooks/useMemoryTriggers';
import { usePeopleStore } from '../store/peopleStore';
import { namesNeedingPhoto } from '../capabilities/people';
import { saveSelfAvatar } from '../capabilities/people/personPhotos';
import {
  BACKGROUND_RECOGNIZE_WAIT_MS,
  photoNeedsVision,
  useFaceRecognition,
} from '../capabilities/people/recognition';
import { useSpeechToText, useContinuousListening } from '../capabilities/listen';
import { useTTS } from '../capabilities/speak';
import { subscribeKeyRejected } from '../capabilities/apiKeys';
import { useVisualMoments, type MomentTrigger } from '../capabilities/vision/moments';
import { usePerception, type CameraPosition } from '../capabilities/perception';
import { PERSONALITY_PROMPTS, getClaudeApiKey } from '../constants';
import {
  Header,
  VoiceControl,
  Toast,
  CurrentSpeechBubble,
  EmotionAwareCharacter,
  FunctionMonitor,
  ObjectRecognitionButton,
  StopSpeakingOverlay,
  MicMutedIndicator,
} from '../components';
import { PerceptionCamera } from '../components/vision';
import { isDebugMode } from '../utils/debug';
import { useListeningStore } from '../store';

// HomeScreen内容组件
const HomeScreen: React.FC = () => {
  const isFocused = useIsFocused(); // Monitor screen focus state
  const isMicMuted = useListeningStore((state) => state.isMicMuted);
  // Debug mode keeps the manual buttons; normal mode listens continuously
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
  } = useSpeechToText();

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
  } = useChatAI({ personality: PERSONALITY_PROMPTS.gentle, enableTTS: true });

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

  const apiKey = getClaudeApiKey();

  // Visual moments: photos are taken only when the user shows something
  const captureNowRef = useRef<(() => Promise<string | null>) | null>(null);
  // Set below once face recognition exists: a photo of people is not sent for an observation
  const shouldObserveRef = useRef<(photo: { photoUri: string; trigger: MomentTrigger }) => Promise<boolean>>(
    async () => true
  );
  const visualMoments = useVisualMoments({
    apiKey: apiKey ?? null,
    captureNowRef,
    getNamesNeedingPhoto: () => {
      const { people, photos } = usePeopleStore.getState();
      return namesNeedingPhoto(people, photos);
    },
    saveSelfAvatar,
    shouldObserve: (photo) => shouldObserveRef.current(photo),
  });

  // Face recognition: who is on camera, fed into the next turn and a one-time greeting
  const busyRef = useRef(false);
  busyRef.current = isAILoading || isGenerating || isSpeaking;
  const faceRecognition = useFaceRecognition({
    captureNowRef,
    isBusy: () => busyRef.current,
    sayProactively,
  });
  // Perception: faces, objects and events from the live camera; the user's face drives the avatar
  const setFacialEmotion = useEmotionStore((state) => state.setFacialEmotion);
  const perception = usePerception({
    recognition: faceRecognition,
    onUserEmotion: setFacialEmotion,
    isActive: isFocused,
  });
  const onCameraPositionChange = useCallback(
    (position: CameraPosition) => {
      perception.onCameraPositionChange(position);
      visualMoments.onCameraPositionChange(position);
    },
    [perception, visualMoments.onCameraPositionChange]
  );
  shouldObserveRef.current = async ({ photoUri, trigger }) => {
    const position = perception.getPosition();
    const labels = await faceRecognition.recognizePhoto(photoUri, position, BACKGROUND_RECOGNIZE_WAIT_MS);
    return photoNeedsVision({ trigger, text: '', otherFaces: labels?.length ?? null });
  };

  // Debug button state
  const [isRecognizing, setIsRecognizing] = useState(false);

  // Handle errors (including background errors)
  // In continuous mode sessions end with harmless errors (e.g. no-speech) all the time;
  // only surface speech errors that retrying cannot fix
  const speechError =
    debug || lastSession?.fatalError || !isSupported ? error : null;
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

  // One conversation turn, with the photo that belongs to it
  const { startConversation } = useAIConversationFlow({
    sendMessage,
    backgroundContext,
    visualMoments,
    setToast,
    smallTalkTTS,
    setLooking,
    recognition: faceRecognition,
    perception,
  });

  // Debug "recognize object" button: asks to look, which takes a photo via the keyword fallback
  const handleRecognizeObject = useCallback(async () => {
    if (isRecognizing) return;
    setIsRecognizing(true);
    try {
      await startConversation('帮我看看这是什么?');
    } finally {
      setIsRecognizing(false);
    }
  }, [isRecognizing, startConversation]);

  // Voice conversation management for the manual (debug) buttons
  useVoiceConversationManager({
    isListening,
    transcript,
    startConversation,
    clearTranscript,
    enabled: debug,
  });

  // Continuous half-duplex listening for normal mode
  useContinuousListening({
    // Wait for the async support check; starting earlier fails with "not supported"
    enabled: !debug && isSupported,
    isMuted: isMicMuted,
    isFocused,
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

        <Header />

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

        {debug ? (
          /* Debug mode: manual buttons, unified layout for Voice and Object Recognition */
          <View className='absolute left-0 right-0 flex-row justify-between px-8 bottom-8'>
            {/* Object Recognition Button - Left side */}
            <ObjectRecognitionButton
              onRecognize={handleRecognizeObject}
              isRecognizing={isRecognizing}
              disabled={isRecognizing}
            />

            {/* Voice Control - Right side */}
            <VoiceControl
              isListening={isListening}
              isSupported={isSupported}
              isAILoading={isAILoading}
              isSpeaking={isSpeaking}
              isGenerating={isGenerating}
              error={error}
              onStartListening={startListening}
              onStopListening={stopListening}
              onStopSpeaking={stopSpeaking}
            />
          </View>
        ) : (
          <>
            {/* Normal mode: stop chip only while the character speaks */}
            <StopSpeakingOverlay visible={isSpeaking} onStop={stopSpeaking} />
            <MicMutedIndicator visible={isMicMuted} />
          </>
        )}

        {/* Camera perception - only active when screen is focused */}
        <PerceptionCamera
          onSnapshot={perception.onSnapshot}
          captureNowRef={captureNowRef}
          onCameraPositionChange={onCameraPositionChange}
          isActive={isFocused} // Stop processing when screen loses focus
        />

        {/* Function Monitor - Unified Debug Panel */}
        <FunctionMonitor />
      </SafeAreaView>
    </ImageBackground>
  );
};

export default HomeScreen;
