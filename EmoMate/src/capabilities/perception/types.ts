import type { EmotionType } from '../../types/emotion';

export type CameraPosition = 'front' | 'back';

/** Normalized box, 0-1, upright photo coordinates (same as the photo file, no extra mirroring) */
export interface NormBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FaceSample {
  trackingId: number;
  box: NormBox;
  smilingProbability: number;
  avgEyeOpen: number;
  yaw: number;
  pitch: number;
  /** Head roll in degrees (MLKit rollAngle) */
  roll: number;
  /** Emotion model scores (see faceEmotion.ts), only on the face the model ran on this frame */
  emotionScores?: number[];
  /** L2-normalized MobileFaceNet embedding of the roll-aligned crop, only on the face it ran on this frame */
  embedding?: number[];
}

/** label = COCO English name */
export interface ObjectDetection {
  label: string;
  score: number;
  box: NormBox;
}

/** objects null = detector did not run on this frame */
export interface FrameSnapshot {
  at: number;
  position: CameraPosition;
  faces: FaceSample[];
  objects: ObjectDetection[] | null;
}

export type PerceptionEventType =
  | 'person-appeared'
  | 'person-left'
  | 'emotion-changed'
  | 'object-appeared'
  | 'object-gone'
  | 'camera-flipped';

export interface PerceptionEventDraft {
  type: PerceptionEventType;
  at: number;
  /** 'me' | face label like 'f2' | 'obj:cup' | 'camera' */
  subjectKey: string;
  faceLabel?: string;
  emotion?: EmotionType;
  objectLabel?: string;
  position?: CameraPosition;
}
