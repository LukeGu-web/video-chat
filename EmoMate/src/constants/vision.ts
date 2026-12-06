/**
 * Vision-related constants
 * Centralized configuration to eliminate magic numbers
 */

import { Dimensions } from 'react-native';

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');

/**
 * Camera container dimensions
 */
export const CAMERA_CONSTANTS = {
  /** Container width in pixels */
  CONTAINER_WIDTH: 120,
  /** Container height in pixels */
  CONTAINER_HEIGHT: 160,
  /** Screen width */
  SCREEN_WIDTH,
  /** Screen height */
  SCREEN_HEIGHT,
  /** Minimum face size ratio for detection (0-1) */
  MIN_FACE_SIZE: 0.15,
} as const;

/**
 * Animation-related constants
 */
export const ANIMATION_CONSTANTS = {
  /** Scale when pressed */
  PRESSED_SCALE: 0.95,
  /** Normal scale */
  NORMAL_SCALE: 1.0,
  /** Spring animation config */
  SPRING_CONFIG: {
    damping: 15,
    stiffness: 150,
  },
} as const;

/**
 * Timeout and interval constants
 */
export const TIMEOUT_CONSTANTS = {
  /** Timeout for face detection indicator (ms) */
  FACE_DETECTION_TIMEOUT: 1000,
  /** Timeout for auto-reset to neutral emotion (ms) */
  NEUTRAL_RESET_TIMEOUT: 5000,
  /** Default emotion detection interval (ms) */
  DEFAULT_DETECTION_INTERVAL: 1000,
} as const;

/**
 * Type definitions for constants
 */
export type CameraConstants = typeof CAMERA_CONSTANTS;
export type AnimationConstants = typeof ANIMATION_CONSTANTS;
export type TimeoutConstants = typeof TIMEOUT_CONSTANTS;
