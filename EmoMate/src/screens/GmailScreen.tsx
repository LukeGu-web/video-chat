/**
 * Gmail settings: sign in / out of Gmail. The assistant can read mail and save drafts only.
 */

import React, { useCallback, useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useGmailAuth } from '../capabilities/assistant/gmail/gmailAuth';
import { GmailScreenNavigationProp } from '../types/navigation';

interface Props {
  navigation: GmailScreenNavigationProp;
}

const GmailScreen: React.FC<Props> = ({ navigation }) => {
  const status = useGmailAuth((s) => s.status);
  const email = useGmailAuth((s) => s.email);
  const signIn = useGmailAuth((s) => s.signIn);
  const signOut = useGmailAuth((s) => s.signOut);

  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const handleSignIn = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      const result = await signIn();
      if (result === 'failed') setFailed(true);
    } finally {
      setBusy(false);
    }
  }, [busy, signIn]);

  const handleSignOut = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      await signOut();
    } finally {
      setBusy(false);
    }
  }, [busy, signOut]);

  const button = (label: string, onPress: () => void, danger = false) => (
    <TouchableOpacity
      onPress={onPress}
      disabled={busy}
      className={`items-center py-3 mt-4 rounded-lg ${danger ? 'bg-gray-200' : 'bg-blue-500'} ${busy ? 'opacity-50' : ''}`}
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
        <Text className='text-lg font-bold text-gray-800'>Gmail</Text>
        <View className='w-14' />
      </View>

      <View className='p-4'>
        <View className='p-4 bg-white rounded-lg'>
          {status === 'signedIn' && (
            <>
              <Text className='text-gray-500'>已登录</Text>
              <Text className='mt-1 text-gray-800'>{email}</Text>
              {button('退出登录', () => void handleSignOut(), true)}
            </>
          )}
          {status === 'expired' && (
            <>
              <Text className='text-gray-800'>Gmail 需要重新登录</Text>
              {email ? <Text className='mt-1 text-gray-500'>{email}</Text> : null}
              {button('重新登录', () => void handleSignIn())}
            </>
          )}
          {status === 'signedOut' && (
            <>
              <Text className='text-gray-500'>未登录</Text>
              {button('登录 Gmail', () => void handleSignIn())}
            </>
          )}
          {failed && <Text className='mt-3 text-red-500'>登录没有成功,再试一次</Text>}
        </View>
        <Text className='mt-3 text-sm text-gray-500'>兰兰只能读邮件和存草稿,发送要你在 Gmail 里自己点。</Text>
      </View>
    </SafeAreaView>
  );
};

export default GmailScreen;
