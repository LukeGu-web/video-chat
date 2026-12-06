/**
 * Takes photos when the user asks for a look: a phrase in the utterance ("这是什么",
 * an introduction) or the look_at_camera tool. Nothing is photographed or sent to
 * Claude on its own.
 */

import { useCallback, useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { useObservationStore } from '../../../store/observationStore';
import { CAPTURE_TIMEOUT_MS } from './momentsConfig';
import { savePhoto } from './photoStorage';
import { freshCaptureTrigger } from './pickMoment';
import type { MomentTrigger } from './types';
import { withTimeout } from './withTimeout';
import { safeDeleteFile } from '../../../utils/fileSystemHelpers';

export interface UseVisualMomentsParams {
  /** Filled by PerceptionCamera: takes a photo now and resolves to a temporary file path */
  captureNowRef: { current: ((options?: { silent?: boolean }) => Promise<string | null>) | null };
  /** Names and aliases of known people without a clear avatar ("小雨来了" then takes a photo) */
  getNamesNeedingPhoto?: () => string[];
  /** Saves a temporary photo as an avatar of the main user; resolves true when kept */
  saveSelfAvatar?: (tempUri: string) => Promise<boolean>;
}

export interface AttachedMoment {
  momentId: string;
  base64: string;
}

export interface UseVisualMomentsReturn {
  /** A photo for an utterance that asks for one; null when it does not or the photo failed */
  takeForUtterance: (args: { text: string }) => Promise<AttachedMoment | null>;
  /** Photo for the look_at_camera tool, taken now as 'asked' */
  captureForLook: () => Promise<AttachedMoment | null>;
  /** Takes a photo for the main user's avatar (not an observation, never sent to Claude); true when kept */
  captureSelfAvatar: () => Promise<boolean>;
  /** Whether a photo can be taken now */
  getCameraReady: () => boolean;
}

export function useVisualMoments(params: UseVisualMomentsParams): UseVisualMomentsReturn {
  const paramsRef = useRef(params);
  paramsRef.current = params;

  /** Takes, resizes and stores a photo as an observation entry; null when it failed */
  const capturePhoto = useCallback(
    async (trigger: MomentTrigger): Promise<AttachedMoment | null> => {
      const capture = paramsRef.current.captureNowRef.current;
      if (!capture) return null;
      const momentId = `m${Date.now()}`;
      const tempUri = await withTimeout(capture(), CAPTURE_TIMEOUT_MS);
      if (!tempUri) return null;
      const saved = await withTimeout(savePhoto(tempUri, momentId), CAPTURE_TIMEOUT_MS);
      if (!saved) return null;
      useObservationStore
        .getState()
        .addEntry({ id: momentId, trigger, photoUri: saved.uri, createdAt: Date.now() });
      return { momentId, base64: saved.base64 };
    },
    []
  );

  // A trip to the background ends the chat session
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'background') useObservationStore.getState().endSession();
    });
    return () => sub.remove();
  }, []);

  const takeForUtterance = useCallback(
    async (args: { text: string }): Promise<AttachedMoment | null> => {
      const trigger = freshCaptureTrigger({
        text: args.text,
        namesNeedingPhoto: paramsRef.current.getNamesNeedingPhoto?.() ?? [],
      });
      return trigger ? capturePhoto(trigger) : null;
    },
    [capturePhoto]
  );

  const captureForLook = useCallback(() => capturePhoto('asked'), [capturePhoto]);

  const captureSelfAvatar = useCallback(async (): Promise<boolean> => {
    const { captureNowRef, saveSelfAvatar } = paramsRef.current;
    const capture = captureNowRef.current;
    if (!capture || !saveSelfAvatar) return false;
    const tempUri = await withTimeout(capture(), CAPTURE_TIMEOUT_MS);
    if (!tempUri) return false;
    try {
      return await saveSelfAvatar(tempUri);
    } finally {
      void safeDeleteFile(tempUri);
    }
  }, []);

  const getCameraReady = useCallback(() => paramsRef.current.captureNowRef.current !== null, []);

  return { takeForUtterance, captureForLook, captureSelfAvatar, getCameraReady };
}
