import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../types/navigation';

/** Home screen header: the gear opens the Settings page (leaving Home pauses it via focus) */
const Header: React.FC = () => {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();

  return (
    <View className='flex-row items-center justify-end'>
      <TouchableOpacity
        onPress={() => navigation.navigate('Settings')}
        className='items-center justify-center w-10 h-10 mr-4 rounded-full opacity-60'
      >
        <Text className='text-3xl'>⚙️</Text>
      </TouchableOpacity>
    </View>
  );
};

export default Header;
