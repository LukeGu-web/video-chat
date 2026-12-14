// src/capabilities/speak/fishAudioAPI.ts

import { File, Paths } from 'expo-file-system';
import { FISH_AUDIO_CONFIG, getFishAudioApiKey } from '../../constants/ai';
import { safeDeleteFile } from '../../utils/fileSystemHelpers';
import { TTSSynthesisOptions, TTSSynthesisResult } from '../../types/speak';
import { reportKeyRejected } from '../apiKeys/keyRejection';
import { sanitizeTextForTTS, applyEmotionPrefix } from './ttsText';

// Text cleaning lives in ttsText.ts; re-exported for existing imports
export { stripActionDescriptions, sanitizeTextForTTS, hasMeaningfulContent } from './ttsText';

/**
 * A sentence normally synthesizes in about 1 s. Without a cap one stalled request
 * (seen on device: about 27 s) holds the whole reply in "speaking" with no sound;
 * failing it lets TTSQueue retry.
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
  const fileName = `fishaudio_${Date.now()}_${Math.random()
    .toString(36)
    .substring(7)}.mp3`;
  const file = new File(Paths.document, fileName);

  const requestBody = {
    text: processedText,
    reference_id: referenceId,
    format: FISH_AUDIO_CONFIG.settings.format,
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

  try {
    file.create();
    const audioUri = await makeFishAudioRequest(url, apiKey, requestBody, file);
    return { audioUri, duration: undefined };
  } catch (error) {
    await safeDeleteFile(file.uri);
    throw error;
  }
}

/**
 * Make Fish Audio REST request
 * Uses arraybuffer response type for direct binary write
 */
async function makeFishAudioRequest(
  url: string,
  apiKey: string,
  body: object,
  file: File
): Promise<string> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url, true);
    xhr.responseType = 'arraybuffer';
    xhr.timeout = FISH_REQUEST_TIMEOUT_MS;

    xhr.setRequestHeader('Authorization', `Bearer ${apiKey}`);
    xhr.setRequestHeader('Content-Type', 'application/json');
    // The model is chosen by this header only; without it the API falls back to its newest model
    xhr.setRequestHeader('model', FISH_AUDIO_CONFIG.version);

    xhr.onload = async () => {
      if (xhr.status === 200) {
        try {
          const audioBytes = new Uint8Array(xhr.response as ArrayBuffer);
          if (audioBytes.length === 0) {
            throw new Error('Received empty audio data from Fish Audio');
          }
          // expo-file-system 58: File.write is async, wait for it before resolving
          await file.write(audioBytes);
          resolve(file.uri);
        } catch (error) {
          await safeDeleteFile(file.uri);
          reject(new Error(`Failed to save audio file: ${error}`));
        }
      } else {
        if (xhr.status === 401) reportKeyRejected('fish');
        let errorMessage = `Fish Audio API error: ${xhr.status}`;
        try {
          const errorText = new TextDecoder().decode(
            new Uint8Array(xhr.response as ArrayBuffer)
          );
          console.error(`[FishAudioAPI] Error response (${xhr.status}):`, errorText);
          errorMessage = `${errorMessage} - ${errorText}`;
        } catch (_e) {
          console.error('[FishAudioAPI] Could not parse error response');
        }
        await safeDeleteFile(file.uri);
        reject(new Error(errorMessage));
      }
    };

    xhr.onerror = async () => {
      await safeDeleteFile(file.uri);
      reject(new Error('Network request failed'));
    };

    xhr.ontimeout = async () => {
      await safeDeleteFile(file.uri);
      reject(new Error(`Fish Audio request timed out after ${FISH_REQUEST_TIMEOUT_MS} ms`));
    };

    xhr.onabort = async () => {
      await safeDeleteFile(file.uri);
      reject(new Error('Request was aborted'));
    };

    xhr.send(JSON.stringify(body));
  });
}
