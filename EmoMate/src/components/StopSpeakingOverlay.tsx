import React from 'react';
import { Pressable, Text } from 'react-native';

interface StopSpeakingOverlayProps {
  visible: boolean;
  onStop: () => void;
}

/**
 * Small "stop" chip shown only while the character is speaking.
 * Replaces the stop mode of VoiceControl in normal (non-debug) mode.
 */
export const StopSpeakingOverlay: React.FC<StopSpeakingOverlayProps> = ({
  visible,
  onStop,
}) => {
  if (!visible) return null;

  return (
    <Pressable
      onPress={onStop}
      className='absolute self-center px-5 py-3 bg-red-500 rounded-full bottom-8'
      style={{
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.3,
        shadowRadius: 8,
        elevation: 8,
      }}
    >
      <Text className='text-base font-medium text-white'>⏹️ 停止</Text>
    </Pressable>
  );
};
