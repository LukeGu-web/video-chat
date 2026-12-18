import { concatBytes, pcmDurationMs, slicePcmMs, tailOfChunksMs, tailPcmMs } from './pcm';

describe('pcm helpers', () => {
  it('slices by time', () => {
    expect(slicePcmMs(new Uint8Array(3200), 50, 1000).length).toBe(1600);
  });

  it('keeps slices aligned to whole samples', () => {
    for (const [a, b] of [[0, 33], [1.3, 77.7], [12.1, 99.9], [5, 5.04]]) {
      expect(slicePcmMs(new Uint8Array(3200), a, b).length % 2).toBe(0);
    }
  });

  it('takes the tail', () => {
    expect(tailPcmMs(new Uint8Array(32000), 500).length).toBe(16000);
  });

  it('returns a shorter buffer whole as the tail', () => {
    expect(tailPcmMs(new Uint8Array(100), 500).length).toBe(100);
  });

  it('concatenates chunks', () => {
    expect(Array.from(concatBytes([new Uint8Array([1, 2]), new Uint8Array([3])]))).toEqual([1, 2, 3]);
  });

  it('computes duration', () => {
    expect(pcmDurationMs(new Uint8Array(32000))).toBe(1000);
  });
});

describe('tailOfChunksMs', () => {
  const chunk = (v: number, n: number) => new Uint8Array(n).fill(v);
  it('equals the tail of the joined chunks', () => {
    const chunks = [chunk(1, 3200), chunk(2, 3200), chunk(3, 1600), chunk(4, 3200)];
    for (const ms of [0, 50, 100, 150, 250, 1000]) {
      expect(Array.from(tailOfChunksMs(chunks, ms))).toEqual(Array.from(tailPcmMs(concatBytes(chunks), ms)));
    }
  });
  it('is empty for no chunks', () => {
    expect(tailOfChunksMs([], 100)).toHaveLength(0);
  });
});
