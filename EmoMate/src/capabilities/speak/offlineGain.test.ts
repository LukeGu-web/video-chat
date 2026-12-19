import { amplifyPcm, amplifyWav, encodeWav, parseWav, PcmWav } from './offlineGain';

const sine = (amp: number, n = 4410, rate = 44100, freq = 220): PcmWav => {
  const samples = new Float32Array(n);
  for (let i = 0; i < n; i++) samples[i] = amp * Math.sin((2 * Math.PI * freq * i) / rate);
  return { sampleRate: rate, channels: 1, samples };
};

const peakOf = (x: Float32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

describe('WAV round trip', () => {
  it('encodes and parses 16-bit mono back to the same samples', () => {
    const wav = sine(0.5);
    const back = parseWav(encodeWav(wav));
    expect(back.sampleRate).toBe(44100);
    expect(back.channels).toBe(1);
    expect(back.samples.length).toBe(wav.samples.length);
    for (let i = 0; i < wav.samples.length; i += 97) {
      expect(back.samples[i]).toBeCloseTo(wav.samples[i], 3);
    }
  });

  it('reads a streamed WAV whose data size is 0xFFFFFFFF', () => {
    const bytes = encodeWav(sine(0.3, 100));
    new DataView(bytes.buffer).setUint32(40, 0xffffffff, true);
    expect(parseWav(bytes).samples.length).toBe(100);
  });

  it('skips unknown chunks before data', () => {
    const plain = encodeWav(sine(0.3, 10));
    const extra = new Uint8Array(plain.length + 12);
    extra.set(plain.subarray(0, 36), 0);
    const v = new DataView(extra.buffer);
    'LIST'.split('').forEach((c, i) => v.setUint8(36 + i, c.charCodeAt(0)));
    v.setUint32(40, 4, true);
    extra.set(plain.subarray(36), 48);
    expect(parseWav(extra).samples.length).toBe(10);
  });

  it('rejects non-WAV input', () => {
    expect(() => parseWav(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]))).toThrow('not a WAV');
  });
});

describe('hard gain', () => {
  it('multiplies quiet audio exactly', () => {
    const { wav } = amplifyPcm(sine(0.2), { gain: 3, mode: 'hard' });
    expect(peakOf(wav.samples)).toBeCloseTo(0.6, 2);
  });

  it('clips loud audio at full scale and reports it', () => {
    const { wav, stats } = amplifyPcm(sine(0.5), { gain: 3, mode: 'hard' });
    expect(peakOf(wav.samples)).toBe(1);
    expect(stats.limitedFraction).toBeGreaterThan(0.3);
  });
});

describe('limiter gain', () => {
  it('leaves quiet audio at the full gain', () => {
    const { wav, stats } = amplifyPcm(sine(0.2), { gain: 3, mode: 'limiter' });
    expect(peakOf(wav.samples)).toBeCloseTo(0.6, 2);
    expect(stats.limitedFraction).toBe(0);
  });

  it('keeps loud audio under the ceiling without clipping', () => {
    const { wav, stats } = amplifyPcm(sine(0.5), { gain: 3, mode: 'limiter', ceiling: 0.95 });
    expect(peakOf(wav.samples)).toBeLessThanOrEqual(0.95 + 1e-6);
    expect(peakOf(wav.samples)).toBeGreaterThan(0.9);
    expect(stats.limitedFraction).toBeGreaterThan(0.9);
  });

  it('reduces a sudden peak before it arrives', () => {
    const wav = sine(0.1, 8820);
    for (let i = 4410; i < 4500; i++) wav.samples[i] *= 8; // loud burst
    const { wav: out } = amplifyPcm(wav, { gain: 3, mode: 'limiter', ceiling: 0.98 });
    expect(peakOf(out.samples)).toBeLessThanOrEqual(0.98 + 1e-6);
  });
});

describe('amplifyWav', () => {
  it('returns a playable WAV louder than the input', () => {
    const input = encodeWav(sine(0.1));
    const { bytes, stats } = amplifyWav(input, { gain: 3, mode: 'limiter' });
    expect(peakOf(parseWav(bytes).samples)).toBeGreaterThan(0.29);
    expect(stats.inputPeakDb).toBeCloseTo(-20, 0);
  });
});
