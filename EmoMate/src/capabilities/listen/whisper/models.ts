/**
 * Whisper model files, downloaded inside the app into Documents/asr-models/.
 * A file of any other size than expected counts as missing (interrupted download).
 */
import { Directory, File, Paths } from 'expo-file-system';

export type ModelId = 'whisper' | 'vad';

export interface ModelSpec {
  url: string;
  fileName: string;
  bytes: number;
}

const HF = 'https://huggingface.co';

export const MODEL_FILES: Record<ModelId, ModelSpec> = {
  whisper: {
    url: `${HF}/ggerganov/whisper.cpp/resolve/main/ggml-small-q5_1.bin`,
    fileName: 'ggml-small-q5_1.bin',
    bytes: 190085487,
  },
  vad: {
    url: `${HF}/ggml-org/whisper-vad/resolve/main/ggml-silero-v5.1.2.bin`,
    fileName: 'ggml-silero-v5.1.2.bin',
    bytes: 885098,
  },
};

/** Download order: the small VAD file first */
export const MODEL_IDS: readonly ModelId[] = ['vad', 'whisper'];

export const TOTAL_MODEL_BYTES = MODEL_IDS.reduce((n, id) => n + MODEL_FILES[id].bytes, 0);

export function modelDir(): Directory {
  return new Directory(Paths.document, 'asr-models');
}

export function modelFile(id: ModelId): File {
  return new File(modelDir(), MODEL_FILES[id].fileName);
}

export function isModelPresent(id: ModelId): boolean {
  const f = modelFile(id);
  return f.exists && f.size === MODEL_FILES[id].bytes;
}

export function allModelsPresent(): boolean {
  return MODEL_IDS.every(isModelPresent);
}

/** Native libraries want plain paths, not file:// URIs */
export function modelPath(id: ModelId): string {
  return decodeURIComponent(modelFile(id).uri.replace(/^file:\/\//, ''));
}

export function deleteModelFiles(): void {
  for (const id of MODEL_IDS) {
    const f = modelFile(id);
    if (f.exists) f.delete();
  }
}
