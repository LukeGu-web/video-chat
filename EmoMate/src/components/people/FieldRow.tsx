import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { FIELD_LABELS, fieldText, type FieldEntry, type FieldKey } from '../../capabilities/people';

interface Props {
  field: FieldKey;
  entry: FieldEntry | undefined;
  /** Shown under the name row */
  aliases?: string[];
  onPress: () => void;
}

export default function FieldRow({ field, entry, aliases, onPress }: Props) {
  const declined = entry?.state === 'declined';
  const text = fieldText(entry?.value);
  const value = declined ? '不想说 🔒' : text || '还不知道';
  const source = declined || !text ? '' : entry?.source === 'user' ? '你改的' : 'AI记的';
  return (
    <TouchableOpacity onPress={onPress} className='flex-row items-center px-4 py-3 bg-white border-b border-gray-100'>
      <Text className='w-20 text-sm text-gray-500'>{FIELD_LABELS[field]}</Text>
      <View className='flex-1'>
        <Text className={text && !declined ? 'text-base text-gray-800' : 'text-base text-gray-400'}>{value}</Text>
        {aliases && aliases.length > 0 ? (
          <Text className='mt-0.5 text-xs text-gray-400'>别名:{aliases.join('、')}</Text>
        ) : null}
      </View>
      <Text className={source === '你改的' ? 'text-xs text-blue-500' : 'text-xs text-gray-400'}>{source}</Text>
    </TouchableOpacity>
  );
}
