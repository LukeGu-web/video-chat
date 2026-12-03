import React from 'react';
import { Alert, Image, ScrollView, Text, TouchableOpacity } from 'react-native';
import type { PersonPhoto } from '../../capabilities/people';

export default function PhotoStrip({ photos, onDelete }: { photos: PersonPhoto[]; onDelete: (id: string) => void }) {
  if (photos.length === 0) {
    return (
      <Text className='px-4 py-3 text-xs text-gray-400'>
        还没有照片。介绍这个人时(比如"这是我妹妹")会自动拍一张。
      </Text>
    );
  }
  const confirm = (photo: PersonPhoto) =>
    Alert.alert('删除这张照片?', undefined, [
      { text: '取消', style: 'cancel' },
      { text: '删除', style: 'destructive', onPress: () => onDelete(photo.id) },
    ]);
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ padding: 16, gap: 8 }}>
      {photos.map((photo) => (
        <TouchableOpacity key={photo.id} onLongPress={() => confirm(photo)}>
          <Image source={{ uri: photo.uri }} className='w-20 h-28 rounded-lg bg-gray-100' />
        </TouchableOpacity>
      ))}
    </ScrollView>
  );
}
