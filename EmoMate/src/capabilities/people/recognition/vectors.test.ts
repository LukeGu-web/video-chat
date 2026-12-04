import { cosine, decodeEmbedding, encodeEmbedding, l2normalize, pixelsToInput } from './vectors';

const n = (v: number) => (v - 127.5) / 128;
const bytes = (values: number[]) => new Uint8Array(values).buffer;

describe('pixelsToInput', () => {
  it('reads BGRA pixels as RGB in model range', () => {
    const input = pixelsToInput(bytes([10, 20, 30, 255, 0, 0, 0, 255]), 2, 1, 'BGRA');
    expect(Array.from(input)).toEqual([n(30), n(20), n(10), n(0), n(0), n(0)].map((v) => Math.fround(v)));
  });

  it('reads RGBA pixels', () => {
    const input = pixelsToInput(bytes([10, 20, 30, 255]), 1, 1, 'RGBA');
    expect(Array.from(input)).toEqual([n(10), n(20), n(30)].map((v) => Math.fround(v)));
  });

  it('reads packed RGB pixels', () => {
    const input = pixelsToInput(bytes([1, 2, 3, 4, 5, 6]), 2, 1, 'RGB');
    expect(Array.from(input)).toEqual([1, 2, 3, 4, 5, 6].map((v) => Math.fround(n(v))));
  });

  it('skips row padding', () => {
    // 1x2 RGBA with 4 padding bytes after each row
    const input = pixelsToInput(bytes([1, 2, 3, 255, 0, 0, 0, 0, 7, 8, 9, 255, 0, 0, 0, 0]), 1, 2, 'RGBA');
    expect(Array.from(input)).toEqual([1, 2, 3, 7, 8, 9].map((v) => Math.fround(n(v))));
  });

  it('rejects an unknown pixel format', () => {
    expect(() => pixelsToInput(bytes([0, 0, 0, 0]), 1, 1, 'unknown')).toThrow();
  });
});

describe('vectors', () => {
  it('normalizes to unit length', () => {
    const v = l2normalize(new Float32Array([3, 4]));
    expect(v[0]).toBeCloseTo(0.6);
    expect(v[1]).toBeCloseTo(0.8);
  });

  it('gives 1 for a normalized vector with itself', () => {
    const v = l2normalize(new Float32Array([1, 2, 3]));
    expect(cosine(v, v)).toBeCloseTo(1);
  });

  it('round-trips an embedding through bytes', () => {
    const v = new Float32Array([0.1, -0.5, 0.25]);
    expect(Array.from(decodeEmbedding(encodeEmbedding(v)))).toEqual(Array.from(v));
  });
});
