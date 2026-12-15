import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import type { ActionRecord } from '../../capabilities/assistant/actionLog';

interface UndoToastProps {
  action: ActionRecord | null;
  onUndo: (id: string) => Promise<'undone' | 'undo-failed'> | void;
  onDismiss: () => void;
}

const SHOW_MS = 6000;
const RESULT_MS = 2000;
const UNDONE = '已撤销';
const FAILED = '撤销失败,可能已经在日历里改过了';

export const UndoToast: React.FC<UndoToastProps> = ({ action, onUndo, onDismiss }) => {
  const [result, setResult] = useState<string | null>(null);
  const id = action?.id;

  // A new action restarts the toast
  useEffect(() => {
    setResult(null);
  }, [id]);

  // Auto-dismiss: 6 s for the action, 2 s once a result is shown
  useEffect(() => {
    if (!id) return;
    const timer = setTimeout(onDismiss, result ? RESULT_MS : SHOW_MS);
    return () => clearTimeout(timer);
  }, [id, result, onDismiss]);

  // A draft has its own delete button on the draft card
  if (!action || action.kind === 'draft.create') return null;

  const undo = async () => {
    const outcome = await onUndo(action.id);
    setResult(outcome === 'undone' ? UNDONE : outcome === 'undo-failed' ? FAILED : UNDONE);
  };

  return (
    <View className='absolute z-50 left-4 right-4 bottom-24'>
      <View className='flex-row items-center justify-between p-4 mx-4 bg-gray-800 rounded-lg shadow-lg'>
        <Text className='flex-1 font-medium text-white' numberOfLines={2}>
          {result ?? action.summary}
        </Text>
        {!result && (
          <TouchableOpacity onPress={undo} className='p-1 ml-3'>
            <Text className='font-bold text-blue-300'>撤销</Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
};

export default UndoToast;
