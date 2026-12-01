/**
 * Emotion Detector Component
 * Refactored component that integrates all emotion detection capabilities
 *
 * Replaces: BasicEmotionDetector.tsx (688 lines → ~150 lines)
 *
 * Architecture:
 * - Uses capability hooks for business logic
 * - Uses UI hooks for interaction
 * - Pure component composition
 * - No redundant code
 */

import React, { useRef, useEffect, useMemo } from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import {
  usePhotoOutput,
  type CameraOutput,
  type CameraRef,
} from 'react-native-vision-camera';
import { EmotionDetectorProps } from '../../types/emotion';
import { useFaceDetection } from '../../capabilities/vision/faceDetection';
import {
  useCamera,
  useCameraPermissions,
} from '../../capabilities/vision/camera';
import { CAMERA_CONSTANTS } from '../../constants/vision';
import { VisionCamera } from './VisionCamera';
import { DraggableCameraView } from './DraggableCameraView';

/**
 * Emotion Detector Component
 *
 * Features:
 * - MLKit face detection with Plutchik's 8 emotions
 * - Draggable floating camera view
 * - Camera permission management
 * - Front/back camera switching
 * - Integration with useSceneUnderstanding for scene capture
 *
 * @param props - Component props
 */
export const EmotionDetector: React.FC<EmotionDetectorProps> = (props) => {
  const {
    onEmotionDetected,
    isActive = true,
    detectionInterval = 1000,
    onFrameCaptured, // For scene understanding integration
    frameCaptureInterval = 30000,
    captureNowRef,
  } = props;

  // Camera ref for scene capture integration
  const cameraRef = useRef<CameraRef | null>(null);
  // Photo output used for periodic scene capture
  const photoOutput = usePhotoOutput();

  // Use capability hooks
  const { hasPermission, requestPermission } = useCameraPermissions();
  const { device, position, switchCamera } = useCamera('front');
  const { faceDetectorOutput, faceDetected } = useFaceDetection({
    isActive: isActive && hasPermission,
    cameraFacing: position,
    detectionInterval,
    onEmotionDetected,
  });

  // Photo output is only attached when scene capture is needed
  const outputs = useMemo<CameraOutput[]>(
    () =>
      onFrameCaptured ? [faceDetectorOutput, photoOutput] : [faceDetectorOutput],
    [faceDetectorOutput, photoOutput, onFrameCaptured]
  );

  // Scene understanding integration - Photo capture timer
  useEffect(() => {
    if (!onFrameCaptured || !isActive || !hasPermission) {
      return;
    }

    console.log(
      '[EmotionDetector] Starting photo capture timer with interval:',
      frameCaptureInterval
    );

    // Periodic photo capture for scene understanding
    const capturePhoto = async (): Promise<string | null> => {
      if (!isActive) {
        console.log('[EmotionDetector] Camera inactive, skipping capture');
        return null;
      }

      try {
        console.log('[EmotionDetector] Attempting to capture photo...');
        // VisionCamera v5: capture in memory, save to a temp file, then
        // dispose the Photo to release native resources.
        const photo = await photoOutput.capturePhoto({}, {});
        let photoPath: string;
        try {
          photoPath = await photo.saveToTemporaryFileAsync();
        } finally {
          photo.dispose();
        }

        console.log(
          '[EmotionDetector] Photo captured successfully:',
          photoPath
        );

        // Convert photo to base64
        const base64 = await fetch(`file://${photoPath}`)
          .then((res) => res.blob())
          .then(
            (blob) =>
              new Promise<string>((resolve, reject) => {
                const reader = new FileReader();
                reader.onloadend = () => {
                  const base64String = reader.result as string;
                  // Remove the data:image/jpeg;base64, prefix
                  const base64Data = base64String.split(',')[1];
                  resolve(base64Data);
                };
                reader.onerror = reject;
                reader.readAsDataURL(blob);
              })
          );

        console.log(
          '[EmotionDetector] Photo converted to base64, size:',
          Math.round((base64.length * 0.75) / 1024),
          'KB'
        );

        // Call the callback with base64 and timestamp
        onFrameCaptured(base64, Date.now());
        return base64;
      } catch (error) {
        console.error('[EmotionDetector] Failed to capture photo:', error);
        return null;
      }
    };

    // Let callers (object recognition) grab a frame from the currently active camera on demand
    if (captureNowRef) captureNowRef.current = capturePhoto;

    // Initial capture after a short delay
    const initialTimeout = setTimeout(() => {
      capturePhoto();
    }, 2000); // 2 seconds delay to ensure camera is fully ready

    // Set up interval for periodic captures
    const interval = setInterval(() => {
      capturePhoto();
    }, frameCaptureInterval);

    return () => {
      clearTimeout(initialTimeout);
      clearInterval(interval);
      if (captureNowRef) captureNowRef.current = null;
    };
  }, [onFrameCaptured, isActive, hasPermission, frameCaptureInterval, photoOutput, captureNowRef]);

  // Render permission request UI
  if (!hasPermission) {
    return (
      <DraggableCameraView
        containerWidth={CAMERA_CONSTANTS.CONTAINER_WIDTH}
        containerHeight={CAMERA_CONSTANTS.CONTAINER_HEIGHT}
      >
        <View className='justify-center items-center w-full h-full bg-[#f8f9fa]'>
          <Text className='text-[9px] text-[#e74c3c] text-center px-1.5 pt-3.5'>
            Camera permission required
          </Text>
          <TouchableOpacity
            onPress={requestPermission}
            className='bg-[#3498db] px-2 py-1 rounded mx-auto mt-2'
          >
            <Text className='text-white text-[9px] font-bold'>
              Grant Permission
            </Text>
          </TouchableOpacity>
        </View>
      </DraggableCameraView>
    );
  }

  // Render inactive state
  if (!isActive) {
    return (
      <DraggableCameraView
        containerWidth={CAMERA_CONSTANTS.CONTAINER_WIDTH}
        containerHeight={CAMERA_CONSTANTS.CONTAINER_HEIGHT}
      >
        <View className='justify-center items-center w-full h-full bg-[#f5f5f5]'>
          <Text className='text-[10px] text-[#666] text-center'>
            Camera Inactive
          </Text>
        </View>
      </DraggableCameraView>
    );
  }

  // Render main camera view
  return (
    <DraggableCameraView
      containerWidth={CAMERA_CONSTANTS.CONTAINER_WIDTH}
      containerHeight={CAMERA_CONSTANTS.CONTAINER_HEIGHT}
    >
      <VisionCamera
        device={device}
        isActive={isActive && hasPermission}
        outputs={outputs}
        showFaceIndicator={true}
        faceDetected={faceDetected}
        onSwitchCamera={switchCamera}
        cameraRef={cameraRef}
      />
    </DraggableCameraView>
  );
};

// Export camera ref type for parent components that need scene capture
export type EmotionDetectorRef = React.RefObject<CameraRef>;
