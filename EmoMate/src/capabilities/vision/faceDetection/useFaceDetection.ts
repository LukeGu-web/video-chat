/**
 * Face detection hook
 * Manages MLKit face detection and emotion recognition
 *
 * Uses VisionCamera v5 camera outputs: the returned `faceDetectorOutput`
 * must be passed to the <Camera outputs={[...]} /> prop.
 */

import { useCallback, useMemo, useRef, useState } from 'react';
import type { CameraOutput } from 'react-native-vision-camera';
import {
  createFaceDetectorOutput,
  type Face,
  type FaceDetectorOutputOptions,
} from 'react-native-vision-camera-face-detector';
import { EmotionType } from '../../../types/emotion';
import { debugLog, isDebugMode } from '../../../utils/debug';
import {
  TIMEOUT_CONSTANTS,
  EMOTION_THRESHOLDS,
} from '../../../constants/vision';
import {
  calculateMouthAspectRatio,
  calculateAvgEyeOpen,
  MLKitLandmarks,
} from './faceFeatures';
import { detectEmotionFromFace } from './emotionAlgorithm';

/**
 * Detector settings that can be customized (callbacks are managed internally)
 */
export type FaceDetectionOptions = Omit<
  FaceDetectorOutputOptions,
  'onFacesDetected' | 'onError'
>;

/**
 * Face detection options
 */
export interface UseFaceDetectionOptions {
  /** Whether face detection is active */
  isActive: boolean;
  /** Minimum interval between detections (ms) */
  detectionInterval?: number;
  /** Callback when emotion is detected */
  onEmotionDetected: (emotion: EmotionType) => void;
  /** Which camera is in use (affects coordinate mirroring) */
  cameraFacing?: 'front' | 'back';
  /** Optional custom face detection options */
  faceDetectionOptions?: FaceDetectionOptions;
  /** Called when a face appears or disappears (not throttled by detectionInterval) */
  onFacePresenceChange?: (present: boolean) => void;
  /** Called with the number of faces whenever it changes (not throttled) */
  onFaceCountChange?: (count: number) => void;
}

/**
 * Face detection return value
 */
export interface UseFaceDetectionReturn {
  /** Camera output to attach to <Camera outputs={[...]} /> */
  faceDetectorOutput: CameraOutput;
  /** Currently detected emotion */
  currentEmotion: EmotionType;
  /** Whether a face is currently detected */
  faceDetected: boolean;
  /** Whether face detection is ready */
  isReady: boolean;
}

/**
 * Default MLKit options - full power mode with landmarks and contours
 */
const DEFAULT_DETECTION_OPTIONS: FaceDetectionOptions = {
  performanceMode: 'accurate', // Better quality for emotion detection
  runClassifications: true, // Smiling and eye open probabilities
  runLandmarks: true, // Facial landmarks
  runContours: true, // Facial contours
  minFaceSize: 0.15, // Minimum face size ratio
  trackingEnabled: false, // Disabled because contours are enabled (conflict)
};

/**
 * Hook for MLKit-based face detection and emotion recognition
 *
 * Features:
 * - Real-time face detection using MLKit
 * - Plutchik's 8 basic emotions detection
 * - Configurable detection interval
 * - Automatic face detection timeout
 *
 * @param options - Face detection configuration
 * @returns Face detection state and camera output
 */
export function useFaceDetection(
  options: UseFaceDetectionOptions
): UseFaceDetectionReturn {
  const {
    isActive,
    detectionInterval = TIMEOUT_CONSTANTS.DEFAULT_DETECTION_INTERVAL,
    onEmotionDetected,
    cameraFacing = 'front',
    faceDetectionOptions: customOptions,
  } = options;

  // State management
  const [currentEmotion, setCurrentEmotion] = useState<EmotionType>('neutral');
  const [faceDetected, setFaceDetected] = useState(false);

  // Refs for tracking detection timing
  const lastMLKitDetection = useRef(0);
  const faceDetectedTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );

  // Stability tracking: only fire onEmotionDetected after EMOTION_STABILITY_COUNT
  // consecutive detections of the same emotion to filter out micro-expression noise.
  const pendingEmotionRef = useRef<EmotionType>('neutral');
  const consecutiveCountRef = useRef(0);

  // Latest values are read through refs so the camera output is not recreated
  // when callbacks or props change.
  const isActiveRef = useRef(isActive);
  isActiveRef.current = isActive;
  const detectionIntervalRef = useRef(detectionInterval);
  detectionIntervalRef.current = detectionInterval;
  const onEmotionDetectedRef = useRef(onEmotionDetected);
  onEmotionDetectedRef.current = onEmotionDetected;
  const onFacePresenceChangeRef = useRef(options.onFacePresenceChange);
  onFacePresenceChangeRef.current = options.onFacePresenceChange;
  const facePresentRef = useRef(false);
  const onFaceCountChangeRef = useRef(options.onFaceCountChange);
  onFaceCountChangeRef.current = options.onFaceCountChange;
  const faceCountRef = useRef(0);

  // Update emotion state (runs on the JS thread)
  const updateEmotion = useCallback((emotion: EmotionType, confidence: number) => {
    // Stability gate: require EMOTION_STABILITY_COUNT consecutive detections of the
    // same emotion before propagating. Resets counter when emotion flips so that
    // single-frame micro-expressions never drive avatar motions.
    if (emotion === pendingEmotionRef.current) {
      consecutiveCountRef.current += 1;
    } else {
      pendingEmotionRef.current = emotion;
      consecutiveCountRef.current = 1;
    }

    if (consecutiveCountRef.current < TIMEOUT_CONSTANTS.EMOTION_STABILITY_COUNT) {
      debugLog(
        'useFaceDetection',
        `Emotion ${emotion} not yet stable (${consecutiveCountRef.current}/${TIMEOUT_CONSTANTS.EMOTION_STABILITY_COUNT})`,
        { confidence }
      );
      return;
    }

    // Reset so the next change must also pass stability check
    consecutiveCountRef.current = 0;

    setCurrentEmotion(emotion);
    setFaceDetected(true);
    onEmotionDetectedRef.current(emotion);
    debugLog('useFaceDetection', `MLKit stable emotion: ${emotion}`, {
      confidence,
    });

    // Clear existing timeout to prevent memory leak
    if (faceDetectedTimeoutRef.current) {
      clearTimeout(faceDetectedTimeoutRef.current);
    }

    // Set new timeout with ref tracking
    faceDetectedTimeoutRef.current = setTimeout(() => {
      setFaceDetected(false);
      faceDetectedTimeoutRef.current = null;
    }, TIMEOUT_CONSTANTS.FACE_DETECTION_TIMEOUT);
  }, []);

  // Handle detected faces: map the first face to an emotion
  const handleFacesDetected = useCallback(
    (faces: Face[]) => {
      if (!isActiveRef.current) {
        return;
      }

      // Presence changes are reported on every frame, before emotion throttling
      const present = faces.length > 0;
      if (present !== facePresentRef.current) {
        facePresentRef.current = present;
        onFacePresenceChangeRef.current?.(present);
      }
      if (faces.length !== faceCountRef.current) {
        faceCountRef.current = faces.length;
        onFaceCountChangeRef.current?.(faces.length);
      }
      if (!present) {
        return;
      }

      try {
        const face = faces[0];

        // Basic classification probabilities
        const smilingProbability = face.smilingProbability ?? 0;
        const leftEyeProb = face.leftEyeOpenProbability ?? 0.5;
        const rightEyeProb = face.rightEyeOpenProbability ?? 0.5;
        const avgEyeOpen = calculateAvgEyeOpen(leftEyeProb, rightEyeProb);

        // Landmarks-based features
        const landmarks = face.landmarks as unknown as MLKitLandmarks | undefined;
        const mouthAspectRatio = calculateMouthAspectRatio(landmarks);

        // Head pose angles
        const pitchAngle = face.pitchAngle ?? 0;
        const yawAngle = face.yawAngle ?? 0;

        // Detect emotion using algorithm
        const { emotion, confidence } = detectEmotionFromFace({
          smilingProbability,
          avgEyeOpen,
          mouthAspectRatio,
          pitchAngle,
          yawAngle,
        });

        const now = Date.now();

        // Only update if enough time has passed and confidence is high enough
        if (
          now - lastMLKitDetection.current >= detectionIntervalRef.current &&
          confidence > EMOTION_THRESHOLDS.MIN_CONFIDENCE
        ) {
          lastMLKitDetection.current = now;
          updateEmotion(emotion, confidence);
        }
      } catch (error) {
        // Log processing errors in debug mode
        if (isDebugMode()) {
          console.error('[useFaceDetection] Face processing error:', error);
        }
      }
    },
    [updateEmotion]
  );

  // Keep a stable reference to the latest handler for the native callback
  const handlerRef = useRef(handleFacesDetected);
  handlerRef.current = handleFacesDetected;

  // Create the camera output once per detector configuration.
  // NOTE: not using the library's useFaceDetectorOutput hook because its
  // useMemo depends on a freshly spread options object and would recreate the
  // output (and reconfigure the camera session) on every render.
  const detectorOptions = customOptions ?? DEFAULT_DETECTION_OPTIONS;
  const optionsKey = JSON.stringify(detectorOptions);
  const faceDetectorOutput = useMemo(
    () =>
      createFaceDetectorOutput({
        ...detectorOptions,
        cameraFacing,
        onFacesDetected: (faces) => handlerRef.current(faces),
        onError: (error) => {
          if (isDebugMode()) {
            console.error('[useFaceDetection] Detector error:', error);
          }
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [optionsKey, cameraFacing]
  );

  return {
    faceDetectorOutput,
    currentEmotion,
    faceDetected,
    isReady: isActive,
  };
}
