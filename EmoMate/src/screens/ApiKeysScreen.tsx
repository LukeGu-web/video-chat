import React, { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  clearApiKeys,
  getClaudeApiKey,
  getFishAudioApiKey,
  maskKey,
  setApiKeys,
  validateClaudeKey,
  validateFishKey,
} from '../capabilities/apiKeys';
import type { KeyValidationResult } from '../capabilities/apiKeys';
import type { ApiKeysScreenProps } from '../types/navigation';

const ApiKeysScreen: React.FC<ApiKeysScreenProps> = ({ navigation, route }) => {
  const isSetup = route.params.mode === 'setup';
  const [claudeInput, setClaudeInput] = useState('');
  const [fishInput, setFishInput] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const savingRef = useRef(false);

  const claude = claudeInput.trim();
  const fish = fishInput.trim();
  const canSave = isSetup ? !!claude && !!fish : !!claude || !!fish;

  const handleSave = async () => {
    if (savingRef.current || !canSave) return;
    savingRef.current = true;
    setIsSaving(true);
    setError(null);

    try {
      const [claudeResult, fishResult] = await Promise.all([
        claude ? validateClaudeKey(claude) : Promise.resolve(null),
        fish ? validateFishKey(fish) : Promise.resolve(null),
      ]);

      const invalid: string[] = [];
      if (claudeResult?.status === 'invalid') invalid.push('Claude API Key');
      if (fishResult?.status === 'invalid') invalid.push('Fish Audio API Key');
      if (invalid.length > 0) {
        setError(`${invalid.join('、')} 无效,请检查后重新输入`);
        return;
      }

      const unverified = [claudeResult, fishResult].find(
        (r): r is Extract<KeyValidationResult, { status: 'unverified' }> =>
          r?.status === 'unverified'
      );
      if (unverified) {
        setError(unverified.message);
        return;
      }

      await setApiKeys({
        ...(claude ? { claude } : {}),
        ...(fish ? { fish } : {}),
      });

      if (fishResult?.status === 'valid' && fishResult.warning) {
        Alert.alert('提示', fishResult.warning);
      }

      if (isSetup) navigation.replace('Home');
      else navigation.goBack();
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  };

  const handleClear = () => {
    Alert.alert('清除所有 Key', '清除后需要重新填写才能继续使用。', [
      { text: '取消', style: 'cancel' },
      {
        text: '清除',
        style: 'destructive',
        onPress: async () => {
          await clearApiKeys();
          navigation.reset({
            index: 0,
            routes: [{ name: 'ApiKeys', params: { mode: 'setup' } }],
          });
        },
      },
    ]);
  };

  const claudePlaceholder = isSetup
    ? 'sk-ant-...'
    : maskKey(getClaudeApiKey()) || 'sk-ant-...';
  const fishPlaceholder = isSetup
    ? '粘贴你的 Fish Audio API Key'
    : maskKey(getFishAudioApiKey()) || '粘贴你的 Fish Audio API Key';
  const saveDisabled = !canSave || isSaving;

  return (
    <SafeAreaView className='flex-1 bg-background'>
      <KeyboardAvoidingView
        className='flex-1'
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerClassName='p-6'
          keyboardShouldPersistTaps='handled'
        >
          {!isSetup && (
            <Pressable
              testID='back-button'
              className='self-start mb-4'
              onPress={() => navigation.goBack()}
            >
              <Text className='text-base text-primary'>← 返回</Text>
            </Pressable>
          )}
          <Text className='mb-2 text-2xl font-bold text-gray-800'>
            {isSetup ? '设置 API Key' : 'API Key'}
          </Text>
          <Text className='mb-6 text-sm text-gray-500'>
            {isSetup
              ? '兰兰需要你自己的 Claude 和 Fish Audio API Key 才能工作。Key 只保存在这台手机的钥匙串里,只会发送给对应的服务商,产生的费用由你自己的账号承担。'
              : '留空表示保持不变。Key 只保存在这台手机的钥匙串里。'}
          </Text>

          <Text className='mb-1 text-base font-medium text-gray-700'>
            Claude API Key
          </Text>
          <TextInput
            testID='claude-key-input'
            className='px-4 py-3 mb-1 bg-white border border-gray-200 rounded-lg'
            value={claudeInput}
            onChangeText={setClaudeInput}
            placeholder={claudePlaceholder}
            secureTextEntry
            autoCapitalize='none'
            autoCorrect={false}
          />
          <Text className='mb-5 text-xs text-gray-400'>
            在 console.anthropic.com 获取
          </Text>

          <Text className='mb-1 text-base font-medium text-gray-700'>
            Fish Audio API Key
          </Text>
          <TextInput
            testID='fish-key-input'
            className='px-4 py-3 mb-1 bg-white border border-gray-200 rounded-lg'
            value={fishInput}
            onChangeText={setFishInput}
            placeholder={fishPlaceholder}
            secureTextEntry
            autoCapitalize='none'
            autoCorrect={false}
          />
          <Text className='mb-6 text-xs text-gray-400'>
            在 fish.audio 获取
          </Text>

          {error && <Text className='mb-4 text-sm text-red-600'>{error}</Text>}

          <Pressable
            testID='save-button'
            className={`items-center py-4 rounded-lg ${
              saveDisabled ? 'bg-gray-300' : 'bg-primary'
            }`}
            disabled={saveDisabled}
            onPress={handleSave}
          >
            {isSaving ? (
              <ActivityIndicator color='#ffffff' />
            ) : (
              <Text className='text-lg font-semibold text-white'>保存</Text>
            )}
          </Pressable>

          {!isSetup && (
            <Pressable
              testID='clear-keys-button'
              className='items-center py-3 mt-6'
              onPress={handleClear}
            >
              <Text className='text-base text-red-600'>清除所有 Key</Text>
            </Pressable>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

export default ApiKeysScreen;
