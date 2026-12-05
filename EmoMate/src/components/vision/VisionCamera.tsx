/**
 * Vision Camera Component
 * Pure UI component for displaying camera feed
 */

import React from 'react';
import { View, Text, Pressable } from 'react-native';
import {
  Camera,
  type CameraDevice,
  type CameraOutput,
  type CameraRef,
} from 'react-native-vision-camera';

/**
 * Vision camera props
 */
export interface VisionCameraProps {
  /** Camera device to use */
  device: CameraDevice | undefined;
  /** Whether camera is active */
  isActive: boolean;
  /** Camera outputs (frame output, photo output, ...) */
  outputs?: CameraOutput[];
  /** Callback when camera is ready */
  onCameraReady?: () => void;
  /** Callback when camera switch is pressed */
  onSwitchCamera?: () => void;
  /** Optional camera ref */
  cameraRef?: React.RefObject<CameraRef | null>;
}

/**
 * Vision Camera Component
 * Displays camera feed with controls
 *
 * Features:
 * - Camera feed display
 * - Camera switch button
 * - Drag indicator
 *
 * @param props - Component props
 */
export const VisionCamera: React.FC<VisionCameraProps> = ({
  device,
  isActive,
  outputs = [],
  onSwitchCamera,
  cameraRef,
}) => {
  if (!device) {
    return (
      <View className="justify-center items-center w-full h-full bg-[#f5f5f5]">
        <Text className="text-[10px] text-[#666] text-center">No Camera Device</Text>
      </View>
    );
  }

  return (
    <>
      {/* Camera Feed */}
      <Camera
        ref={cameraRef}
        style={{ width: '100%', height: '100%' }}
        device={device}
        isActive={isActive}
        outputs={outputs}
      />

      {/* Drag Indicator */}
      <View className="absolute top-1 left-0 right-0 items-center">
        <View className="w-[30px] h-[3px] bg-white/70 rounded-full" />
      </View>

      {/* Camera Switch Button */}
      {onSwitchCamera && (
        <Pressable className="absolute bottom-0 right-2" onPress={onSwitchCamera}>
          <Text className="text-2xl font-extrabold text-white">↺</Text>
        </Pressable>
      )}
    </>
  );
};
