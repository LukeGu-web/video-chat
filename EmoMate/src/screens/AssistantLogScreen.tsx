/**
 * Assistant log: default calendar / reminder list at the top, then every change the
 * assistant made (newest first, grouped by day) with undo.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, SectionList, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useActionLogStore } from '../capabilities/assistant/actionLogStore';
import { canUndo, type ActionRecord, type ActionStatus } from '../capabilities/assistant/actionLog';
import { useAssistantSettings } from '../capabilities/assistant/settingsStore';
import { calendarApi } from '../capabilities/assistant/calendar/calendarApi';
import CalendarPickerCard, { type PickerCalendar } from '../components/assistant/CalendarPickerCard';
import { AssistantLogScreenNavigationProp } from '../types/navigation';

interface Props {
  navigation: AssistantLogScreenNavigationProp;
}

type Entity = 'event' | 'reminder';

const pad = (n: number) => String(n).padStart(2, '0');
const formatDay = (ms: number) => {
  const d = new Date(ms);
  return `${d.getMonth() + 1}月${d.getDate()}日`;
};
const formatTime = (ms: number) => {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const STATUS_LABEL: Record<ActionStatus, string> = {
  done: '已完成',
  undone: '已撤销',
  'undo-failed': '撤销失败',
};

const AssistantLogScreen: React.FC<Props> = ({ navigation }) => {
  const records = useActionLogStore((s) => s.records);
  const undo = useActionLogStore((s) => s.undo);
  const eventCalendarId = useAssistantSettings((s) => s.eventCalendarId);
  const reminderListId = useAssistantSettings((s) => s.reminderListId);
  const setEventCalendar = useAssistantSettings((s) => s.setEventCalendar);
  const setReminderList = useAssistantSettings((s) => s.setReminderList);

  const [lists, setLists] = useState<Record<Entity, PickerCalendar[]>>({ event: [], reminder: [] });
  const [picking, setPicking] = useState<Entity | null>(null);

  // Reads titles only when access is already granted; never prompts
  const loadList = useCallback(async (entity: Entity) => {
    try {
      const calendars = await calendarApi.writableCalendars(entity);
      setLists((prev) => ({ ...prev, [entity]: calendars }));
    } catch {
      // Read failed: the row shows the placeholder
    }
  }, []);

  useEffect(() => {
    void (async () => {
      for (const entity of ['event', 'reminder'] as const) {
        if (await calendarApi.hasAccess(entity)) await loadList(entity);
      }
    })();
  }, [loadList]);

  const openPicker = useCallback(
    async (entity: Entity) => {
      if (!(await calendarApi.ensureAccess(entity))) {
        Alert.alert(
          entity === 'event' ? '没有日历权限' : '没有提醒事项权限',
          `请在 设置 > Yume > ${entity === 'event' ? '日历' : '提醒事项'} 里允许访问。`
        );
        return;
      }
      await loadList(entity);
      setPicking(entity);
    },
    [loadList]
  );

  const titleOf = (entity: Entity, id: string | null) =>
    (id && lists[entity].find((c) => c.id === id)?.title) || '未选';

  const sections = useMemo(() => {
    const byDay = new Map<string, ActionRecord[]>();
    for (const r of [...records].sort((a, b) => b.at - a.at)) {
      const key = formatDay(r.at);
      byDay.set(key, [...(byDay.get(key) ?? []), r]);
    }
    return [...byDay.entries()].map(([title, data]) => ({ title, data }));
  }, [records]);

  const confirmUndo = useCallback(
    (r: ActionRecord) => {
      Alert.alert('撤销这条?', r.summary, [
        { text: '取消', style: 'cancel' },
        {
          text: '撤销',
          style: 'destructive',
          onPress: async () => {
            const result = await undo(r.id);
            if (result === 'undo-failed') {
              Alert.alert(
                '撤销失败',
                r.kind === 'draft.create' ? '没能删掉这份草稿,可以到 Gmail 里手动处理。' : '没能撤销这一条,可以到日历里手动处理。'
              );
            }
          },
        },
      ]);
    },
    [undo]
  );

  const onPick = (id: string) => {
    if (picking === 'event') setEventCalendar(id);
    else if (picking === 'reminder') setReminderList(id);
    setPicking(null);
  };

  const defaultRow = (label: string, entity: Entity, id: string | null) => (
    <TouchableOpacity
      onPress={() => void openPicker(entity)}
      className='flex-row items-center justify-between px-4 py-3 bg-white border-b border-gray-100'
    >
      <Text className='text-gray-800'>{label}</Text>
      <Text className='text-gray-500'>{titleOf(entity, id)}</Text>
    </TouchableOpacity>
  );

  return (
    <SafeAreaView className='flex-1 bg-gray-50'>
      <View className='flex-row items-center justify-between px-4 py-3 bg-white border-b border-gray-200'>
        <TouchableOpacity onPress={() => navigation.goBack()} className='px-1 py-2'>
          <Text className='font-medium text-blue-500 text-16'>← 返回</Text>
        </TouchableOpacity>
        <Text className='text-lg font-bold text-gray-800'>助手记录</Text>
        <View className='w-14' />
      </View>

      <SectionList
        sections={sections}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{ padding: 16 }}
        ListHeaderComponent={
          <View className='mb-4 overflow-hidden rounded-lg'>
            {defaultRow('默认日历', 'event', eventCalendarId)}
            {defaultRow('默认提醒列表', 'reminder', reminderListId)}
          </View>
        }
        renderSectionHeader={({ section }) => (
          <Text className='mt-2 mb-2 text-sm font-bold text-gray-700'>{section.title}</Text>
        )}
        renderItem={({ item }) => (
          <View className='flex-row items-center justify-between p-3 mb-2 bg-white rounded-lg'>
            <Text className='flex-1 mr-2 text-gray-800'>
              {`${formatTime(item.at)} · ${item.summary} · ${STATUS_LABEL[item.status]}`}
            </Text>
            {canUndo(item) && (
              <TouchableOpacity onPress={() => confirmUndo(item)} className='px-2 py-1'>
                <Text className='text-red-500'>撤销</Text>
              </TouchableOpacity>
            )}
          </View>
        )}
        ListEmptyComponent={<Text className='mt-16 text-center text-gray-400'>兰兰还没有替你改过日历或提醒。</Text>}
        stickySectionHeadersEnabled={false}
      />

      {picking && (
        <CalendarPickerCard
          entity={picking}
          calendars={lists[picking]}
          onPick={onPick}
          onCancel={() => setPicking(null)}
        />
      )}
    </SafeAreaView>
  );
};

export default AssistantLogScreen;
