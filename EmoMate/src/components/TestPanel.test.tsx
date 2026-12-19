import React from 'react';
import { render, fireEvent } from '@testing-library/react-native';
import { TestPanel } from './TestPanel';
import { useDebugPanelStore } from '../store/debugPanelStore';
import { usePerceptionDebugStore } from '../store/perceptionDebugStore';
import { faceBoxLabel } from '../capabilities/perception/overlayMath';
import { motionCoordinator } from '../capabilities/motion';

// Spike section pulls in expo-audio, which has no jest mock
jest.mock('../spike/GainSpikeSection', () => ({ GainSpikeSection: () => null }));
jest.mock('../capabilities/motion', () => ({ motionCoordinator: { onAIMotion: jest.fn() } }));
jest.mock('../store/listeningStore', () => ({
  useListeningStore: (sel: (s: { isMicMuted: boolean }) => unknown) => sel({ isMicMuted: false }),
}));

beforeEach(() => {
  useDebugPanelStore.getState().reset();
  usePerceptionDebugStore.getState().set(null);
});

it('shows faces, objects and the last turn', async () => {
  const track = {
    trackingId: 3,
    box: { x: 0, y: 0, width: 0.2, height: 0.2 },
    isMe: true,
    faceLabel: 'f1',
    name: null,
    emotion: 'joy' as const,
  };
  usePerceptionDebugStore.getState().set({ position: 'front', at: 0, tracks: [track], objects: [] });
  const s = useDebugPanelStore.getState();
  s.beginTurn(true);
  s.markLook();
  s.recordCache(1500, 0);
  const { getByText } = await render(<TestPanel listeningPhase='listening' />);
  getByText(faceBoxLabel(track));
  getByText('阶段: listening');
  getByText('look: 是');
  getByText('缓存: 读 1500 / 写 0');
});

it('says when there is no turn yet', async () => {
  const { getByText } = await render(<TestPanel listeningPhase='off' />);
  getByText('还没有对话');
  getByText('没有人脸');
});

it('plays a VRMA clip from the motion section', async () => {
  const { getByText } = await render(<TestPanel listeningPhase='off' />);
  await fireEvent.press(getByText('动作'));
  await fireEvent.press(getByText('问候'));
  expect(motionCoordinator.onAIMotion).toHaveBeenCalledWith('greeting');
});
