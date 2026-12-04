/**
 * Pixel to model-input conversion and embedding vector helpers.
 */

/** Byte offsets of R, G, B and the bytes per pixel for a nitro-image pixel format */
function channelLayout(format: string): { r: number; g: number; b: number; step: number } {
  switch (format) {
    case 'RGBA':
    case 'RGBX':
      return { r: 0, g: 1, b: 2, step: 4 };
    case 'BGRA':
    case 'BGRX':
      return { r: 2, g: 1, b: 0, step: 4 };
    case 'ARGB':
    case 'XRGB':
      return { r: 1, g: 2, b: 3, step: 4 };
    case 'ABGR':
    case 'XBGR':
      return { r: 3, g: 2, b: 1, step: 4 };
    case 'RGB':
      return { r: 0, g: 1, b: 2, step: 3 };
    case 'BGR':
      return { r: 2, g: 1, b: 0, step: 3 };
    default:
      throw new Error(`Unsupported pixel format ${format}`);
  }
}

/** Raw pixels to a float RGB tensor in MobileFaceNet's range, (v - 127.5) / 128 */
export function pixelsToInput(buffer: ArrayBuffer, width: number, height: number, pixelFormat: string): Float32Array {
  const { r, g, b, step } = channelLayout(pixelFormat);
  const src = new Uint8Array(buffer);
  // Rows may be padded: derive the stride from the buffer size
  const rowBytes = Math.floor(src.length / height);
  const out = new Float32Array(width * height * 3);
  let o = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * rowBytes + x * step;
      out[o++] = (src[p + r] - 127.5) / 128;
      out[o++] = (src[p + g] - 127.5) / 128;
      out[o++] = (src[p + b] - 127.5) / 128;
    }
  }
  return out;
}

export function l2normalize(v: Float32Array): Float32Array {
  let sum = 0;
  for (let i = 0; i < v.length; i++) sum += v[i] * v[i];
  const norm = Math.sqrt(sum) || 1;
  const out = new Float32Array(v.length);
  for (let i = 0; i < v.length; i++) out[i] = v[i] / norm;
  return out;
}

/** Cosine similarity of two normalized vectors */
export function cosine(a: Float32Array, b: Float32Array): number {
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
  return dot;
}

/** Embedding to bytes for a SQLite BLOB */
export function encodeEmbedding(v: Float32Array): Uint8Array {
  return new Uint8Array(v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength));
}

export function decodeEmbedding(bytes: Uint8Array): Float32Array {
  const copy = bytes.slice();
  return new Float32Array(copy.buffer, 0, Math.floor(copy.byteLength / 4));
}
