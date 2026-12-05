/**
 * Draggable Camera View Component
 * Container component that makes its children draggable
 */

import React from 'react';
import Animated from 'react-native-reanimated';
import { useDraggable } from '../../hooks';
import type { Position } from '../../utils/cameraUtils';
import { CAMERA_CONSTANTS } from '../../constants/vision';

const EXPANDED_MARGIN = 16;

/**
 * Draggable camera view props
 */
export interface DraggableCameraViewProps {
  /** Child components to render */
  children: React.ReactNode;
  /** Initial position */
  initialPosition?: Position;
  /** Container width */
  containerWidth?: number;
  /** Container height */
  containerHeight?: number;
  /** Enlarged view (debug): screen width minus margins, 4:3 tall, pinned to the left margin */
  expanded?: boolean;
  /** Callback when position changes */
  onPositionChange?: (position: Position) => void;
  /** Additional className for styling */
  className?: string;
}

/**
 * Draggable Camera View Component
 * Makes its children draggable with boundary constraints and animations
 *
 * Features:
 * - Drag gesture handling
 * - Boundary constraints
 * - Press/release animations
 * - Position tracking
 *
 * @param props - Component props
 */
export const DraggableCameraView: React.FC<DraggableCameraViewProps> = ({
  children,
  initialPosition,
  containerWidth,
  containerHeight,
  expanded = false,
  onPositionChange,
  className = '',
}) => {
  const { position, panHandlers, animatedStyle } = useDraggable({
    initialPosition,
    containerWidth,
    containerHeight,
    onPositionChange,
  });

  const width = expanded ? CAMERA_CONSTANTS.SCREEN_WIDTH - EXPANDED_MARGIN * 2 : containerWidth;
  const height = expanded ? (width! * 4) / 3 : containerHeight;
  const left = expanded ? EXPANDED_MARGIN : position.x;
  const top = expanded ? Math.max(0, Math.min(position.y, CAMERA_CONSTANTS.SCREEN_HEIGHT - height!)) : position.y;

  return (
    <Animated.View
      className={`absolute z-[1000] rounded-xl overflow-hidden bg-[#f8f9fa] border-2 border-[#e9ecef] shadow-md ${className}`}
      style={[
        {
          left,
          top,
          width,
          height,
        },
        animatedStyle,
      ]}
      {...panHandlers}
    >
      {children}
    </Animated.View>
  );
};
