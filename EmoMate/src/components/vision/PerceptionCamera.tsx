/**
 * Perception Camera Component
 *
 * Floating, draggable camera view that hosts the perception frame output (faces with
 * tracking + objects, see usePerceptionFrames) next to the photo output used for
 * on-demand photos.
 *
 * Features:
 * - One frame output for faces and objects, snapshots sent to `onSnapshot`
 * - On-demand photos through `captureNowRef`
 * - Camera permission management
 * - Front/back camera switching, reported through `onCameraPositionChange`
 * - Optional overlay drawn on top of the camera view
 */

import React, { useRef, useEffect, useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, Pressable } from 'react-native';
import {
  usePhotoOutput,
  CommonResolutions,
  type CameraOutput,
  type CameraRef,
} from 'react-native-vision-camera';
import type { PerceptionCameraProps } from '../../types/emotion';
import { usePerceptionFrames } from '../../capabilities/perception/usePerceptionFrames';
import {
  useCamera,
  useCameraPermissions,
} from '../../capabilities/vision/camera';
import { CAMERA_CONSTANTS } from '../../constants/vision';
import { VisionCamera } from './VisionCamera';
import { DraggableCameraView } from './DraggableCameraView';
import { PerceptionOverlay } from './PerceptionOverlay';
import { isDebugMode } from '../../utils/debug';

export const PerceptionCamera: React.FC<PerceptionCameraProps> = (props) => {
  const {
    isActive = true,
    captureNowRef,
    onCameraPositionChange,
    onSnapshot,
    overlay,
    expandable = isDebugMode(),
  } = props;
  const [expanded, setExpanded] = useState(false);

  // Camera ref kept for the VisionCamera component
  const cameraRef = useRef<CameraRef | null>(null);
  const { hasPermission, requestPermission } = useCameraPermissions();
  const { device, position, switchCamera } = useCamera('front');

  // Photos are resized to 768px tall anyway: capture small instead of the 12MP default.
  // 'speed' throws on devices that do not support it, so fall back to 'balanced'.
  const photoOutput = usePhotoOutput({
    targetResolution: CommonResolutions.HD_4_3,
    qualityPrioritization: device?.supportsSpeedQualityPrioritization ? 'speed' : 'balanced',
  });
  const frameOutput = usePerceptionFrames({
    isActive: isActive && hasPermission,
    position,
    onSnapshot,
  });

  const outputs = useMemo<CameraOutput[]>(
    () => [frameOutput, photoOutput],
    [frameOutput, photoOutput]
  );

  // Tell the perception module which camera is showing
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

    captureNowRef.current = async (options?: { silent?: boolean }): Promise<string | null> => {
      try {
        // VisionCamera v5: capture in memory, save to a temp file, then
        // dispose the Photo to release native resources.
        // Automatic recognition photos are silent; photos the user asks for keep the shutter sound
        const photo = await photoOutput.capturePhoto({ enableShutterSound: !options?.silent }, {});
        try {
          const path = await photo.saveToTemporaryFileAsync();
          return path.startsWith('file://') ? path : `file://${path}`;
        } finally {
          photo.dispose();
        }
      } catch (error) {
        console.error('[PerceptionCamera] Failed to capture photo:', error);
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

  // Render main camera view. <Camera> stays mounted while inactive (its session only stops):
  // unmounting it would drop the session while photoOutput/frameOutput live on and get attached
  // to the next session, and the old session freed later by GC aborts in AVFoundation.
  return (
    <DraggableCameraView
      containerWidth={CAMERA_CONSTANTS.CONTAINER_WIDTH}
      containerHeight={CAMERA_CONSTANTS.CONTAINER_HEIGHT}
      expanded={isActive && expanded}
    >
      <VisionCamera
        device={device}
        isActive={isActive && hasPermission}
        outputs={outputs}
        onSwitchCamera={isActive ? switchCamera : undefined}
        cameraRef={cameraRef}
      />
      {isActive ? (
        <>
          {isDebugMode() && <PerceptionOverlay expanded={expanded} />}
          {overlay}
          {expandable && (
            // A tap enlarges or shrinks the view; drags still move it (the parent pan responder takes over).
            // The bottom strip stays free for the camera switch button.
            <Pressable style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 32 }} onPress={() => setExpanded((e) => !e)} />
          )}
        </>
      ) : (
        <View
          className='justify-center items-center bg-[#f5f5f5]'
          style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
        >
          <Text className='text-[10px] text-[#666] text-center'>
            Camera Inactive
          </Text>
        </View>
      )}
    </DraggableCameraView>
  );
};
