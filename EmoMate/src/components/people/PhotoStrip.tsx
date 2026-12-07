import React from 'react';
import { ActivityIndicator, Alert, Image, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { canDeletePhoto, type PersonPhoto } from '../../capabilities/people';

interface Props {
  photos: PersonPhoto[];
  onDelete: (id: string) => void;
  /** Adds photos from the library */
  onAdd?: () => void;
  /** A library add is running */
  adding?: boolean;
  /** Photo ids to draw a conspicuous border around */
  flaggedIds?: string[];
}

export default function PhotoStrip({ photos, onDelete, onAdd, adding = false, flaggedIds = [] }: Props) {
  if (photos.length === 0) {
    return (
      <View className='px-4 py-3'>
        <Text className='text-xs text-gray-400'>还没有照片。介绍这个人时(比如"这是我妹妹")会自动拍一张。</Text>
        {onAdd ? (
          <TouchableOpacity disabled={adding} onPress={onAdd} className='mt-2'>
            <Text className={adding ? 'text-gray-400' : 'text-blue-500'}>{adding ? '添加中…' : '＋ 从相册添加'}</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    );
  }
  const confirm = (photo: PersonPhoto) =>
    !canDeletePhoto(photo, photos)
      ? Alert.alert('主用户至少要保留一张头像,不能删除最后一张。')
      : Alert.alert('删除这张照片?', undefined, [
      { text: '取消', style: 'cancel' },
      { text: '删除', style: 'destructive', onPress: () => onDelete(photo.id) },
    ]);
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ padding: 16, gap: 8 }}>
      {photos.map((photo) => (
        <TouchableOpacity key={photo.id} onLongPress={() => confirm(photo)}>
          <Image
            source={{ uri: photo.uri }}
            className={`w-20 h-28 rounded-lg bg-gray-100 ${flaggedIds.includes(photo.id) ? 'border-4 border-red-500' : ''}`}
          />
          {photo.source === 'auto' ? (
            // Saved automatically when the person was recognized
            <View className='absolute px-1 rounded bottom-1 left-1 bg-black/50'>
              <Text className='text-[10px] text-white'>自动</Text>
            </View>
          ) : null}
        </TouchableOpacity>
      ))}
      {onAdd ? (
        <TouchableOpacity
          disabled={adding}
          onPress={onAdd}
          className='items-center justify-center w-20 border border-gray-300 border-dashed rounded-lg h-28'
        >
          {adding ? (
            <ActivityIndicator />
          ) : (
            <Text className='text-xs text-center text-blue-500'>{'＋\n从相册添加'}</Text>
          )}
        </TouchableOpacity>
      ) : null}
    </ScrollView>
  );
}
