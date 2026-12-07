/**
 * One person: photos, fields (tap to edit, clear or mark as private), notes, delete and merge.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActionSheetIOS, Alert, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { RouteProp } from '@react-navigation/native';
import { usePeopleStore } from '../store/peopleStore';
import {
  displayName,
  FIELD_LABELS,
  fieldsFor,
  fieldText,
  LIST_FIELDS,
  ME_ID,
  ALBUM_FULL_MESSAGE,
  albumPickLimit,
  runMainAvatarCheckOnce,
  type FieldKey,
} from '../capabilities/people';
import { syncGallery } from '../capabilities/people/recognition/gallerySync';
import { addAlbumPhoto } from '../capabilities/people/albumPicker';
import FieldRow from '../components/people/FieldRow';
import PhotoStrip from '../components/people/PhotoStrip';
import { PersonDetailScreenNavigationProp, RootStackParamList } from '../types/navigation';

interface Props {
  navigation: PersonDetailScreenNavigationProp;
  route: RouteProp<RootStackParamList, 'PersonDetail'>;
}

function formatDate(ms: number): string {
  const d = new Date(ms);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

const PersonDetailScreen: React.FC<Props> = ({ navigation, route }) => {
  const { personId } = route.params;
  const person = usePeopleStore((s) => s.people.find((p) => p.id === personId));
  const people = usePeopleStore((s) => s.people);
  const allNotes = usePeopleStore((s) => s.notes);
  const allPhotos = usePeopleStore((s) => s.photos);
  // Filter outside the selector: a new array from a selector would re-render forever
  const notes = useMemo(() => allNotes.filter((n) => n.personId === personId), [allNotes, personId]);
  const photos = useMemo(() => allPhotos.filter((p) => p.personId === personId), [allPhotos, personId]);
  const store = usePeopleStore.getState;
  const [adding, setAdding] = useState(false);
  const [flagged, setFlagged] = useState<string[]>([]);

  // Main user: flag old avatars that look unlike the rest (runs once the face data exists)
  useEffect(() => {
    if (personId !== ME_ID) return;
    let active = true;
    setFlagged(runMainAvatarCheckOnce().flagged);
    // Embeddings may still be missing: check again once the sync has caught up
    void syncGallery().then(() => {
      if (active) setFlagged(runMainAvatarCheckOnce().flagged);
    });
    return () => {
      active = false;
    };
  }, [personId, allPhotos]);

  const addFromAlbum = useCallback(async () => {
    if (albumPickLimit(photos.length) === 0) {
      Alert.alert(ALBUM_FULL_MESSAGE);
      return;
    }
    setAdding(true);
    try {
      const message = await addAlbumPhoto(personId);
      if (message) Alert.alert(message);
    } catch (error) {
      console.warn('[PersonDetail] Adding library photos failed', error);
      Alert.alert('添加失败,请再试一次');
    } finally {
      setAdding(false);
    }
  }, [personId, photos.length]);

  const removeAlias = useCallback(
    (aliases: string[]) =>
      ActionSheetIOS.showActionSheetWithOptions(
        { title: '删除哪个别名?', options: [...aliases, '取消'], destructiveButtonIndex: aliases.map((_, i) => i), cancelButtonIndex: aliases.length },
        (index) => {
          const alias = aliases[index];
          if (alias) store().removeAlias(personId, alias);
        }
      ),
    [personId, store]
  );

  const editField = useCallback(
    (field: FieldKey) => {
      if (!person) return;
      const current = fieldText(person.fields[field]?.value);
      const isList = LIST_FIELDS.includes(field);
      Alert.alert(FIELD_LABELS[field], current || undefined, [
        {
          text: '修改',
          onPress: () =>
            Alert.prompt(
              FIELD_LABELS[field],
              isList ? '多项用逗号分隔' : undefined,
              (text) => {
                const value = isList
                  ? (text ?? '').split(/[,，、]/).map((t) => t.trim()).filter(Boolean)
                  : (text ?? '').trim();
                store().setFieldByUser(personId, field, value);
              },
              'plain-text',
              current
            ),
        },
        ...(field === 'name' && person.aliases.length > 0
          ? [{ text: '删除别名', onPress: () => removeAlias(person.aliases) }]
          : []),
        { text: '清空', onPress: () => store().setFieldByUser(personId, field, null) },
        { text: '不想说', onPress: () => store().declineField(personId, field) },
        { text: '取消', style: 'cancel' },
      ]);
    },
    [person, personId, store, removeAlias]
  );

  const addNote = useCallback(() => {
    Alert.prompt('添加笔记', undefined, (text) => store().addNoteByUser(personId, text ?? ''));
  }, [personId, store]);

  const deleteNote = useCallback(
    (id: number) =>
      Alert.alert('删除这条笔记?', undefined, [
        { text: '取消', style: 'cancel' },
        { text: '删除', style: 'destructive', onPress: () => store().removeNote(id) },
      ]),
    [store]
  );

  const mergeInto = useCallback(() => {
    const targets = people.filter((p) => p.id !== personId && !p.isMe);
    if (targets.length === 0) {
      Alert.alert('没有可以合并的人');
      return;
    }
    ActionSheetIOS.showActionSheetWithOptions(
      { title: '合并到…', options: [...targets.map(displayName), '取消'], cancelButtonIndex: targets.length },
      (index) => {
        const target = targets[index];
        if (!target) return;
        Alert.alert(`合并到 ${displayName(target)}?`, '笔记和照片会合并,这个称呼变成别名。', [
          { text: '取消', style: 'cancel' },
          {
            text: '合并',
            onPress: () => {
              store().mergeInto(personId, target.id);
              navigation.replace('PersonDetail', { personId: target.id });
            },
          },
        ]);
      }
    );
  }, [people, personId, navigation, store]);

  const openMenu = useCallback(() => {
    ActionSheetIOS.showActionSheetWithOptions(
      { options: ['合并到…', '删除这个人', '取消'], destructiveButtonIndex: 1, cancelButtonIndex: 2 },
      (index) => {
        if (index === 0) mergeInto();
        if (index === 1) {
          Alert.alert('删除这个人?', '照片和笔记会一起删除。', [
            { text: '取消', style: 'cancel' },
            {
              text: '删除',
              style: 'destructive',
              onPress: () => {
                navigation.goBack();
                store().removePerson(personId);
              },
            },
          ]);
        }
      }
    );
  }, [mergeInto, navigation, personId, store]);

  if (!person) {
    return (
      <SafeAreaView className='items-center justify-center flex-1 bg-gray-50'>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Text className='text-blue-500'>这个人已经不在了,返回</Text>
        </TouchableOpacity>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView className='flex-1 bg-gray-50'>
      <View className='flex-row items-center justify-between px-4 py-3 bg-white border-b border-gray-200'>
        <TouchableOpacity onPress={() => navigation.goBack()} className='px-1 py-2'>
          <Text className='font-medium text-blue-500 text-16'>← 返回</Text>
        </TouchableOpacity>
        <Text className='text-lg font-bold text-gray-800'>{person.isMe ? '我' : displayName(person)}</Text>
        {personId === ME_ID ? (
          <View className='w-12' />
        ) : (
          <TouchableOpacity onPress={openMenu} className='px-2 py-2'>
            <Text className='text-xl text-gray-600'>⋯</Text>
          </TouchableOpacity>
        )}
      </View>

      <ScrollView>
        {personId === ME_ID && flagged.length > 0 ? (
          <Text className='px-4 pt-3 text-sm text-red-500'>
            这几张头像和你的其他头像不太像,可能存进了别人的脸。确认不是你的话可以删掉。
          </Text>
        ) : null}
        <PhotoStrip
          photos={photos}
          flaggedIds={personId === ME_ID ? flagged : undefined}
          onDelete={(id) => store().removePhoto(id)}
          onAdd={addFromAlbum}
          adding={adding}
        />
        {personId === ME_ID && photos.length === 1 ? (
          <Text className='px-4 text-xs text-gray-400'>主用户至少要保留一张头像,不能删除最后一张。</Text>
        ) : null}

        <Text className='px-4 pt-2 pb-2 text-sm text-gray-500'>基本信息</Text>
        {fieldsFor(person).map((field) => (
          <FieldRow
            key={field}
            field={field}
            entry={person.fields[field]}
            aliases={field === 'name' ? person.aliases : undefined}
            onPress={() => editField(field)}
          />
        ))}

        <Text className='px-4 pt-5 pb-2 text-sm text-gray-500'>笔记</Text>
        {notes.map((note) => (
          <View key={note.id} className='flex-row items-center px-4 py-3 bg-white border-b border-gray-100'>
            <Text className='flex-1 text-base text-gray-800'>• {note.text}</Text>
            <Text className='mx-2 text-xs text-gray-400'>
              {formatDate(note.createdAt)} {note.source === 'user' ? '你' : 'AI'}
            </Text>
            <TouchableOpacity onPress={() => deleteNote(note.id)} hitSlop={8}>
              <Text className='text-gray-400'>✕</Text>
            </TouchableOpacity>
          </View>
        ))}
        <TouchableOpacity onPress={addNote} className='items-center py-4'>
          <Text className='text-blue-500'>＋ 添加笔记</Text>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
};

export default PersonDetailScreen;
