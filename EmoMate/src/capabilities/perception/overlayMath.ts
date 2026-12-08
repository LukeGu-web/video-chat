/**
 * Pure helpers for the debug overlay: box placement on the preview and label text.
 */
import type { DebugTrack } from '../../store/perceptionDebugStore';
import { COCO_ZH } from './cocoLabelsZh';
import { EMOTION_ZH } from './eventText';
import { STRANGER_NAME } from './presentPeople';
import type { CameraPosition, NormBox, ObjectDetection } from './types';

export interface PixelBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Place a normalized box (upright photo coordinates, not mirrored) on a preview of the given size.
 * The front preview is mirrored (selfie view), so its x axis is flipped.
 */
export function boxToPixels(box: NormBox, position: CameraPosition, viewWidth: number, viewHeight: number): PixelBox {
  const x = position === 'front' ? 1 - box.x - box.width : box.x;
  return { left: x * viewWidth, top: box.y * viewHeight, width: box.width * viewWidth, height: box.height * viewHeight };
}

export function faceBoxLabel(track: DebugTrack): string {
  // null = not recognized yet (still collecting frames), not a stranger verdict
  const who = track.isMe
    ? '我'
    : track.name === null
      ? '未认出'
      : track.name !== STRANGER_NAME
        ? track.name
        : '陌生人';
  return `${who} · ${EMOTION_ZH[track.emotion]} · #${track.trackingId}`;
}

export function objectBoxLabel(object: ObjectDetection): string {
  return `${COCO_ZH[object.label] ?? object.label} ${object.score.toFixed(2)}`;
}
