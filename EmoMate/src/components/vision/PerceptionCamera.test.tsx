import React from 'react';
import { render } from '@testing-library/react-native';

// Records every VisionCamera mount and unmount, and the isActive it got
const cameraEvents: string[] = [];
jest.mock('./VisionCamera', () => {
  const R = require('react');
  return {
    VisionCamera: ({ isActive }: { isActive: boolean }) => {
      R.useEffect(() => {
        cameraEvents.push('mount');
        return () => {
          cameraEvents.push('unmount');
        };
      }, []);
      R.useEffect(() => {
        cameraEvents.push(`active=${isActive}`);
      }, [isActive]);
      return null;
    },
  };
});
jest.mock('./DraggableCameraView', () => ({
  DraggableCameraView: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('./PerceptionOverlay', () => ({ PerceptionOverlay: () => null }));
jest.mock('react-native-vision-camera', () => ({
  usePhotoOutput: () => ({ kind: 'photo' }),
  CommonResolutions: { HD_4_3: 'hd' },
}));
jest.mock('../../capabilities/perception/usePerceptionFrames', () => ({
  usePerceptionFrames: () => ({ kind: 'frames' }),
}));
jest.mock('../../capabilities/vision/camera', () => ({
  useCamera: () => ({ device: { id: 'front' }, position: 'front', switchCamera: jest.fn() }),
  useCameraPermissions: () => ({ hasPermission: true, requestPermission: jest.fn() }),
}));
jest.mock('../../utils/debug', () => ({ isDebugMode: () => false }));

import { PerceptionCamera } from './PerceptionCamera';

beforeEach(() => {
  cameraEvents.length = 0;
});

// Unmounting <Camera> drops its session while the photo/frame outputs live on and get attached
// to the next session; the old session freed later by GC then aborts in AVFoundation.
test('leaving the screen pauses the camera instead of unmounting it', async () => {
  const { rerender } = await render(<PerceptionCamera onSnapshot={jest.fn()} isActive />);
  await rerender(<PerceptionCamera onSnapshot={jest.fn()} isActive={false} />);
  await rerender(<PerceptionCamera onSnapshot={jest.fn()} isActive />);

  expect(cameraEvents).toEqual(['mount', 'active=true', 'active=false', 'active=true']);
});
