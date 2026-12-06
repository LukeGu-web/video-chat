/**
 * Observation timeline: every visual moment with its photo, what the character noted
 * and the exchange it was part of, grouped by chat session (newest first).
 */

import React, { useCallback, useMemo } from 'react';
import { Alert, SectionList, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useObservationStore } from '../store/observationStore';
import type { ObservationEntry } from '../capabilities/vision/moments/observationLog';
import ObservationCard from '../components/observations/ObservationCard';
import { ObservationTimelineScreenNavigationProp } from '../types/navigation';

interface Props {
  navigation: ObservationTimelineScreenNavigationProp;
}

function formatSessionTitle(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}月${d.getDate()}日 ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const ObservationTimelineScreen: React.FC<Props> = ({ navigation }) => {
  const entries = useObservationStore((s) => s.entries);
  const deleteEntry = useObservationStore((s) => s.deleteEntry);
  const deleteAll = useObservationStore((s) => s.deleteAll);

  const sections = useMemo(() => {
    const bySession = new Map<string, ObservationEntry[]>();
    for (const entry of entries) {
      const list = bySession.get(entry.sessionId) ?? [];
      list.push(entry);
      bySession.set(entry.sessionId, list);
    }
    return [...bySession.values()]
      .map((list) => {
        const data = [...list].sort((a, b) => b.createdAt - a.createdAt);
        const first = data[data.length - 1];
        return { key: first.sessionId, title: formatSessionTitle(first.createdAt), newest: data[0].createdAt, data };
      })
      .sort((a, b) => b.newest - a.newest);
  }, [entries]);

  const confirmDelete = useCallback(
    (entry: ObservationEntry) => {
      const message = entry.kind === 'event' ? '兰兰也会忘掉这一条。' : '照片也会一起删除。';
      Alert.alert('删除这条记录?', message, [
        { text: '取消', style: 'cancel' },
        { text: '删除', style: 'destructive', onPress: () => deleteEntry(entry.id) },
      ]);
    },
    [deleteEntry]
  );

  const confirmDeleteAll = useCallback(() => {
    Alert.alert('删除全部记录?', '所有照片都会被删除。', [
      { text: '取消', style: 'cancel' },
      { text: '全部删除', style: 'destructive', onPress: deleteAll },
    ]);
  }, [deleteAll]);

  return (
    <SafeAreaView className='flex-1 bg-gray-50'>
      <View className='flex-row items-center justify-between px-4 py-3 bg-white border-b border-gray-200'>
        <TouchableOpacity onPress={() => navigation.goBack()} className='px-1 py-2'>
          <Text className='font-medium text-blue-500 text-16'>← 返回</Text>
        </TouchableOpacity>
        <Text className='text-lg font-bold text-gray-800'>观察记录</Text>
        <TouchableOpacity onPress={confirmDeleteAll} disabled={entries.length === 0} className='px-1 py-2'>
          <Text className={entries.length === 0 ? 'text-gray-300' : 'text-red-500'}>全部删除</Text>
        </TouchableOpacity>
      </View>

      <SectionList
        sections={sections}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{ padding: 16 }}
        ListHeaderComponent={
          <Text className='mb-4 text-xs leading-5 text-gray-500'>
            照片和观察记录只保存在这台手机上,7 天后自动删除。只有你让兰兰看的照片会发送到 Claude;观察记录里的文字(谁在镜头里、表情、物体)会随每次对话发给 Claude,也用于整理记忆。
          </Text>
        }
        renderSectionHeader={({ section }) => (
          <Text className='mt-2 mb-2 text-sm font-bold text-gray-700'>{section.title}</Text>
        )}
        renderItem={({ item }) => <ObservationCard entry={item} onDelete={confirmDelete} />}
        ListEmptyComponent={
          <Text className='mt-16 text-center text-gray-400'>
            还没有观察记录。
          </Text>
        }
        stickySectionHeadersEnabled={false}
      />
    </SafeAreaView>
  );
};

export default ObservationTimelineScreen;
