// src/capabilities/speak/offlineGain.ts
//
// Amplifies 16-bit PCM WAV audio before playback, so native playback can be as loud
// as the WebView GainNode path (which multiplies samples by 3 and hard-clips).
// Pure functions: bytes in, bytes out.

export interface PcmWav {
  sampleRate: number;
  channels: number;
  /** Interleaved samples, -1..1 */
  samples: Float32Array;
}

export type GainMode = 'hard' | 'limiter';

export interface GainStats {
  /** Peak of the input, dBFS */
  inputPeakDb: number;
  /** RMS of the output, dBFS */
  outputRmsDb: number;
  /** Fraction of output samples at full scale (hard mode) or reduced by the limiter */
  limitedFraction: number;
}

const readAscii = (v: DataView, off: number, len: number) => {
  let s = '';
  for (let i = 0; i < len; i++) s += String.fromCharCode(v.getUint8(off + i));
  return s;
};

/** Parses a RIFF/WAVE file holding 16-bit PCM. Tolerates a streamed data size (0 or 0xFFFFFFFF). */
export function parseWav(bytes: Uint8Array): PcmWav {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 12 || readAscii(v, 0, 4) !== 'RIFF' || readAscii(v, 8, 4) !== 'WAVE') {
    throw new Error('not a WAV file');
  }
  let off = 12;
  let sampleRate = 0;
  let channels = 0;
  let bits = 0;
  while (off + 8 <= bytes.length) {
    const id = readAscii(v, off, 4);
    const size = v.getUint32(off + 4, true);
    const body = off + 8;
    if (id === 'fmt ') {
      const format = v.getUint16(body, true);
      channels = v.getUint16(body + 2, true);
      sampleRate = v.getUint32(body + 4, true);
      bits = v.getUint16(body + 14, true);
      if (format !== 1 || bits !== 16) throw new Error(`unsupported WAV: format ${format}, ${bits} bit`);
    } else if (id === 'data') {
      if (!sampleRate) throw new Error('WAV data before fmt');
      const available = bytes.length - body;
      const len = size === 0 || size > available ? available : size;
      const n = Math.floor(len / 2);
      const samples = new Float32Array(n);
      for (let i = 0; i < n; i++) samples[i] = v.getInt16(body + i * 2, true) / 32768;
      return { sampleRate, channels, samples };
    }
    off = body + size + (size % 2);
  }
  throw new Error('WAV has no data chunk');
}

/** Writes a canonical 44-byte-header 16-bit PCM WAV */
export function encodeWav(wav: PcmWav): Uint8Array {
  const n = wav.samples.length;
  const out = new Uint8Array(44 + n * 2);
  const v = new DataView(out.buffer);
  const writeAscii = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i));
  };
  writeAscii(0, 'RIFF');
  v.setUint32(4, 36 + n * 2, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, wav.channels, true);
  v.setUint32(24, wav.sampleRate, true);
  v.setUint32(28, wav.sampleRate * wav.channels * 2, true);
  v.setUint16(32, wav.channels * 2, true);
  v.setUint16(34, 16, true);
  writeAscii(36, 'data');
  v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    const s = Math.max(-1, Math.min(1, wav.samples[i]));
    v.setInt16(44 + i * 2, Math.round(s < 0 ? s * 32768 : s * 32767), true);
  }
  return out;
}

const toDb = (x: number) => (x <= 0 ? -Infinity : 20 * Math.log10(x));

/** Multiply and clip at full scale: the same math as WebView GainNode → destination */
function hardGain(x: Float32Array, gain: number): { out: Float32Array; limited: number } {
  const out = new Float32Array(x.length);
  let limited = 0;
  for (let i = 0; i < x.length; i++) {
    let y = x[i] * gain;
    if (y > 1) {
      y = 1;
      limited++;
    } else if (y < -1) {
      y = -1;
      limited++;
    }
    out[i] = y;
  }
  return { out, limited };
}

/**
 * Look-ahead peak limiter. Per-sample gain never lets a sample exceed `ceiling`;
 * gain reductions are faded in over the look-ahead window and released slowly,
 * so loud syllables get quieter instead of squared off.
 */
function limiterGain(
  x: Float32Array,
  gain: number,
  sampleRate: number,
  channels: number,
  ceiling: number,
  lookaheadMs: number,
  releaseMs: number
): { out: Float32Array; limited: number } {
  const frames = Math.floor(x.length / channels);
  // Required gain per frame so its loudest channel stays under the ceiling
  const need = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    let peak = 0;
    for (let c = 0; c < channels; c++) peak = Math.max(peak, Math.abs(x[f * channels + c]));
    need[f] = peak * gain > ceiling ? ceiling / peak : gain;
  }

  // Sliding minimum over [f - h, f + h], monotonic deque, O(n)
  const h = Math.max(1, Math.round((lookaheadMs / 1000) * sampleRate));
  const minimum = new Float32Array(frames);
  const dq = new Int32Array(frames + 1);
  let head = 0;
  let tail = 0;
  let next = 0;
  for (let f = 0; f < frames; f++) {
    const hi = Math.min(frames - 1, f + h);
    while (next <= hi) {
      while (tail > head && need[dq[tail - 1]] >= need[next]) tail--;
      dq[tail++] = next++;
    }
    while (dq[head] < f - h) head++;
    minimum[f] = need[dq[head]];
  }

  // Box average over [f - h, f + h]: each averaged minimum covers frame f, so the result stays <= need[f]
  const smooth = new Float32Array(frames);
  let sum = 0;
  let lo = 0;
  let hiIdx = -1;
  for (let f = 0; f < frames; f++) {
    const a = Math.max(0, f - h);
    const b = Math.min(frames - 1, f + h);
    while (hiIdx < b) sum += minimum[++hiIdx];
    while (lo < a) sum -= minimum[lo++];
    smooth[f] = sum / (b - a + 1);
  }

  // Slow release: gain may only rise gradually, never above what is needed
  const release = 1 - Math.exp(-1 / ((releaseMs / 1000) * sampleRate));
  const out = new Float32Array(x.length);
  let env = smooth.length > 0 ? smooth[0] : gain;
  let limited = 0;
  for (let f = 0; f < frames; f++) {
    env = Math.min(smooth[f], env + (gain - env) * release);
    if (env < gain * 0.999) limited++;
    for (let c = 0; c < channels; c++) {
      const i = f * channels + c;
      out[i] = Math.max(-1, Math.min(1, x[i] * env));
    }
  }
  return { out, limited };
}

export interface GainOptions {
  gain: number;
  mode: GainMode;
  /** Limiter ceiling, linear full scale (default 0.98) */
  ceiling?: number;
  lookaheadMs?: number;
  releaseMs?: number;
}

/** Applies gain to a parsed WAV; returns the new WAV and loudness numbers for comparison */
export function amplifyPcm(wav: PcmWav, opts: GainOptions): { wav: PcmWav; stats: GainStats } {
  const { samples } = wav;
  let peak = 0;
  for (let i = 0; i < samples.length; i++) peak = Math.max(peak, Math.abs(samples[i]));

  const { out, limited } =
    opts.mode === 'hard'
      ? hardGain(samples, opts.gain)
      : limiterGain(
          samples,
          opts.gain,
          wav.sampleRate,
          wav.channels,
          opts.ceiling ?? 0.98,
          opts.lookaheadMs ?? 5,
          opts.releaseMs ?? 80
        );

  let sq = 0;
  for (let i = 0; i < out.length; i++) sq += out[i] * out[i];
  const units = opts.mode === 'hard' ? out.length : Math.floor(out.length / wav.channels);
  return {
    wav: { ...wav, samples: out },
    stats: {
      inputPeakDb: toDb(peak),
      outputRmsDb: toDb(Math.sqrt(sq / Math.max(1, out.length))),
      limitedFraction: units > 0 ? limited / units : 0,
    },
  };
}

/** WAV bytes in, amplified WAV bytes out */
export function amplifyWav(bytes: Uint8Array, opts: GainOptions): { bytes: Uint8Array; stats: GainStats } {
  const { wav, stats } = amplifyPcm(parseWav(bytes), opts);
  return { bytes: encodeWav(wav), stats };
}
