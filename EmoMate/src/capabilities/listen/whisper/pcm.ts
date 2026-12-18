/**
 * PCM16 mono 16 kHz byte helpers.
 */
import { SAMPLE_RATE } from './whisperConfig';

const BYTES_PER_MS = (SAMPLE_RATE * 2) / 1000;

export function concatBytes(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function pcmDurationMs(pcm: Uint8Array): number {
  return pcm.length / BYTES_PER_MS;
}

/** Slice by time, clamped to the buffer, aligned to whole samples */
export function slicePcmMs(pcm: Uint8Array, startMs: number, endMs: number): Uint8Array {
  const toByte = (ms: number) =>
    Math.max(0, Math.min(pcm.length, Math.round((ms * BYTES_PER_MS) / 2) * 2));
  return pcm.slice(toByte(startMs), toByte(endMs));
}

/** The last `ms` of audio, or all of it when shorter */
export function tailPcmMs(pcm: Uint8Array, ms: number): Uint8Array {
  const duration = pcmDurationMs(pcm);
  return slicePcmMs(pcm, Math.max(0, duration - ms), duration);
}

/** The last `ms` of audio held in chunks, joining only the chunks it needs */
export function tailOfChunksMs(chunks: Uint8Array[], ms: number): Uint8Array {
  const needed = ms * BYTES_PER_MS;
  let first = chunks.length;
  let bytes = 0;
  while (first > 0 && bytes < needed) {
    first -= 1;
    bytes += chunks[first].length;
  }
  return tailPcmMs(concatBytes(chunks.slice(first)), ms);
}

/** A standalone ArrayBuffer holding exactly these bytes (native APIs take ArrayBuffer) */
export function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}
