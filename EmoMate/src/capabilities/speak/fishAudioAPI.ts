// src/capabilities/speak/fishAudioAPI.ts

import { File, Paths } from 'expo-file-system';
import { fetch as expoFetch } from 'expo/fetch';
import { FISH_AUDIO_CONFIG, getFishAudioApiKey } from '../../constants/ai';
import { safeDeleteFile } from '../../utils/fileSystemHelpers';
import { TTSSynthesisOptions, TTSSynthesisResult } from '../../types/speak';
import { reportKeyRejected } from '../apiKeys/keyRejection';
import { sanitizeTextForTTS, applyEmotionPrefix } from './ttsText';

// Text cleaning lives in ttsText.ts; re-exported for existing imports
export { stripActionDescriptions, sanitizeTextForTTS, hasMeaningfulContent } from './ttsText';

/**
 * A sentence normally synthesizes in about 1 s (a long one about 4 s). Without a cap
 * one stalled request (seen on device: about 27 s) holds the whole reply in
 * "speaking" with no sound.
 */
export const FISH_REQUEST_TIMEOUT_MS = 10_000;

/**
 * Synthesize speech using Fish Audio API
 * Pure function with no side effects except network and file I/O
 */
export async function synthesizeWithFishAudio(
  text: string,
  options?: TTSSynthesisOptions
): Promise<TTSSynthesisResult> {
  const apiKey = getFishAudioApiKey()?.trim();
  if (!apiKey) {
    throw new Error('Fish Audio API key not configured');
  }

  // Resolve emotion settings (default to gentle if not specified)
  const emotionKey = (options?.emotion ?? 'gentle') as keyof typeof FISH_AUDIO_CONFIG.emotionalSettings;
  const emotionSettings =
    FISH_AUDIO_CONFIG.emotionalSettings[emotionKey] ??
    FISH_AUDIO_CONFIG.emotionalSettings.gentle;

  // Sanitize text to remove symbols TTS would read literally
  const sanitizedText = sanitizeTextForTTS(text);

  // Prepend the emotion tag unless she wrote a voice tag of her own
  const processedText = applyEmotionPrefix(sanitizedText, emotionSettings.textPrefix);

  const referenceId = options?.voiceId ?? FISH_AUDIO_CONFIG.voices.lanlan;
  const url = `${FISH_AUDIO_CONFIG.baseURL}/tts`;

  // Create temp file
  const format = options?.format ?? FISH_AUDIO_CONFIG.settings.format;
  const fileName = `fishaudio_${Date.now()}_${Math.random()
    .toString(36)
    .substring(7)}.${format}`;
  const file = new File(Paths.document, fileName);

  const requestBody = {
    text: processedText,
    reference_id: referenceId,
    format,
    latency: FISH_AUDIO_CONFIG.settings.latency,
    temperature: emotionSettings.temperature,
    top_p: emotionSettings.top_p,
    normalize: FISH_AUDIO_CONFIG.settings.normalize,
    repetition_penalty: FISH_AUDIO_CONFIG.settings.repetition_penalty,
    prosody: {
      speed: emotionSettings.prosody.speed,
      volume: FISH_AUDIO_CONFIG.settings.prosody.volume,
      normalize_loudness: FISH_AUDIO_CONFIG.settings.prosody.normalize_loudness,
    },
  };

  const bytes = await requestWithFailover(url, apiKey, JSON.stringify(requestBody));

  try {
    file.create();
    // expo-file-system 58: File.write is async, wait for it before resolving
    await file.write(bytes);
    return { audioUri: file.uri, duration: undefined };
  } catch (error) {
    await safeDeleteFile(file.uri);
    throw new Error(`Failed to save audio file: ${error}`);
  }
}

/**
 * Response headers normally arrive within about 1 s. A reused HTTP/3 (QUIC)
 * connection to api.fish.audio sometimes stalls with no headers at all, and every
 * request sharing that connection stalls too.
 */
export const FISH_HEADERS_TIMEOUT_MS = 3_000;

/** No headers in time, or the whole request ran out of time: worth another connection */
class FishStallError extends Error {}

/**
 * Two HTTP clients with separate native URLSessions, so separate connections:
 * React Native's XHR and expo/fetch. After a stall the other one is used,
 * for this request and the next ones, until it stalls in turn.
 */
type FishClient = 'xhr' | 'fetch';
let preferredClient: FishClient = 'xhr';

/** Test hook: start again from the XHR client */
export function resetFishClientForTests(): void {
  preferredClient = 'xhr';
}

async function requestWithFailover(url: string, apiKey: string, json: string): Promise<Uint8Array> {
  const first = preferredClient;
  try {
    return await requestVia(first, url, apiKey, json);
  } catch (error) {
    if (!(error instanceof FishStallError)) throw error;
    const other: FishClient = first === 'xhr' ? 'fetch' : 'xhr';
    preferredClient = other;
    console.warn(`[FishAudioAPI] ${first} stalled (${error.message}), retrying on ${other}`);
    // A second stall throws: TTSQueue retries later
    return requestVia(other, url, apiKey, json);
  }
}

async function requestVia(
  client: FishClient,
  url: string,
  apiKey: string,
  json: string
): Promise<Uint8Array> {
  const headers = {
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
    // The model is chosen by this header only; without it the API falls back to its newest model
    model: FISH_AUDIO_CONFIG.version,
  };
  const { status, buffer } =
    client === 'xhr' ? await requestViaXhr(url, headers, json) : await requestViaFetch(url, headers, json);

  if (status !== 200) {
    if (status === 401) reportKeyRejected('fish');
    let errorMessage = `Fish Audio API error: ${status}`;
    try {
      const errorText = new TextDecoder().decode(new Uint8Array(buffer));
      console.error(`[FishAudioAPI] Error response (${status}):`, errorText);
      errorMessage = `${errorMessage} - ${errorText}`;
    } catch (_e) {
      console.error('[FishAudioAPI] Could not parse error response');
    }
    throw new Error(errorMessage);
  }
  const bytes = new Uint8Array(buffer);
  if (bytes.length === 0) throw new Error('Received empty audio data from Fish Audio');
  return bytes;
}

interface RawResponse {
  status: number;
  buffer: ArrayBuffer;
}

// TEMP diagnostics: where a slow synthesis spends its time
function diag(client: FishClient, outcome: string, t0: number, headersMs: number, bytes: number): void {
  console.log(
    `[FishDiag] ${client} ${outcome} total=${Date.now() - t0}ms headers=${headersMs}ms bytes=${bytes}`
  );
}

function requestViaXhr(url: string, headers: Record<string, string>, json: string): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url, true);
    xhr.responseType = 'arraybuffer';
    xhr.timeout = FISH_REQUEST_TIMEOUT_MS;
    for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value);

    const t0 = Date.now();
    let headersMs = -1;
    let stalled = false;
    const headersTimer = setTimeout(() => {
      if (headersMs >= 0) return;
      stalled = true;
      xhr.abort();
    }, FISH_HEADERS_TIMEOUT_MS);

    xhr.onreadystatechange = () => {
      if (xhr.readyState >= 2 && headersMs < 0) {
        headersMs = Date.now() - t0;
        clearTimeout(headersTimer);
      }
    };
    xhr.onload = () => {
      clearTimeout(headersTimer);
      const buffer = (xhr.response as ArrayBuffer | null) ?? new ArrayBuffer(0);
      diag('xhr', `status=${xhr.status}`, t0, headersMs, buffer.byteLength);
      resolve({ status: xhr.status, buffer });
    };
    xhr.onerror = () => {
      clearTimeout(headersTimer);
      diag('xhr', 'error', t0, headersMs, 0);
      reject(new Error('Network request failed'));
    };
    xhr.ontimeout = () => {
      clearTimeout(headersTimer);
      diag('xhr', 'timeout', t0, headersMs, 0);
      reject(new FishStallError(`Fish Audio request timed out after ${FISH_REQUEST_TIMEOUT_MS} ms`));
    };
    xhr.onabort = () => {
      clearTimeout(headersTimer);
      diag('xhr', stalled ? 'no-headers' : 'aborted', t0, headersMs, 0);
      reject(
        stalled
          ? new FishStallError(`no response headers after ${FISH_HEADERS_TIMEOUT_MS} ms`)
          : new Error('Request was aborted')
      );
    };

    xhr.send(json);
  });
}

async function requestViaFetch(
  url: string,
  headers: Record<string, string>,
  json: string
): Promise<RawResponse> {
  const controller = new AbortController();
  const t0 = Date.now();
  let headersMs = -1;
  let stallReason: string | null = null;
  const headersTimer = setTimeout(() => {
    stallReason = `no response headers after ${FISH_HEADERS_TIMEOUT_MS} ms`;
    controller.abort();
  }, FISH_HEADERS_TIMEOUT_MS);
  const totalTimer = setTimeout(() => {
    stallReason = `Fish Audio request timed out after ${FISH_REQUEST_TIMEOUT_MS} ms`;
    controller.abort();
  }, FISH_REQUEST_TIMEOUT_MS);

  try {
    const response = await expoFetch(url, { method: 'POST', headers, body: json, signal: controller.signal });
    headersMs = Date.now() - t0;
    clearTimeout(headersTimer);
    const buffer = await response.arrayBuffer();
    diag('fetch', `status=${response.status}`, t0, headersMs, buffer.byteLength);
    return { status: response.status, buffer };
  } catch (error) {
    diag('fetch', stallReason ? 'stalled' : 'error', t0, headersMs, 0);
    if (stallReason) throw new FishStallError(stallReason);
    throw error instanceof Error ? error : new Error(String(error));
  } finally {
    clearTimeout(headersTimer);
    clearTimeout(totalTimer);
  }
}
