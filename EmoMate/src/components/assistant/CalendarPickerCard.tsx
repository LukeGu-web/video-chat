import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';

export interface PickerCalendar {
  id: string;
  title: string;
  color?: string;
}

interface CalendarPickerCardProps {
  entity: 'event' | 'reminder';
  calendars: PickerCalendar[];
  onPick: (id: string) => void;
  onCancel: () => void;
}

export const CalendarPickerCard: React.FC<CalendarPickerCardProps> = ({ entity, calendars, onPick, onCancel }) => (
  <View className='absolute z-50 left-4 right-4 top-24'>
    <View className='p-4 mx-4 bg-white rounded-lg shadow-lg'>
      <Text className='mb-2 text-base font-bold text-gray-800'>
        {entity === 'event' ? '兰兰要把它记在哪个日历?' : '兰兰要把它记在哪个提醒列表?'}
      </Text>
      {calendars.map((c) => (
        <TouchableOpacity key={c.id} onPress={() => onPick(c.id)} className='flex-row items-center py-3'>
          <View className='w-3 h-3 mr-3 rounded-full' style={{ backgroundColor: c.color ?? '#9CA3AF' }} />
          <Text className='flex-1 text-gray-800'>{c.title}</Text>
        </TouchableOpacity>
      ))}
      <TouchableOpacity onPress={onCancel} className='items-center pt-3'>
        <Text className='text-gray-500'>取消</Text>
      </TouchableOpacity>
    </View>
  </View>
);

export default CalendarPickerCard;
