import React, { useState } from 'react';
import { View, Text, TouchableOpacity, Modal, Pressable, Switch, Alert } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../types/navigation';
import { useListeningStore } from '../store/listeningStore';
import { resetAllData } from '../capabilities/account';
import { gmailEnabled } from '../capabilities/assistant/gmail/gmailConfig';

interface MenuOption {
  id: string;
  label: string;
  onPress: () => void;
  icon: string;
  /** When defined, the row shows a switch instead of a chevron */
  value?: boolean;
}

interface HeaderProps {
  /** true when the settings menu opens; false only when the user closes it on the home screen.
   *  Opening a page from the menu reports nothing: the home screen loses focus instead */
  onMenuOpenChange?: (open: boolean) => void;
}

const Header: React.FC<HeaderProps> = ({ onMenuOpenChange }) => {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [isModalVisible, setIsModalVisible] = useState(false);
  const isMicMuted = useListeningStore((state) => state.isMicMuted);
  const toggleMicMuted = useListeningStore((state) => state.toggleMicMuted);

  const confirmReset = () => {
    setIsModalVisible(false);
    Alert.alert(
      '重置账户',
      '会清空所有聊天记录、记忆、人物和头像、观察记录，回到第一次使用的状态。API key 会保留。此操作无法撤销。',
      [
        { text: '取消', style: 'cancel', onPress: () => onMenuOpenChange?.(false) },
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

  const menuOptions: MenuOption[] = [
    {
      id: 'chatHistory',
      label: '聊天记录',
      icon: '💬',
      onPress: () => {
        setIsModalVisible(false);
        navigation.navigate('ChatHistory');
      },
    },
    {
      id: 'observations',
      label: '观察记录',
      icon: '📸',
      onPress: () => {
        setIsModalVisible(false);
        navigation.navigate('ObservationTimeline');
      },
    },
    {
      id: 'assistantLog',
      label: '助手记录',
      icon: '📋',
      onPress: () => {
        setIsModalVisible(false);
        navigation.navigate('AssistantLog');
      },
    },
    ...(gmailEnabled()
      ? [
          {
            id: 'gmail',
            label: 'Gmail',
            icon: '✉️',
            onPress: () => {
              setIsModalVisible(false);
              navigation.navigate('Gmail');
            },
          },
        ]
      : []),
    {
      id: 'people',
      label: '人物',
      icon: '👥',
      onPress: () => {
        setIsModalVisible(false);
        navigation.navigate('People');
      },
    },
    {
      id: 'speechRecognition',
      label: '语音识别',
      icon: '🎙️',
      onPress: () => {
        setIsModalVisible(false);
        navigation.navigate('SpeechRecognition');
      },
    },
    {
      id: 'apiKeys',
      label: 'API Key',
      icon: '🔑',
      onPress: () => {
        setIsModalVisible(false);
        navigation.navigate('ApiKeys', { mode: 'edit' });
      },
    },
    {
      id: 'resetAccount',
      label: '重置账户',
      icon: '🗑️',
      onPress: confirmReset,
    },
    {
      id: 'micMute',
      label: '麦克风静音',
      icon: '🔇',
      value: isMicMuted,
      // Toggle in place; keep the modal open
      onPress: toggleMicMuted,
    },
  ];

  const handleSettingsPress = () => {
    setIsModalVisible(true);
    onMenuOpenChange?.(true);
  };

  const hideModal = () => {
    setIsModalVisible(false);
    onMenuOpenChange?.(false);
  };

  return (
    <>
      <View className='flex-row items-center justify-end'>
        {/* Settings button */}
        <TouchableOpacity
          onPress={handleSettingsPress}
          className='items-center justify-center w-10 h-10 mr-4 rounded-full opacity-60'
        >
          <Text className='text-3xl'>⚙️</Text>
        </TouchableOpacity>
      </View>

      {/* Full-screen settings modal */}
      <Modal
        visible={isModalVisible}
        transparent={true}
        animationType='fade'
        onRequestClose={hideModal}
      >
        <Pressable
          className='items-center justify-center flex-1'
          onPress={hideModal}
          style={{ backgroundColor: 'rgba(0, 0, 0, 0.5)' }}
        >
          <View
            className='bg-white rounded-3xl w-[85%] max-w-[400px] overflow-hidden'
            style={{
              shadowColor: '#000',
              shadowOffset: { width: 0, height: 10 },
              shadowOpacity: 0.3,
              shadowRadius: 20,
              elevation: 10,
            }}
            onStartShouldSetResponder={() => true}
          >
            {/* Modal header */}
            <View className='items-center pt-6 pb-4 border-b border-gray-100'>
              <Text className='text-2xl font-bold text-gray-800'>设置</Text>
            </View>

            {/* Menu list */}
            <View className='py-2'>
              {menuOptions.map((option, index) => (
                <TouchableOpacity
                  key={option.id}
                  className='flex-row items-center px-6 py-4 active:bg-gray-50'
                  onPress={option.onPress}
                  style={{
                    borderTopWidth: index > 0 ? 1 : 0,
                    borderTopColor: '#f3f4f6',
                  }}
                >
                  <View className='items-center justify-center w-12 h-12 mr-4 bg-gray-100 rounded-2xl'>
                    <Text className='text-2xl'>{option.icon}</Text>
                  </View>
                  <Text className='flex-1 text-lg font-medium text-gray-800'>
                    {option.label}
                  </Text>
                  {option.value !== undefined ? (
                    <Switch value={option.value} onValueChange={option.onPress} />
                  ) : (
                    <Text className='text-xl text-gray-400'>›</Text>
                  )}
                </TouchableOpacity>
              ))}
            </View>

            {/* Close button */}
            <View className='px-6 py-4 border-t border-gray-100'>
              <TouchableOpacity
                className='items-center justify-center py-3 bg-gray-100 rounded-2xl active:bg-gray-200'
                onPress={hideModal}
              >
                <Text className='text-base font-semibold text-gray-700'>
                  关闭
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </Pressable>
      </Modal>
    </>
  );
};

export default Header;
