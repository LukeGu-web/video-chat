import React, { useState, useEffect } from 'react';
import { View, Text, ImageBackground, Pressable, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  requestCameraAndMicrophonePermissions,
  checkCameraAndMicrophonePermissions,
  PermissionStatus,
} from '../utils';
import { WelcomeScreenNavigationProp } from '../types/navigation';
import { hasRequiredKeys } from '../capabilities/apiKeys';
import { mainUserName } from '../capabilities/people';
import { usePeopleStore } from '../store/peopleStore';

interface Props {
  navigation: WelcomeScreenNavigationProp;
}

const WelcomeScreen: React.FC<Props> = ({ navigation }) => {
  const [permissionStatus, setPermissionStatus] = useState<PermissionStatus>({
    camera: false,
    microphone: false,
    speechRecognition: false,
    allGranted: false,
  });
  const [isCheckingPermissions, setIsCheckingPermissions] = useState(true);
  // The main user's name once known; "Human" until then
  const meName = usePeopleStore((s) => mainUserName(s.people));

  useEffect(() => {
    checkPermissions();
  }, []);

  const checkPermissions = async () => {
    setIsCheckingPermissions(true);
    const status = await checkCameraAndMicrophonePermissions();
    setPermissionStatus(status);
    setIsCheckingPermissions(false);
  };

  const requestPermissions = async () => {
    const status = await requestCameraAndMicrophonePermissions();
    setPermissionStatus(status);

    if (!status.allGranted) {
      Alert.alert(
        '权限需求',
        '请在设置中开启摄像头、麦克风和语音识别权限以便与 AI 对话',
        [{ text: '确定', onPress: () => {} }]
      );
    }
  };

  const handleGetStarted = () => {
    if (permissionStatus.allGranted) {
      if (hasRequiredKeys()) navigation.navigate('Home');
      else navigation.navigate('ApiKeys', { mode: 'setup' });
    } else {
      requestPermissions();
    }
  };

  if (isCheckingPermissions) {
    return (
      <SafeAreaView className='items-center justify-center flex-1 bg-background'>
        <Text className='mb-12 text-lg text-center text-gray-500'>
          正在检查权限...
        </Text>
      </SafeAreaView>
    );
  }

  return (
    <ImageBackground
      source={require('../../assets/welcome-bg.jpeg')}
      className='flex-1'
      resizeMode='cover'
    >
      <SafeAreaView className='items-center justify-center flex-1'>
        <Text className='mb-4 text-4xl font-bold text-center text-primary'>
          Welcome, {meName ?? 'Human'}!
        </Text>
        <Text className='mb-8 text-2xl text-center text-gray-500'>💕</Text>
        <View>
          <Text className='mb-2 text-lg text-left text-gray-500'>
            I’m here to listen, laugh,
          </Text>
          <Text className='mb-2 text-lg text-left text-gray-500'>
            and keep you company.
          </Text>
          <Text className='mb-12 text-lg text-left text-gray-500'>
            So, what’s on your mind today?
          </Text>
        </View>
        {!permissionStatus.allGranted && (
          <View className='items-center p-4 mb-8 bg-white rounded-lg'>
            <Text className='mb-4 text-base text-center text-black'>
              请开启以下权限以便与 AI 对话
            </Text>
            <View className='items-center gap-2'>
              <Text
                className={`text-sm font-medium ${
                  permissionStatus.camera ? 'text-green-600' : 'text-red-600'
                }`}
              >
                摄像头: {permissionStatus.camera ? '已授权' : '未授权'}
              </Text>
              <Text
                className={`text-sm font-medium ${
                  permissionStatus.microphone
                    ? 'text-green-600'
                    : 'text-red-600'
                }`}
              >
                麦克风: {permissionStatus.microphone ? '已授权' : '未授权'}
              </Text>
              <Text
                className={`text-sm font-medium ${
                  permissionStatus.speechRecognition
                    ? 'text-green-600'
                    : 'text-red-600'
                }`}
              >
                语音识别: {permissionStatus.speechRecognition ? '已授权' : '未授权'}
              </Text>
            </View>
          </View>
        )}

        <Pressable
          className='bg-primary px-8 py-4 rounded-lg min-w-[200px]'
          onPress={handleGetStarted}
        >
          <Text className='text-lg font-semibold text-center text-white'>
            {permissionStatus.allGranted ? "Let's chat" : '请求权限'}
          </Text>
        </Pressable>
      </SafeAreaView>
    </ImageBackground>
  );
};

export default WelcomeScreen;
