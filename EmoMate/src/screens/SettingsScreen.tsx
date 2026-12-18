/**
 * Settings page: a stack screen (not a modal) so back from any page opened here returns to it.
 * While it or a page opened from it is showing, the home screen loses focus and pauses
 * listening, camera and proactive talk.
 */
import React from 'react';
import { Alert, ScrollView, Switch, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useListeningStore } from '../store/listeningStore';
import { resetAllData } from '../capabilities/account';
import { gmailEnabled } from '../capabilities/assistant/gmail/gmailConfig';
import { SettingsScreenNavigationProp } from '../types/navigation';

interface Props {
  navigation: SettingsScreenNavigationProp;
}

interface Row {
  id: string;
  label: string;
  icon: string;
  onPress: () => void;
  /** When defined, the row shows a switch instead of a chevron */
  value?: boolean;
  /** Destructive action: red label, no chevron */
  danger?: boolean;
}

interface Section {
  title: string;
  rows: Row[];
}

const SettingsScreen: React.FC<Props> = ({ navigation }) => {
  const isMicMuted = useListeningStore((state) => state.isMicMuted);
  const toggleMicMuted = useListeningStore((state) => state.toggleMicMuted);

  const confirmReset = () => {
    Alert.alert(
      '重置账户',
      '会清空所有聊天记录、记忆、人物和头像、观察记录，回到第一次使用的状态。API key 会保留。此操作无法撤销。',
      [
        { text: '取消', style: 'cancel' },
        {
          text: '重置',
          style: 'destructive',
          onPress: () => {
            void resetAllData().then(() => {
              // No production-safe JS reload without a native dependency: leave the screens that hold old data
              navigation.reset({ index: 0, routes: [{ name: 'Welcome' }] });
            });
          },
        },
      ]
    );
  };

  const sections: Section[] = [
    {
      title: '记录',
      rows: [
        { id: 'chatHistory', label: '聊天记录', icon: '💬', onPress: () => navigation.navigate('ChatHistory') },
        {
          id: 'observations',
          label: '观察记录',
          icon: '📸',
          onPress: () => navigation.navigate('ObservationTimeline'),
        },
        { id: 'assistantLog', label: '助手记录', icon: '📋', onPress: () => navigation.navigate('AssistantLog') },
      ],
    },
    {
      title: '人物',
      rows: [{ id: 'people', label: '人物', icon: '👥', onPress: () => navigation.navigate('People') }],
    },
    {
      title: '配置',
      rows: [
        ...(gmailEnabled()
          ? [{ id: 'gmail', label: 'Gmail', icon: '✉️', onPress: () => navigation.navigate('Gmail') }]
          : []),
        {
          id: 'apiKeys',
          label: 'API Key',
          icon: '🔑',
          onPress: () => navigation.navigate('ApiKeys', { mode: 'edit' }),
        },
      ],
    },
    {
      title: '通用',
      rows: [
        { id: 'micMute', label: '麦克风静音', icon: '🔇', value: isMicMuted, onPress: toggleMicMuted },
        {
          id: 'speechRecognition',
          label: '语音识别',
          icon: '🎙️',
          onPress: () => navigation.navigate('SpeechRecognition'),
        },
        { id: 'resetAccount', label: '重置账户', icon: '🗑️', danger: true, onPress: confirmReset },
      ],
    },
  ];

  return (
    <SafeAreaView className='flex-1 bg-gray-50'>
      <View className='flex-row items-center justify-between px-4 py-3 bg-white border-b border-gray-200'>
        <TouchableOpacity onPress={() => navigation.goBack()} className='px-1 py-2'>
          <Text className='font-medium text-blue-500 text-16'>← 返回</Text>
        </TouchableOpacity>
        <Text className='text-lg font-bold text-gray-800'>设置</Text>
        <View className='w-14' />
      </View>

      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
        {sections.map((section) => (
          <View key={section.title} className='mb-5'>
            <Text className='mb-2 ml-2 text-sm text-gray-500'>{section.title}</Text>
            <View className='overflow-hidden bg-white rounded-2xl'>
              {section.rows.map((row, index) => (
                <TouchableOpacity
                  key={row.id}
                  className='flex-row items-center px-4 py-3 active:bg-gray-50'
                  // The whole switch row toggles too (as in the old menu); a tap on the
                  // native Switch is taken by the Switch, so it does not fire twice
                  onPress={row.onPress}
                  style={{ borderTopWidth: index > 0 ? 1 : 0, borderTopColor: '#f3f4f6' }}
                >
                  <View className='items-center justify-center w-10 h-10 mr-3 bg-gray-100 rounded-xl'>
                    <Text className='text-xl'>{row.icon}</Text>
                  </View>
                  <Text
                    className={`flex-1 text-base font-medium ${row.danger ? 'text-red-500' : 'text-gray-800'}`}
                  >
                    {row.label}
                  </Text>
                  {row.value !== undefined ? (
                    <Switch value={row.value} onValueChange={row.onPress} />
                  ) : row.danger ? null : (
                    <Text className='text-xl text-gray-400'>›</Text>
                  )}
                </TouchableOpacity>
              ))}
            </View>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
};

export default SettingsScreen;
