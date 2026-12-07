/**
 * Takes photos when the user asks for a look: a phrase in the utterance ("这是什么",
 * an introduction) or the look_at_camera tool. Nothing is photographed or sent to
 * Claude on its own.
 */

import { useCallback, useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { useObservationStore } from '../../../store/observationStore';
import { safeDeleteFile } from '../../../utils/fileSystemHelpers';
import { captureGate } from './captureGate';
import { CAPTURE_TIMEOUT_MS } from './momentsConfig';
import { savePhoto } from './photoStorage';
import { freshCaptureTrigger } from './pickMoment';
import type { MomentTrigger } from './types';
import { withTimeout } from './withTimeout';

export interface UseVisualMomentsParams {
  /** Filled by PerceptionCamera: takes a photo now and resolves to a temporary file path */
  captureNowRef: { current: ((options?: { silent?: boolean }) => Promise<string | null>) | null };
  /** Names and aliases of known people without a clear avatar ("小雨来了" then takes a photo) */
  getNamesNeedingPhoto?: () => string[];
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
  /** Whether a photo can be taken now */
  getCameraReady: () => boolean;
}

export function useVisualMoments(params: UseVisualMomentsParams): UseVisualMomentsReturn {
  const paramsRef = useRef(params);
  paramsRef.current = params;

  /**
   * Takes, resizes and stores a photo as an observation entry; null when it failed.
   * Goes through the capture gate: silent photos not yet started wait, one in progress is
   * waited for first.
   */
  const capturePhoto = useCallback(
    async (trigger: MomentTrigger): Promise<AttachedMoment | null> => {
      if (!paramsRef.current.captureNowRef.current) return null;
      const momentId = `m${Date.now()}`;
      const tempUri = await captureGate.runUser(async () => {
        // Read again after any wait: the camera may have stopped meanwhile
        const capture = paramsRef.current.captureNowRef.current;
        if (!capture) return null;
        // A photo that arrives after the timeout is not used: delete its temporary file
        return withTimeout(capture(), CAPTURE_TIMEOUT_MS, (late) => {
          if (late) void safeDeleteFile(late);
        });
      });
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

  const getCameraReady = useCallback(() => paramsRef.current.captureNowRef.current !== null, []);

  return { takeForUtterance, captureForLook, getCameraReady };
}
