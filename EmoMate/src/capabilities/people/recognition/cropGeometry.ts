/**
 * Geometry of the aligned face crop: a square around the face, rotated so the
 * eyes are level. Matches nitro-image's rotate (UIKit: positive angle = clockwise).
 */

export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Smallest crop side worth keeping */
const MIN_SIDE = 20;

/** Square of half-size `half` around (cx, cy), clamped to the image; null when too small */
export function clampSquare(cx: number, cy: number, half: number, w: number, h: number): Rect | null {
  const rect = {
    x0: Math.max(0, cx - half),
    y0: Math.max(0, cy - half),
    x1: Math.min(w, cx + half),
    y1: Math.min(h, cy + half),
  };
  return rect.x1 - rect.x0 < MIN_SIDE || rect.y1 - rect.y0 < MIN_SIDE ? null : rect;
}

/** Where a source point lands after rotating the image by `deg` about its center into an out-sized canvas */
export function rotatedPoint(
  px: number,
  py: number,
  srcW: number,
  srcH: number,
  deg: number,
  outW: number,
  outH: number
): { x: number; y: number } {
  const fx = px - srcW / 2;
  const fy = py - srcH / 2;
  const t = (deg * Math.PI) / 180;
  return {
    x: outW / 2 + fx * Math.cos(t) - fy * Math.sin(t),
    y: outH / 2 + fx * Math.sin(t) + fy * Math.cos(t),
  };
}

/** The face box reaches past an image edge (the face is cut off) */
export function faceCutByEdge(b: { x: number; y: number; width: number; height: number }, w: number, h: number): boolean {
  return b.x < 0 || b.y < 0 || b.x + b.width > w || b.y + b.height > h;
}
