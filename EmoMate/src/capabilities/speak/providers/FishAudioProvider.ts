// src/capabilities/speak/providers/FishAudioProvider.ts

import {
  TTSProvider,
  TTSSynthesisOptions,
  TTSSynthesisResult,
} from '../../../types/speak';
import { synthesizeWithFishAudio } from '../fishAudioAPI';
import { getFishAudioApiKey } from '../../../constants/ai';
import { audioModeManager } from '../../../utils/audioModeManager';
import { playAudioFile, stopAudioPlayback } from './nativeAudioPlayer';

/**
 * Fish Audio TTS Provider
 * Implements TTSProvider interface using the Fish Audio model in ai-model-config.json.
 * Audio is played natively with expo-audio (one app-wide player, see nativeAudioPlayer).
 * Fish Audio s3-pro output is loud enough at normal system volume without extra gain;
 * offlineGain.ts can amplify a WAV before playback if that ever changes.
 */
export class FishAudioProvider implements TTSProvider {
  readonly name = 'fishaudio';
  private isCancelled = false;

  async isAvailable(): Promise<boolean> {
    const apiKey = getFishAudioApiKey();
    return !!apiKey;
  }

  async synthesize(
    text: string,
    options?: TTSSynthesisOptions
  ): Promise<TTSSynthesisResult> {
    return synthesizeWithFishAudio(text, options);
  }

  async play(
    audioUri: string,
    callbacks?: {
      onStart?: () => void;
      onEnd?: () => void;
      onError?: (error: Error) => void;
    }
  ): Promise<void> {
    this.isCancelled = false;
    let playbackFailed = false;

    try {
      // Ensure audio routes through speaker, not earpiece
      await audioModeManager.setPlaybackMode();

      if (this.isCancelled) return;

      await playAudioFile(audioUri, {
        onStart: () => {
          console.log('[FishAudioProvider] ▶️ Playback started');
          callbacks?.onStart?.();
        },
        onEnd: () => {
          console.log('[FishAudioProvider] ✅ Playback finished');
          callbacks?.onEnd?.();
        },
        onError: (error) => {
          console.error('[FishAudioProvider] ❌ Playback error:', error);
          playbackFailed = true;
          callbacks?.onError?.(error);
        },
      });
    } catch (error) {
      if (this.isCancelled) return;
      const err = error instanceof Error ? error : new Error(String(error));
      // Playback errors already went to callbacks.onError; only report setup errors here
      if (!playbackFailed) callbacks?.onError?.(err);
      throw err;
    }
  }

  async stop(): Promise<void> {
    console.log('[FishAudioProvider] 🛑 Stopping playback');
    this.isCancelled = true;
    stopAudioPlayback();
  }

  async cleanup(): Promise<void> {
    console.log('[FishAudioProvider] 🧹 Cleanup');
    this.isCancelled = true;
    stopAudioPlayback();
  }
}
