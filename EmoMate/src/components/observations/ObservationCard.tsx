import React, { useMemo, useState } from 'react';
import { Image, Modal, Pressable, Text, TouchableOpacity, View } from 'react-native';
import { File } from 'expo-file-system';
import type { ObservationEntry } from '../../capabilities/vision/moments/observationLog';
import type { MomentTrigger } from '../../capabilities/vision/moments/types';

const TRIGGER_LABELS: Record<MomentTrigger, string> = {
  flip: '翻转摄像头',
  occlusion: '举到镜头前',
  'back-camera-utterance': '后置画面',
  keyword: '你让我看',
  introduce: '介绍的人',
  asked: '她想看看',
};

function formatTime(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

interface Props {
  entry: ObservationEntry;
  onDelete: (entry: ObservationEntry) => void;
}

/** One visual moment: photo, what the character noted, and the exchange it was part of */
const ObservationCard: React.FC<Props> = ({ entry, onDelete }) => {
  const [isPhotoOpen, setIsPhotoOpen] = useState(false);
  const photoExists = useMemo(() => {
    try {
      return new File(entry.photoUri).exists;
    } catch {
      return false;
    }
  }, [entry.photoUri]);

  const observationText =
    entry.observation ?? (entry.observedBy ? '没看出什么' : '还在看…');

  return (
    <View className='flex-row p-3 mb-3 bg-white border border-gray-200 rounded-xl'>
      {photoExists ? (
        <Pressable onPress={() => setIsPhotoOpen(true)}>
          <Image source={{ uri: entry.photoUri }} className='w-20 h-28 rounded-lg bg-gray-100' />
        </Pressable>
      ) : (
        <View className='items-center justify-center w-20 bg-gray-200 rounded-lg h-28'>
          <Text className='text-xs text-gray-500'>照片已删除</Text>
        </View>
      )}

      <View className='flex-1 ml-3'>
        <View className='flex-row items-center justify-between'>
          <Text className='text-xs text-gray-500'>
            {formatTime(entry.createdAt)} · {entry.trigger ? TRIGGER_LABELS[entry.trigger] : '感知'}
          </Text>
          <TouchableOpacity onPress={() => onDelete(entry)} hitSlop={8}>
            <Text className='text-xs text-red-500'>删除</Text>
          </TouchableOpacity>
        </View>
        <Text className='mt-1 text-sm text-gray-800'>{observationText}</Text>
        {entry.userText ? (
          <View className='mt-2'>
            <Text className='text-xs text-gray-600'>你:{entry.userText}</Text>
            {entry.replyText ? (
              <Text className='mt-0.5 text-xs text-gray-600'>兰兰:{entry.replyText}</Text>
            ) : null}
          </View>
        ) : null}
      </View>

      <Modal visible={isPhotoOpen} transparent animationType='fade' onRequestClose={() => setIsPhotoOpen(false)}>
        <Pressable className='items-center justify-center flex-1 bg-black/90' onPress={() => setIsPhotoOpen(false)}>
          <Image source={{ uri: entry.photoUri }} className='w-full h-4/5' resizeMode='contain' />
        </Pressable>
      </Modal>
    </View>
  );
};

export default ObservationCard;
