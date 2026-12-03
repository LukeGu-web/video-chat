/**
 * People: the main user first, then the people around them. Tap a row to see and correct details.
 */
import React, { useCallback, useMemo } from 'react';
import { Alert, FlatList, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { usePeopleStore } from '../store/peopleStore';
import { displayName, fieldText, ME_ID, type Person } from '../capabilities/people';
import PersonAvatar from '../components/people/PersonAvatar';
import { PeopleScreenNavigationProp } from '../types/navigation';

interface Props {
  navigation: PeopleScreenNavigationProp;
}

function subtitle(person: Person): string {
  const keys = person.isMe ? (['occupation', 'maritalStatus'] as const) : (['relation'] as const);
  return keys
    .map((k) => (person.fields[k]?.state === 'declined' ? '' : fieldText(person.fields[k]?.value)))
    .filter(Boolean)
    .join(' · ');
}

const PeopleScreen: React.FC<Props> = ({ navigation }) => {
  const people = usePeopleStore((s) => s.people);
  const photos = usePeopleStore((s) => s.photos);
  const addPersonByUser = usePeopleStore((s) => s.addPersonByUser);

  const me = people.find((p) => p.id === ME_ID);
  const others = useMemo(
    () => people.filter((p) => !p.isMe).sort((a, b) => b.updatedAt - a.updatedAt),
    [people]
  );

  const addPerson = useCallback(() => {
    Alert.prompt('添加人物', '称呼', (name) => {
      if (!name?.trim()) return;
      Alert.prompt('和你的关系', '比如:妹妹、同事', (relation) => {
        const id = addPersonByUser(name, relation ?? '');
        navigation.navigate('PersonDetail', { personId: id });
      });
    });
  }, [addPersonByUser, navigation]);

  const renderRow = (person: Person) => {
    const sub = subtitle(person);
    return (
      <TouchableOpacity
        key={person.id}
        onPress={() => navigation.navigate('PersonDetail', { personId: person.id })}
        className='flex-row items-center px-4 py-3 bg-white border-b border-gray-100'
      >
        <PersonAvatar photos={photos.filter((ph) => ph.personId === person.id)} />
        <View className='flex-1 ml-3'>
          <Text className='text-base text-gray-800'>
            {person.isMe ? `我 · ${displayName(person) === '未命名' ? '还不知道称呼' : displayName(person)}` : displayName(person)}
          </Text>
          {sub ? <Text className='mt-0.5 text-sm text-gray-500'>{sub}</Text> : null}
        </View>
        <Text className='text-gray-300'>›</Text>
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView className='flex-1 bg-gray-50'>
      <View className='flex-row items-center justify-between px-4 py-3 bg-white border-b border-gray-200'>
        <TouchableOpacity onPress={() => navigation.goBack()} className='px-1 py-2'>
          <Text className='font-medium text-blue-500 text-16'>← 返回</Text>
        </TouchableOpacity>
        <Text className='text-lg font-bold text-gray-800'>人物</Text>
        <View className='w-12' />
      </View>

      <FlatList
        data={others}
        keyExtractor={(p) => p.id}
        ListHeaderComponent={
          <View>
            <Text className='px-4 pt-4 pb-2 text-xs leading-5 text-gray-500'>
              兰兰在聊天中慢慢记下的信息,只保存在这台手机上。点进去可以修改;你改过的内容她不会再改。
            </Text>
            {me ? renderRow(me) : null}
            <Text className='px-4 pt-5 pb-2 text-sm text-gray-500'>相关的人 ({others.length})</Text>
          </View>
        }
        renderItem={({ item }) => renderRow(item)}
        ListFooterComponent={
          <TouchableOpacity onPress={addPerson} className='items-center py-4'>
            <Text className='text-blue-500'>＋ 添加</Text>
          </TouchableOpacity>
        }
      />
    </SafeAreaView>
  );
};

export default PeopleScreen;
