import React from 'react';
import { Image, Text, View } from 'react-native';
import type { PersonPhoto } from '../../capabilities/people';

/** Round avatar: a single-face crop when there is one, otherwise the newest photo, otherwise "?" */
export default function PersonAvatar({ photos, size = 48 }: { photos: PersonPhoto[]; size?: number }) {
  const best = photos.find((p) => p.singleFace) ?? photos[0];
  const uri = best ? (best.singleFace && best.faceUris[0]) || best.uri : null;
  const style = { width: size, height: size, borderRadius: size / 2 };
  if (!uri) {
    return (
      <View style={style} className='items-center justify-center bg-gray-200'>
        <Text className='text-lg text-gray-500'>?</Text>
      </View>
    );
  }
  return <Image source={{ uri }} style={style} className='bg-gray-100' />;
}
