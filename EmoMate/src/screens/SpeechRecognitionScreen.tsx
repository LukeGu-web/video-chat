/**
 * Speech recognition settings: which recognizer is in use and why, and the Whisper model
 * (download progress, delete / download).
 */

import React, { useCallback } from 'react';
import { Alert, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useWhisperModelStore } from '../capabilities/listen/whisper/whisperModelStore';
import { TOTAL_MODEL_BYTES, allModelsPresent } from '../capabilities/listen/whisper/models';
import { useActiveRecognizerStore } from '../capabilities/listen/activeRecognizerStore';
import { SpeechRecognitionScreenNavigationProp } from '../types/navigation';

interface Props {
  navigation: SpeechRecognitionScreenNavigationProp;
}

const SpeechRecognitionScreen: React.FC<Props> = ({ navigation }) => {
  const status = useWhisperModelStore((s) => s.status);
  const progress = useWhisperModelStore((s) => s.progress);
  const error = useWhisperModelStore((s) => s.error);
  const userDeleted = useWhisperModelStore((s) => s.userDeleted);
  const disabledForRun = useWhisperModelStore((s) => s.disabledForRun);
  const deleteModel = useWhisperModelStore((s) => s.deleteModel);
  const requestDownload = useWhisperModelStore((s) => s.requestDownload);

  const activeKind = useActiveRecognizerStore((s) => s.kind);

  const whisperUsable = status === 'ready' && !disabledForRun && !userDeleted;
  // The recognizer in use switches only between sessions, so it can lag behind the model state
  const usingWhisper = activeKind ? activeKind === 'whisper' : whisperUsable;

  let reason: string | null = null;
  if (usingWhisper) {
    if (userDeleted) reason = '已删除，下一句起换成 iOS 识别';
    else if (disabledForRun) reason = '这次出错太多，下一句起换成 iOS 识别';
    else if (!whisperUsable) reason = '下一句起换成 iOS 识别';
  } else if (whisperUsable) {
    reason = '下一句起换成 Whisper';
  } else {
    if (userDeleted) reason = '已删除';
    else if (status === 'ready') reason = '这次出错太多，重新打开 App 后再用 Whisper';
    else if (status === 'downloading') reason = `下载中 ${Math.round(progress * 100)}%`;
    else if (status === 'paused') reason = '已暂停，连上 Wi-Fi 后继续';
    else if (status === 'loading') reason = '加载中';
    else if (status === 'failed') reason = `出错：${error ?? '未知错误'}`;
    else reason = '等连上 Wi-Fi 后自动下载';
  }

  // Delete also stops a running or paused download
  const canDelete = !userDeleted && (allModelsPresent() || status === 'downloading' || status === 'paused');

  const handleDelete = useCallback(() => {
    Alert.alert('删除模型？', '删除后改用 iOS 识别，不会再自动下载。', [
      { text: '取消', style: 'cancel' },
      { text: '删除', style: 'destructive', onPress: () => void deleteModel() },
    ]);
  }, [deleteModel]);

  const button = (label: string, onPress: () => void, danger = false) => (
    <TouchableOpacity
      onPress={onPress}
      className={`items-center py-3 mt-4 rounded-lg ${danger ? 'bg-gray-200' : 'bg-blue-500'}`}
    >
      <Text className={`font-medium ${danger ? 'text-red-500' : 'text-white'}`}>{label}</Text>
    </TouchableOpacity>
  );

  return (
    <SafeAreaView className='flex-1 bg-gray-50'>
      <View className='flex-row items-center justify-between px-4 py-3 bg-white border-b border-gray-200'>
        <TouchableOpacity onPress={() => navigation.goBack()} className='px-1 py-2'>
          <Text className='font-medium text-blue-500 text-16'>← 返回</Text>
        </TouchableOpacity>
        <Text className='text-lg font-bold text-gray-800'>语音识别</Text>
        <View className='w-14' />
      </View>

      <View className='p-4'>
        <View className='p-4 bg-white rounded-lg'>
          <Text className='text-gray-800'>{usingWhisper ? '当前使用：Whisper 离线识别' : '当前使用：iOS 识别'}</Text>
          {reason && <Text className='mt-1 text-gray-500'>{reason}</Text>}
          <Text className='mt-3 text-gray-500'>Whisper 模型</Text>
          <Text className='mt-1 text-gray-800'>{`约 ${Math.round(TOTAL_MODEL_BYTES / 1e6)} MB`}</Text>
          {canDelete
            ? button('删除模型', handleDelete, true)
            : (
              <>
                {button('下载模型', () => void requestDownload())}
                <Text className='mt-2 text-sm text-gray-500'>仅在 Wi-Fi 下下载</Text>
              </>
            )}
        </View>
        <Text className='mt-3 text-sm text-gray-500'>Whisper 在手机上识别，中英混说的人名和品牌更准；模型没准备好时用 iOS 识别。</Text>
      </View>
    </SafeAreaView>
  );
};

export default SpeechRecognitionScreen;
