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
  CommonResolutions,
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
 * - On-demand photos for visual moments
 *
 * @param props - Component props
 */
export const EmotionDetector: React.FC<EmotionDetectorProps> = (props) => {
  const {
    onEmotionDetected,
    isActive = true,
    detectionInterval = 1000,
    captureNowRef,
    onCameraPositionChange,
    onFacePresenceChange,
    onFaceCountChange,
  } = props;

  // Camera ref kept for the VisionCamera component
  const cameraRef = useRef<CameraRef | null>(null);
  // Photo output used for visual moments (photos are taken on demand only)
  // Use capability hooks
  const { hasPermission, requestPermission } = useCameraPermissions();
  const { device, position, switchCamera } = useCamera('front');

  // Photos are resized to 768px tall anyway: capture small instead of the 12MP default.
  // 'speed' throws on devices that do not support it, so fall back to 'balanced'.
  const photoOutput = usePhotoOutput({
    targetResolution: CommonResolutions.HD_4_3,
    qualityPrioritization: device?.supportsSpeedQualityPrioritization ? 'speed' : 'balanced',
  });
  const { faceDetectorOutput, faceDetected } = useFaceDetection({
    isActive: isActive && hasPermission,
    cameraFacing: position,
    detectionInterval,
    onEmotionDetected,
    onFacePresenceChange,
    onFaceCountChange,
  });

  const outputs = useMemo<CameraOutput[]>(
    () => [faceDetectorOutput, photoOutput],
    [faceDetectorOutput, photoOutput]
  );

  // Tell the visual moments system which camera is showing
  const onCameraPositionChangeRef = useRef(onCameraPositionChange);
  onCameraPositionChangeRef.current = onCameraPositionChange;
  useEffect(() => {
    onCameraPositionChangeRef.current?.(position);
  }, [position]);

  // Let callers take a photo from the currently active camera on demand
  useEffect(() => {
    if (!captureNowRef) return;
    if (!isActive || !hasPermission) {
      captureNowRef.current = null;
      return;
    }

    captureNowRef.current = async (): Promise<string | null> => {
      try {
        // VisionCamera v5: capture in memory, save to a temp file, then
        // dispose the Photo to release native resources.
        const photo = await photoOutput.capturePhoto({}, {});
        try {
          const path = await photo.saveToTemporaryFileAsync();
          return path.startsWith('file://') ? path : `file://${path}`;
        } finally {
          photo.dispose();
        }
      } catch (error) {
        console.error('[EmotionDetector] Failed to capture photo:', error);
        return null;
      }
    };

    return () => {
      captureNowRef.current = null;
    };
  }, [isActive, hasPermission, photoOutput, captureNowRef]);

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
