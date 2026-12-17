/**
 * Test panel (debug mode only, rendered by HomeScreen when isDebugMode()).
 * Shows what on-device testing needs at a glance: listening phase, who and what
 * the camera sees, and what happened in the last turn. Draggable and collapsible.
 * Reads its own stores so HomeScreen does not re-render on every update.
 */
import React, { useState } from 'react';
import { Animated, Text, TouchableOpacity, View } from 'react-native';
import { useDebugPanelStore } from '../store/debugPanelStore';
import { usePerceptionDebugStore } from '../store/perceptionDebugStore';
import { useListeningStore } from '../store/listeningStore';
import { faceBoxLabel, objectBoxLabel } from '../capabilities/perception/overlayMath';
import { motionCoordinator } from '../capabilities/motion';
import { useSimpleDraggable } from '../hooks/useSimpleDraggable';
import type { ListeningPhase } from '../capabilities/listen/listeningMachine';
import type { RecognizerKind } from '../capabilities/listen/recognizerSelection';
import type { VRMAMotionName } from '../types/vrm';

const VRMA_MOTION_LABELS: Record<VRMAMotionName, string> = {
  full_pose: '全身照',
  greeting: '问候',
  v_sign: 'V字',
  photo_pose: '拍照',
  spin: '旋转',
  model_pose: '模特',
  crouch: '蹲姿',
  angry: '愤怒',
};

type SectionKey = 'listen' | 'scene' | 'turn' | 'motion';

const Section: React.FC<{
  title: string;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}> = ({ title, open, onToggle, children }) => (
  <View className='mb-1.5'>
    <TouchableOpacity
      onPress={onToggle}
      activeOpacity={0.7}
      className='flex-row items-center justify-between px-2 py-1 bg-gray-800 rounded'
    >
      <Text className='text-xs font-bold text-white'>{title}</Text>
      <Text className='text-xs text-white'>{open ? '▼' : '▶'}</Text>
    </TouchableOpacity>
    {open && <View className='px-2 pt-1'>{children}</View>}
  </View>
);

const Line: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <Text className='font-mono text-xs text-gray-100'>{children}</Text>
);

const dash = (n: number | null) => (n === null ? '—' : String(n));
const yesNo = (b: boolean) => (b ? '是' : '否');

export const TestPanel: React.FC<{
  listeningPhase: ListeningPhase;
  recognizerKind?: RecognizerKind;
  /** Debug: mic capture <-> TTS playback cycles (Whisper audio-session check) */
  onAudioCycleCheck?: () => void;
}> = ({ listeningPhase, recognizerKind, onAudioCycleCheck }) => {
  const isMicMuted = useListeningStore((s) => s.isMicMuted);
  const snapshot = usePerceptionDebugStore((s) => s.snapshot);
  const lastTurn = useDebugPanelStore((s) => s.lastTurn);
  const [open, setOpen] = useState<Record<SectionKey, boolean>>({
    listen: true,
    scene: true,
    turn: true,
    motion: false,
  });
  const toggle = (k: SectionKey) => setOpen((o) => ({ ...o, [k]: !o[k] }));
  const { panHandlers, isDragging, animatedStyle } = useSimpleDraggable({ initialX: 0, initialY: 0 });

  return (
    <Animated.View
      {...panHandlers}
      style={[
        {
          position: 'absolute',
          top: 64,
          right: 12,
          width: 260,
          backgroundColor: 'rgba(0, 0, 0, 0.8)',
          borderRadius: 10,
          padding: 8,
        },
        animatedStyle,
        isDragging && { opacity: 0.9 },
      ]}
    >
      <Section title='监听' open={open.listen} onToggle={() => toggle('listen')}>
        <Line>阶段: {listeningPhase}</Line>
        {recognizerKind && <Line>识别: {recognizerKind}</Line>}
        <Line>麦克风: {isMicMuted ? '已静音' : '开'}</Line>
        {onAudioCycleCheck && (
          <TouchableOpacity onPress={onAudioCycleCheck} className='px-2 py-1 mt-1 bg-amber-700 rounded'>
            <Text className='text-xs text-white'>录音↔播放 ×10</Text>
          </TouchableOpacity>
        )}
      </Section>

      <Section title='画面' open={open.scene} onToggle={() => toggle('scene')}>
        {snapshot ? (
          <>
            <Line>{snapshot.position === 'front' ? '前置' : '后置'}</Line>
            {snapshot.tracks.length === 0 ? (
              <Line>没有人脸</Line>
            ) : (
              snapshot.tracks.map((t) => <Line key={t.trackingId}>{faceBoxLabel(t)}</Line>)
            )}
            <Line>
              物体: {snapshot.objects.length === 0 ? '无' : snapshot.objects.map(objectBoxLabel).join('、')}
            </Line>
          </>
        ) : (
          <Line>没有人脸</Line>
        )}
      </Section>

      <Section title='上一轮' open={open.turn} onToggle={() => toggle('turn')}>
        {lastTurn ? (
          <>
            <Line>照片: {yesNo(lastTurn.withPhoto)}</Line>
            <Line>look: {yesNo(lastTurn.lookCalled)}</Line>
            <Line>耗时: {lastTurn.timing ?? '—'}</Line>
            <Line>
              缓存: 读 {dash(lastTurn.cacheRead)} / 写 {dash(lastTurn.cacheCreation)}
            </Line>
          </>
        ) : (
          <Line>还没有对话</Line>
        )}
      </Section>

      <Section title='动作' open={open.motion} onToggle={() => toggle('motion')}>
        <View className='flex-row flex-wrap gap-1'>
          {(Object.keys(VRMA_MOTION_LABELS) as VRMAMotionName[]).map((name) => (
            <TouchableOpacity
              key={name}
              onPress={() => motionCoordinator.onAIMotion(name)}
              className='px-2 py-1 bg-indigo-700 rounded'
            >
              <Text className='text-xs text-white'>{VRMA_MOTION_LABELS[name]}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </Section>
    </Animated.View>
  );
};
