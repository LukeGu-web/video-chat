// src/types/speak/common.ts

/**
 * TTS Provider type
 */
export type TTSProviderType = 'expo' | 'fishaudio';

/**
 * TTS playback mode
 */
export type TTSMode = 'simple' | 'streaming';

/**
 * TTS queue item status
 */
export type TTSItemStatus =
  | 'pending'       // Waiting for synthesis
  | 'synthesizing'  // Currently synthesizing
  | 'ready'         // Ready to play
  | 'playing'       // Currently playing
  | 'completed'     // Playback completed
  | 'failed';       // Synthesis or playback failed

/**
 * TTS queue item
 */
export interface TTSQueueItem {
  id: string;
  text: string;
  status: TTSItemStatus;
  audioUri?: string;
  error?: string;
  retryCount?: number;
  options?: TTSSynthesisOptions; // Store synthesis options with the item
  displayText?: string; // Text for subtitles / lip sync when `text` holds voice tags
}

/**
 * TTS synthesis options
 */
export interface TTSSynthesisOptions {
  voiceId?: string;
  emotion?: string;
  language?: string;
  pitch?: number;
  rate?: number;
  animationHint?: string; // "laugh" | "speaking" | EmotionType — attached by useChatAI
  displayText?: string; // `text` without voice tags, shown to the user — attached by useChatAI
  /** SPIKE (offline gain): overrides the Fish Audio output format */
  format?: 'mp3' | 'wav';
}

/**
 * TTS synthesis result
 */
export interface TTSSynthesisResult {
  audioUri: string;
  duration?: number;
}

/**
 * Audio cache entry
 */
export interface AudioCacheEntry {
  uri: string;
  text: string;
  lastAccessed: number;
  size: number;
}

/**
 * TTS configuration
 */
export interface TTSConfig {
  provider: TTSProviderType;
  mode: TTSMode;
  maxConcurrentSynthesis?: number;
  maxRetries?: number;
  retryDelay?: number;
  enableCache?: boolean;
  fallbackToExpo?: boolean;
}
