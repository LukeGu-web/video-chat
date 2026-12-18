/**
 * Thin whisper.rn wrapper: keeps the Silero VAD and Whisper contexts for the app's lifetime.
 * Not unit-tested (native); the lifecycle hook reports loading state to the model store.
 */
import {
  initWhisper,
  initWhisperVad,
  type WhisperContext,
  type WhisperVadContext,
} from 'whisper.rn/index'; // package exports have no root entry
import type { SupportedLanguage } from '../../../utils/languageDetection';
import { modelPath } from './models';
import { toArrayBuffer } from './pcm';
import { WHISPER_BEAM_SIZE } from './whisperConfig';

let vad: WhisperVadContext | null = null;
let whisper: WhisperContext | null = null;

export async function loadWhisper(): Promise<void> {
  if (!vad) vad = await initWhisperVad({ filePath: modelPath('vad'), useGpu: false });
  if (!whisper) whisper = await initWhisper({ filePath: modelPath('whisper'), useGpu: true });
}

export async function releaseWhisper(): Promise<void> {
  const v = vad;
  const w = whisper;
  vad = null;
  whisper = null;
  await Promise.allSettled([v?.release(), w?.release()]);
}

/** Speech segments in 10 ms units */
export async function detectSpeech(pcm: Uint8Array): Promise<{ t0: number; t1: number }[]> {
  if (!vad) throw new Error('VAD not loaded');
  const segments = await vad.detectSpeechData(toArrayBuffer(pcm), {});
  return segments.map((s) => ({ t0: s.t0, t1: s.t1 }));
}

export async function transcribe(
  pcm: Uint8Array,
  opts: { prompt: string; language: SupportedLanguage },
): Promise<string> {
  if (!whisper) throw new Error('Whisper not loaded');
  const { promise } = whisper.transcribeData(toArrayBuffer(pcm), {
    language: opts.language,
    beamSize: WHISPER_BEAM_SIZE,
    prompt: opts.prompt.trim() || undefined,
  });
  const result = await promise;
  return result.result.trim();
}
