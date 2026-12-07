/**
 * Pure frame helpers for the perception frame output. All of them are worklets so they run
 * on the camera frame thread; they are plain functions in Jest. Ported from the device-tested
 * spike (branch spike/perception-frames).
 *
 * Frame -> model input (VisionCamera 5): the frame output streams `pixelFormat: 'rgb'` frames
 * (32-bit BGRA on iOS). The camera runs with `enablePhysicalBufferRotation: true`, so the
 * buffer is already upright (768x1024 in practice), `frame.orientation` is always 'up' and
 * the frame is not mirrored; the identity branch is the one used on device. The 'right',
 * 'left' and 'down' branches stay as a fallback for a buffer that is not rotated (e.g. if
 * VisionCamera changes). `frameToModelInput` samples the buffer
 * (nearest neighbour) into the upright, stretched `size x size x 3` RGB uint8 tensor the
 * detector expects. vision-camera-resize-plugin only supports VisionCamera 4 and is not used.
 *
 * Orientation convention: `frame.orientation` is always read with UIImage.Orientation
 * semantics, for both the model input and face boxes. That is how the face detector plugin
 * hands it to MLKit (ML+HybridFrameSpec.swift), and MLKit's bounds are raw-buffer pixels.
 * 'right' = turn the buffer 90 degrees clockwise to get the upright picture, so a raw point
 * (u, v) = (x / width, y / height) lands at upright (1 - v, u); 'left' at (v, 1 - u);
 * 'down' at (1 - u, 1 - v). The front camera's 'right' mapping was measured on device
 * against photos; tests tie frameToModelInput to frameBoxToUpright.
 * (The spike's default "auto" mode read 'right' the other way, 180 degrees off.)
 *
 * Box convention (NormBox): 0-1, upright photo coordinates, no extra mirroring.
 */

import { COCO_LABELS } from './cocoLabels';
import { FRAME_MAX_YAW_DEG, FRAME_MIN_FACE_WIDTH } from '../people/recognition/recognitionConfig';
import type { NormBox } from './types';

export type FrameOrientation = 'up' | 'right' | 'down' | 'left';
export type ChannelOrder = 'bgra' | 'rgba';

/** Size of the upright picture for a buffer of srcW x srcH turned by `orientation` */
export function uprightSize(srcW: number, srcH: number, orientation: FrameOrientation): { width: number; height: number } {
  'worklet';
  const turned = orientation === 'left' || orientation === 'right';
  return turned ? { width: srcH, height: srcW } : { width: srcW, height: srcH };
}

/**
 * Byte index in the raw buffer of upright pixel (u, v); `orientation` follows
 * UIImage.Orientation semantics (see the header).
 */
function uprightToRawIndex(
  u: number,
  v: number,
  srcW: number,
  srcH: number,
  bytesPerRow: number,
  orientation: FrameOrientation
): number {
  'worklet';
  let x: number;
  let y: number;
  if (orientation === 'up') {
    x = u;
    y = v;
  } else if (orientation === 'down') {
    x = srcW - 1 - u;
    y = srcH - 1 - v;
  } else if (orientation === 'right') {
    // Upright (X, Y) = (1 - v, u) of the raw buffer -> raw x from Y, raw y from 1 - X
    x = v;
    y = srcH - 1 - u;
  } else {
    // Upright (X, Y) = (v, 1 - u) -> raw x from 1 - Y, raw y from X
    x = srcW - 1 - v;
    y = u;
  }
  return y * bytesPerRow + x * 4;
}

/**
 * Fills `out` (size*size*3 bytes, RGB) from a 4-byte-per-pixel buffer, turned upright.
 * `orientation` follows UIImage.Orientation semantics (see the header): 'right' means the
 * buffer must be turned 90 degrees clockwise to be upright, 'left' counter-clockwise.
 */
export function frameToModelInput(
  pixels: Uint8Array,
  srcW: number,
  srcH: number,
  bytesPerRow: number,
  channels: ChannelOrder,
  orientation: FrameOrientation,
  size: number,
  out: Uint8Array
): void {
  'worklet';
  const up = uprightSize(srcW, srcH, orientation);
  const rOff = channels === 'bgra' ? 2 : 0;
  const bOff = channels === 'bgra' ? 0 : 2;
  let o = 0;
  for (let oy = 0; oy < size; oy++) {
    const v = Math.min(up.height - 1, Math.floor(((oy + 0.5) * up.height) / size));
    for (let ox = 0; ox < size; ox++) {
      const u = Math.min(up.width - 1, Math.floor(((ox + 0.5) * up.width) / size));
      const i = uprightToRawIndex(u, v, srcW, srcH, bytesPerRow, orientation);
      out[o] = pixels[i + rOff];
      out[o + 1] = pixels[i + 1];
      out[o + 2] = pixels[i + bOff];
      o += 3;
    }
  }
}

function clamp01(n: number): number {
  'worklet';
  return n < 0 ? 0 : n > 1 ? 1 : n;
}

/**
 * MLKit face bounds (pixels in the raw, un-rotated frame buffer) -> upright photo NormBox,
 * same orientation convention as frameToModelInput.
 * With u = x / frameWidth and v = y / frameHeight of a point:
 * - 'right' (front camera, measured on device): X = 1 - v, Y = u
 * - 'left'  (mirror case of 'right', inferred by symmetry, never measured; unused now that frames are 'up'): X = v, Y = 1 - u
 * - 'down': X = 1 - u, Y = 1 - v;  'up': identity
 * The whole box is converted, so width and height swap for left/right. Clipped to 0..1.
 */
export function frameBoxToUpright(
  bounds: { x: number; y: number; width: number; height: number },
  frameWidth: number,
  frameHeight: number,
  orientation: FrameOrientation
): NormBox {
  'worklet';
  if (frameWidth <= 0 || frameHeight <= 0) return { x: 0, y: 0, width: 0, height: 0 };
  const u0 = clamp01(bounds.x / frameWidth);
  const u1 = clamp01((bounds.x + bounds.width) / frameWidth);
  const v0 = clamp01(bounds.y / frameHeight);
  const v1 = clamp01((bounds.y + bounds.height) / frameHeight);
  if (orientation === 'right') return { x: 1 - v1, y: u0, width: v1 - v0, height: u1 - u0 };
  if (orientation === 'left') return { x: v0, y: 1 - u1, width: v1 - v0, height: u1 - u0 };
  if (orientation === 'down') return { x: 1 - u1, y: 1 - v1, width: u1 - u0, height: v1 - v0 };
  return { x: u0, y: v0, width: u1 - u0, height: v1 - v0 };
}

/**
 * Fills `out` (size*size*3 bytes, RGB) with a square crop around a face for the emotion model.
 * `bounds` are MLKit face bounds in raw-buffer pixels (as for frameBoxToUpright). The crop is
 * square in the upright picture, centred on the face, side = the longer face side; pixels
 * outside the picture repeat the nearest edge. Nearest-neighbour sampling.
 */
export function faceToModelInput(
  pixels: Uint8Array,
  srcW: number,
  srcH: number,
  bytesPerRow: number,
  channels: ChannelOrder,
  orientation: FrameOrientation,
  bounds: { x: number; y: number; width: number; height: number },
  size: number,
  out: Uint8Array
): void {
  'worklet';
  const up = uprightSize(srcW, srcH, orientation);
  // Centre and size from the unclipped box, so a face partly outside the picture keeps its
  // centre (frameBoxToUpright clips to 0..1); same mapping as frameBoxToUpright
  const cu = (bounds.x + bounds.width / 2) / srcW;
  const cv = (bounds.y + bounds.height / 2) / srcH;
  const turned = orientation === 'left' || orientation === 'right';
  let cx: number;
  let cy: number;
  if (orientation === 'right') {
    cx = 1 - cv;
    cy = cu;
  } else if (orientation === 'left') {
    cx = cv;
    cy = 1 - cu;
  } else if (orientation === 'down') {
    cx = 1 - cu;
    cy = 1 - cv;
  } else {
    cx = cu;
    cy = cv;
  }
  const faceW = turned ? bounds.height : bounds.width;
  const faceH = turned ? bounds.width : bounds.height;
  const side = Math.max(faceW, faceH);
  const x0 = cx * up.width - side / 2;
  const y0 = cy * up.height - side / 2;
  const rOff = channels === 'bgra' ? 2 : 0;
  const bOff = channels === 'bgra' ? 0 : 2;
  let o = 0;
  for (let oy = 0; oy < size; oy++) {
    const v = Math.min(up.height - 1, Math.max(0, Math.floor(y0 + ((oy + 0.5) * side) / size)));
    for (let ox = 0; ox < size; ox++) {
      const u = Math.min(up.width - 1, Math.max(0, Math.floor(x0 + ((ox + 0.5) * side) / size)));
      const i = uprightToRawIndex(u, v, srcW, srcH, bytesPerRow, orientation);
      out[o] = pixels[i + rOff];
      out[o + 1] = pixels[i + 1];
      out[o + 2] = pixels[i + bOff];
      o += 3;
    }
  }
}

/**
 * Float RGB crop for the face embedding model (MobileFaceNet), written as (v - 127.5) / 128.
 * Same crop as faceToModelInput (centred on the face box, side = the longer face side) but the
 * sample grid is first turned by the head roll so a tilted head comes out upright, and the
 * sampling is bilinear. `out` holds size*size*3 floats (RGB).
 *
 * Roll sign (ASSUMPTION, check against device logs in Task 4): MLKit rollAngle is positive when
 * the face is turned counter-clockwise on screen (head tilted toward its own right shoulder).
 * A feature at crop offset (dx, dy) (y down) is therefore sampled at
 * (dx cos r + dy sin r, -dx sin r + dy cos r), which undoes that rotation.
 */
export function faceToEmbedInput(
  pixels: Uint8Array,
  srcW: number,
  srcH: number,
  bytesPerRow: number,
  channels: ChannelOrder,
  orientation: FrameOrientation,
  bounds: { x: number; y: number; width: number; height: number },
  rollDeg: number,
  size: number,
  out: Float32Array
): void {
  'worklet';
  const up = uprightSize(srcW, srcH, orientation);
  const cu = (bounds.x + bounds.width / 2) / srcW;
  const cv = (bounds.y + bounds.height / 2) / srcH;
  const turned = orientation === 'left' || orientation === 'right';
  let cx: number;
  let cy: number;
  if (orientation === 'right') {
    cx = 1 - cv;
    cy = cu;
  } else if (orientation === 'left') {
    cx = cv;
    cy = 1 - cu;
  } else if (orientation === 'down') {
    cx = 1 - cu;
    cy = 1 - cv;
  } else {
    cx = cu;
    cy = cv;
  }
  const side = Math.max(turned ? bounds.height : bounds.width, turned ? bounds.width : bounds.height);
  const centerX = cx * up.width;
  const centerY = cy * up.height;
  const r = (rollDeg * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  const rOff = channels === 'bgra' ? 2 : 0;
  const bOff = channels === 'bgra' ? 0 : 2;
  const maxU = up.width - 1;
  const maxV = up.height - 1;
  let o = 0;
  for (let oy = 0; oy < size; oy++) {
    const dy = ((oy + 0.5) * side) / size - side / 2;
    for (let ox = 0; ox < size; ox++) {
      const dx = ((ox + 0.5) * side) / size - side / 2;
      // Upright picture position of this output pixel centre; pixel (u, v) covers u..u+1
      const fu = Math.min(maxU, Math.max(0, centerX + dx * cos + dy * sin - 0.5));
      const fv = Math.min(maxV, Math.max(0, centerY - dx * sin + dy * cos - 0.5));
      const u0 = Math.floor(fu);
      const v0 = Math.floor(fv);
      const u1 = Math.min(maxU, u0 + 1);
      const v1 = Math.min(maxV, v0 + 1);
      const au = fu - u0;
      const av = fv - v0;
      const i00 = uprightToRawIndex(u0, v0, srcW, srcH, bytesPerRow, orientation);
      const i10 = uprightToRawIndex(u1, v0, srcW, srcH, bytesPerRow, orientation);
      const i01 = uprightToRawIndex(u0, v1, srcW, srcH, bytesPerRow, orientation);
      const i11 = uprightToRawIndex(u1, v1, srcW, srcH, bytesPerRow, orientation);
      for (let c = 0; c < 3; c++) {
        const off = c === 0 ? rOff : c === 1 ? 1 : bOff;
        const top = pixels[i00 + off] * (1 - au) + pixels[i10 + off] * au;
        const bottom = pixels[i01 + off] * (1 - au) + pixels[i11 + off] * au;
        out[o + c] = (top * (1 - av) + bottom * av - 127.5) / 128;
      }
      o += 3;
    }
  }
}

/** A face the embedding model should run on: roughly frontal and big enough to carry identity */
export function isEmbeddableFace(face: { box: NormBox; yaw: number }): boolean {
  'worklet';
  return Math.abs(face.yaw) <= FRAME_MAX_YAW_DEG && face.box.width >= FRAME_MIN_FACE_WIDTH;
}

/** Next face for the emotion model: the smallest tracking id above `lastId`, wrapping; -1 if none */
export function nextEmotionFace(trackingIds: readonly number[], lastId: number): number {
  'worklet';
  let next = -1;
  let smallest = -1;
  for (let i = 0; i < trackingIds.length; i++) {
    const id = trackingIds[i];
    if (smallest === -1 || id < smallest) smallest = id;
    if (id > lastId && (next === -1 || id < next)) next = id;
  }
  return next === -1 ? smallest : next;
}

/** Detector box [ymin, xmin, ymax, xmax] (already upright, 0-1) -> NormBox, clipped to 0..1 */
export function modelBoxToNorm(box: readonly number[]): NormBox {
  'worklet';
  const y0 = clamp01(box[0]);
  const x0 = clamp01(box[1]);
  const y1 = clamp01(box[2]);
  const x1 = clamp01(box[3]);
  return { x: x0, y: y0, width: Math.max(0, x1 - x0), height: Math.max(0, y1 - y0) };
}

export interface RawDetection {
  classId: number;
  score: number;
  /** Normalized [ymin, xmin, ymax, xmax] in the model input (upright picture) */
  box: [number, number, number, number];
}

/**
 * Reads TFLite_Detection_PostProcess outputs (boxes [1,N,4], classes [1,N], scores [1,N],
 * count [1]) and keeps detections at or above minScore, best first.
 */
export function parseDetections(
  boxes: Float32Array,
  classes: Float32Array,
  scores: Float32Array,
  count: number,
  minScore: number
): RawDetection[] {
  'worklet';
  const n = Math.min(Math.floor(count), scores.length, classes.length, Math.floor(boxes.length / 4));
  const result: RawDetection[] = [];
  for (let i = 0; i < n; i++) {
    if (scores[i] < minScore) continue;
    result.push({
      classId: Math.round(classes[i]),
      score: scores[i],
      box: [boxes[i * 4], boxes[i * 4 + 1], boxes[i * 4 + 2], boxes[i * 4 + 3]],
    });
  }
  result.sort((a, b) => b.score - a.score);
  return result;
}

/** COCO English name for a model class id, null for unused ('???') or unknown ids */
export function classLabel(classId: number): string | null {
  'worklet';
  const label = classId >= 0 && classId < COCO_LABELS.length ? COCO_LABELS[classId] : undefined;
  return label == null || label === '???' ? null : label;
}
