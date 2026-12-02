import React from 'react';
import { View, Text } from 'react-native';

interface MicMutedIndicatorProps {
  visible: boolean;
}

/** Shows that the microphone is muted; never intercepts touches. */
export const MicMutedIndicator: React.FC<MicMutedIndicatorProps> = ({
  visible,
}) => {
  if (!visible) return null;

  return (
    <View
      pointerEvents='none'
      className='absolute items-center justify-center w-10 h-10 rounded-full left-4 top-14 bg-black/50'
    >
      <Text className='text-xl'>🔇</Text>
    </View>
  );
};
