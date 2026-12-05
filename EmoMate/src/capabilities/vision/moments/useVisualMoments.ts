/**
 * Runs the visual moment state machine against the camera: feeds it camera flips and
 * face presence, takes photos when it asks, observes unused photos in the background,
 * and hands the right photo to an utterance.
 */

import { useCallback, useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { useObservationStore } from '../../../store/observationStore';
import { debugLog } from '../../../utils/debug';
import { describePhotoBriefly } from './backgroundObservation';
import { CAPTURE_TIMEOUT_MS, MAX_BACKGROUND_OBSERVATIONS } from './momentsConfig';
import { readPhotoBase64, savePhoto } from './photoStorage';
import { freshCaptureTrigger, pickMomentForUtterance } from './pickMoment';
import type { CameraPosition, MomentTrigger } from './types';
import {
  initialVisualMomentState,
  visualMomentReducer,
  type MomentTimer,
  type VisualMomentEffect,
  type VisualMomentEvent,
  type VisualMomentState,
} from './visualMomentMachine';
import { withTimeout } from './withTimeout';
import { safeDeleteFile } from '../../../utils/fileSystemHelpers';

export interface UseVisualMomentsParams {
  apiKey: string | null;
  /** Filled by PerceptionCamera: takes a photo now and resolves to a temporary file path */
  captureNowRef: { current: (() => Promise<string | null>) | null };
  /** Names and aliases of known people without a clear avatar ("小雨来了" then takes a photo) */
  getNamesNeedingPhoto?: () => string[];
  /** Saves a temporary photo as an avatar of the main user; resolves true when kept */
  saveSelfAvatar?: (tempUri: string) => Promise<boolean>;
  /** Checked on the phone before an unused photo is observed by Claude; false skips it */
  shouldObserve?: (photo: { photoUri: string; trigger: MomentTrigger }) => Promise<boolean>;
}

export interface AttachedMoment {
  momentId: string;
  base64: string;
}

export interface UseVisualMomentsReturn {
  onCameraPositionChange: (position: CameraPosition) => void;
  onFacePresenceChange: (present: boolean) => void;
  /** The photo that belongs to an utterance, taking one now if needed; null when there is none */
  takeForUtterance: (args: {
    text: string;
    startedAt: number;
    endedAt: number;
  }) => Promise<AttachedMoment | null>;
  /** Photo for the look_at_camera tool: taken now as 'asked' and marked used right away */
  captureForLook: () => Promise<AttachedMoment | null>;
  /** Takes a photo for the main user's avatar (not an observation, never sent to Claude); true when kept */
  captureSelfAvatar: () => Promise<boolean>;
  /** Current camera position and whether a photo can be taken now */
  getCameraState: () => { position: CameraPosition; cameraReady: boolean };
}

export function useVisualMoments(params: UseVisualMomentsParams): UseVisualMomentsReturn {
  const stateRef = useRef<VisualMomentState>(initialVisualMomentState);
  const timersRef = useRef<Map<MomentTimer, ReturnType<typeof setTimeout>>>(new Map());
  const paramsRef = useRef(params);
  paramsRef.current = params;
  // Background observations started per session (includes ones still in flight)
  const backgroundCountRef = useRef<{ sessionId: string; count: number }>({ sessionId: '', count: 0 });
  const dispatchRef = useRef<(event: VisualMomentEvent) => void>(() => {});

  /** Takes, resizes and stores a photo; resolves to its stored uri or null */
  const capturePhoto = useCallback(
    async (momentId: string, trigger: MomentTrigger): Promise<{ uri: string; base64: string } | null> => {
      const capture = paramsRef.current.captureNowRef.current;
      if (!capture) return null;
      const tempUri = await withTimeout(capture(), CAPTURE_TIMEOUT_MS);
      if (!tempUri) return null;
      const saved = await withTimeout(savePhoto(tempUri, momentId), CAPTURE_TIMEOUT_MS);
      if (!saved) return null;
      const createdAt = Date.now();
      useObservationStore.getState().addEntry({ id: momentId, trigger, photoUri: saved.uri, createdAt });
      dispatchRef.current({ type: 'PHOTO_CAPTURED', momentId, trigger, photoUri: saved.uri, now: createdAt });
      return saved;
    },
    []
  );

  const observeInBackground = useCallback(async (momentId: string) => {
    const store = useObservationStore.getState();
    const { sessionId } = store.session;
    if (backgroundCountRef.current.sessionId !== sessionId) {
      backgroundCountRef.current = { sessionId, count: 0 };
    }
    const apiKey = paramsRef.current.apiKey;
    const entry = store.entries.find((e) => e.id === momentId);
    if (!apiKey || !entry || !entry.trigger || backgroundCountRef.current.count >= MAX_BACKGROUND_OBSERVATIONS) return;
    const shouldObserve = paramsRef.current.shouldObserve;
    if (shouldObserve && !(await shouldObserve({ photoUri: entry.photoUri, trigger: entry.trigger }))) {
      debugLog('VisualMoments', `No background observation for ${momentId}: handled on the phone`);
      return;
    }
    backgroundCountRef.current.count += 1;
    try {
      const base64 = await readPhotoBase64(entry.photoUri);
      const text = await describePhotoBriefly(base64, apiKey);
      useObservationStore.getState().setObservation(momentId, text, 'background');
      debugLog('VisualMoments', `Background observation for ${momentId}: ${text ?? '(nothing)'}`);
    } catch (error) {
      debugLog('VisualMoments', 'Background observation failed', error);
    }
  }, []);

  const runEffect = useCallback(
    (effect: VisualMomentEffect) => {
      switch (effect.type) {
        case 'capture':
          capturePhoto(effect.momentId, effect.trigger)
            .then((saved) => {
              if (!saved) dispatchRef.current({ type: 'PHOTO_FAILED', momentId: effect.momentId });
            })
            .catch(() => dispatchRef.current({ type: 'PHOTO_FAILED', momentId: effect.momentId }));
          break;
        case 'scheduleTimer': {
          const existing = timersRef.current.get(effect.timer);
          if (existing) clearTimeout(existing);
          timersRef.current.set(
            effect.timer,
            setTimeout(() => {
              timersRef.current.delete(effect.timer);
              dispatchRef.current({ type: 'TIMER_FIRED', timer: effect.timer, now: Date.now() });
            }, effect.delayMs)
          );
          break;
        }
        case 'clearTimer': {
          const existing = timersRef.current.get(effect.timer);
          if (existing) clearTimeout(existing);
          timersRef.current.delete(effect.timer);
          break;
        }
        case 'observeInBackground':
          void observeInBackground(effect.momentId);
          break;
      }
    },
    [capturePhoto, observeInBackground]
  );

  const dispatch = useCallback(
    (event: VisualMomentEvent) => {
      const result = visualMomentReducer(stateRef.current, event);
      stateRef.current = result.state;
      result.effects.forEach(runEffect);
    },
    [runEffect]
  );
  dispatchRef.current = dispatch;

  // A trip to the background ends the chat session
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'background') useObservationStore.getState().endSession();
    });
    return () => sub.remove();
  }, []);

  // Clear timers on unmount
  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((t) => clearTimeout(t));
      timers.clear();
    };
  }, []);

  const onCameraPositionChange = useCallback(
    (position: CameraPosition) => {
      if (position === stateRef.current.position) return;
      dispatch({ type: 'CAMERA_FLIPPED', position, now: Date.now() });
    },
    [dispatch]
  );

  const onFacePresenceChange = useCallback(
    (present: boolean) => dispatch({ type: 'FACE_PRESENCE', present, now: Date.now() }),
    [dispatch]
  );

  const takeForUtterance = useCallback(
    async (args: { text: string; startedAt: number; endedAt: number }): Promise<AttachedMoment | null> => {
      const state = stateRef.current;
      const picked = pickMomentForUtterance(state.moments, args.startedAt, args.endedAt);
      const trigger = freshCaptureTrigger({
        position: state.position,
        text: args.text,
        picked,
        namesNeedingPhoto: paramsRef.current.getNamesNeedingPhoto?.() ?? [],
      });

      if (picked) {
        dispatch({ type: 'MOMENT_USED', momentId: picked.id });
        const base64 = await withTimeout(readPhotoBase64(picked.photoUri), CAPTURE_TIMEOUT_MS);
        return base64 ? { momentId: picked.id, base64 } : null;
      }
      if (!trigger) return null;

      const momentId = `m${Date.now()}`;
      const saved = await capturePhoto(momentId, trigger);
      if (!saved) return null;
      dispatch({ type: 'MOMENT_USED', momentId });
      return { momentId, base64: saved.base64 };
    },
    [capturePhoto, dispatch]
  );

  const captureForLook = useCallback(async (): Promise<AttachedMoment | null> => {
    const momentId = `m${Date.now()}`;
    const saved = await capturePhoto(momentId, 'asked');
    if (!saved) return null;
    // Used by this turn, so no background observation
    dispatch({ type: 'MOMENT_USED', momentId });
    return { momentId, base64: saved.base64 };
  }, [capturePhoto, dispatch]);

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

  const getCameraState = useCallback(
    () => ({
      position: stateRef.current.position,
      cameraReady: paramsRef.current.captureNowRef.current !== null,
    }),
    []
  );

  return {
    onCameraPositionChange,
    onFacePresenceChange,
    takeForUtterance,
    captureForLook,
    captureSelfAvatar,
    getCameraState,
  };
}
