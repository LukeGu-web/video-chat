import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import type { DraftCardData } from '../../capabilities/assistant/types';
import { openDraftInGmail } from '../../capabilities/assistant/gmail/openGmail';

interface DraftCardProps {
  draft: DraftCardData | null;
  onOpen: () => void;
  onDelete: (actionId: string) => Promise<'undone' | 'undo-failed'>;
  onClose: () => void;
}

const RESULT_MS = 2000;
const DELETED = '草稿删掉了';
const FAILED = '没删掉,可能已经发出去或删过了';

export const DraftCard: React.FC<DraftCardProps> = ({ draft, onOpen, onDelete, onClose }) => {
  const [result, setResult] = useState<'undone' | 'undo-failed' | null>(null);
  const key = draft?.actionId;
  const deleting = useRef(false);
  const currentKey = useRef(key);
  currentKey.current = key;

  // A new draft replaces the card and clears the last result
  useEffect(() => {
    setResult(null);
    deleting.current = false;
  }, [key]);

  // After a successful delete the card closes by itself
  useEffect(() => {
    if (result !== 'undone') return;
    const timer = setTimeout(onClose, RESULT_MS);
    return () => clearTimeout(timer);
  }, [result, onClose]);

  if (!draft) return null;

  const open = () => {
    openDraftInGmail({ threadId: draft.threadId, messageId: draft.messageId }).catch((e) =>
      console.warn('[DraftCard] open Gmail failed', e)
    );
    onOpen();
  };
  const remove = async () => {
    // Ignore taps while a delete is in flight
    if (deleting.current) return;
    deleting.current = true;
    const id = draft.actionId;
    const outcome = await onDelete(id);
    deleting.current = false;
    // Ignore a result that arrives after a newer draft replaced this card
    if (currentKey.current === id) setResult(outcome);
  };

  return (
    <View className='absolute z-50 left-4 right-4 top-24'>
      <View className='p-4 mx-4 bg-white rounded-lg shadow-lg'>
        <View className='flex-row items-start justify-between'>
          <View className='flex-1'>
            {draft.private ? (
              <Text className='text-base font-bold text-gray-800'>草稿已存好</Text>
            ) : (
              <>
                <Text className='text-sm text-gray-500' numberOfLines={1}>{`给 ${draft.to.join('、')}`}</Text>
                <Text className='mt-1 text-base font-bold text-gray-800' numberOfLines={1}>{draft.subject}</Text>
                <Text className='mt-1 text-gray-700' numberOfLines={3}>{draft.preview}</Text>
              </>
            )}
          </View>
          <TouchableOpacity onPress={onClose} className='px-2 ml-2'>
            <Text className='text-xl text-gray-500'>×</Text>
          </TouchableOpacity>
        </View>
        {result ? (
          <Text className='mt-3 text-gray-800'>{result === 'undone' ? DELETED : FAILED}</Text>
        ) : (
          <View className='flex-row justify-between mt-3'>
            <TouchableOpacity onPress={open} className='py-2'>
              <Text className='font-bold text-blue-500'>在 Gmail 中打开</Text>
            </TouchableOpacity>
            {!draft.private && (
              <TouchableOpacity onPress={() => void remove()} className='py-2'>
                <Text className='text-red-500'>删掉草稿</Text>
              </TouchableOpacity>
            )}
          </View>
        )}
      </View>
    </View>
  );
};

export default DraftCard;
