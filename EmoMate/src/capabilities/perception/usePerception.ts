/**
 * Perception orchestrator: turns camera snapshots into the live scene.
 *
 * - faces go to the track reducer, objects (detector runs only) to the object reducer
 * - new unrecognized tracks trigger one recognition photo at a time (useFaceRecognition)
 * - every event is written to the observation log with people named from the session faces
 * - the user's stabilized facial emotion drives the avatar
 * - the scene facts and the people in view feed the next turn's frame block
 * - debug mode publishes tracks and object boxes for the overlay (throttled)
 *
 * All state lives in refs: snapshots arrive several times a second and nothing here renders.
 */
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { AppState } from 'react-native';
import { useObservationStore } from '../../store/observationStore';
import { usePeopleStore } from '../../store/peopleStore';
import { usePerceptionDebugStore } from '../../store/perceptionDebugStore';
import type { EmotionType } from '../../types/emotion';
import { debugLog, isDebugMode } from '../../utils/debug';
import { currentSessionState } from '../people/recognition/recognitionStore';
import type { UseFaceRecognitionReturn } from '../people/recognition/useFaceRecognition';
import { describeEvent } from './eventText';
import { frameRecDebug } from './frameRecDebug';
import { initialObjectState, objectsInView, onObjects, type ObjectState } from './objectReducer';
import { DEBUG_OVERLAY_INTERVAL_MS, OBJECT_GONE_MS } from './perceptionConfig';
import {
  lookBlockedByTracks,
  nameForFace,
  presentFacesFromTracks,
  trackableFaces,
  unrecognizedOthersCount,
  userEmotionFromTracks,
  type PresentFace,
} from './presentPeople';
import {
  initialTrackState,
  onCameraFlipped,
  onFaces,
  onRecognitionSkipped,
  onRecognitionStarted,
  onRecognized,
  type TrackState,
} from './trackReducer';
import type { CameraPosition, FrameSnapshot, ObjectDetection, PerceptionEventDraft } from './types';

const TAG = 'Perception';

export interface UsePerceptionParams {
  recognition: Pick<UseFaceRecognitionReturn, 'recognizeNow' | 'isRecognizing'>;
  /** The user's stabilized facial emotion when it changes; null once when the user is no longer in view (clear) */
  onUserEmotion: (e: EmotionType | null) => void;
  /** Camera running (screen focused); when false the scene is forgotten without events */
  isActive?: boolean;
}

/** What the camera sees right now, for the frame block of the prompt */
export interface SceneFacts {
  camera: CameraPosition;
  /** The user's stabilized facial emotion */
  faceEmotion: EmotionType | null;
  objects: string[];
  /** Tracked people other than the user who were not recognized */
  unrecognizedOthers: number;
}

export interface UsePerceptionReturn {
  onSnapshot: (s: FrameSnapshot) => void;
  onCameraPositionChange: (p: CameraPosition) => void;
  getPosition: () => CameraPosition;
  /** Camera running with a recent frame: the scene (and who is in view) is known */
  isFresh: () => boolean;
  /** A tracked face that is not the user */
  lookBlockedByPeople: () => boolean;
  presentFaces: () => PresentFace[];
  /** Facts of the current frame; null when the scene is not fresh */
  sceneFacts: () => SceneFacts | null;
}

function nameOf(faceLabel: string): string {
  return nameForFace(faceLabel, currentSessionState().faces, usePeopleStore.getState().people);
}

export function usePerception(params: UsePerceptionParams): UsePerceptionReturn {
  const paramsRef = useRef(params);
  paramsRef.current = params;
  const isActive = params.isActive ?? true;
  const debug = isDebugMode();

  const tracksRef = useRef<TrackState>(initialTrackState);
  const objectsRef = useRef<ObjectState>(initialObjectState);
  const lastDetectionsRef = useRef<ObjectDetection[]>([]);
  const lastSnapshotAtRef = useRef(0);
  const activeRef = useRef(isActive);
  // Bumped whenever the scene is forgotten (flip, inactive, gap): late recognition results are dropped
  const epochRef = useRef(0);
  const recognizingRef = useRef(false);
  // undefined = nothing sent yet
  const lastUserEmotionRef = useRef<EmotionType | null | undefined>(undefined);
  const lastDebugAtRef = useRef(0);

  const logEvents = useCallback((events: PerceptionEventDraft[]) => {
    const store = useObservationStore.getState();
    for (const e of events) {
      const text = describeEvent(e, nameOf);
      const entry = store.addEvent({ type: e.type, subjectKey: e.subjectKey, text, at: e.at });
      debugLog(TAG, `event ${e.type} ${e.subjectKey}: ${text}${entry ? ` -> ${entry.label}` : ' (not logged)'}`);
    }
  }, []);

  const syncUserEmotion = useCallback(() => {
    const emotion = userEmotionFromTracks(tracksRef.current.tracks);
    if (emotion === lastUserEmotionRef.current) return;
    lastUserEmotionRef.current = emotion;
    debugLog(TAG, `user emotion -> ${emotion}`);
    paramsRef.current.onUserEmotion(emotion);
  }, []);

  /** Forget everyone and everything in view without events */
  const forgetScene = useCallback(
    (reason: string) => {
      tracksRef.current = { ...initialTrackState, position: tracksRef.current.position };
      objectsRef.current = initialObjectState;
      lastDetectionsRef.current = [];
      epochRef.current++;
      debugLog(TAG, `scene reset (${reason})`);
      // The user is no longer in view: clear the avatar's facial emotion
      syncUserEmotion();
    },
    [syncUserEmotion]
  );

  const publishDebug = useCallback(
    (now: number, force = false) => {
      if (!debug) return;
      if (!force && now - lastDebugAtRef.current < DEBUG_OVERLAY_INTERVAL_MS) return;
      lastDebugAtRef.current = now;
      const { position, tracks } = tracksRef.current;
      usePerceptionDebugStore.getState().set({
        position,
        tracks: tracks.map((t) => ({
          trackingId: t.trackingId,
          box: t.box,
          isMe: t.isMe,
          faceLabel: t.faceLabel,
          name: t.faceLabel === null ? null : nameOf(t.faceLabel),
          emotion: t.emotion.current,
          recognizing: t.recognizing,
        })),
        objects: lastDetectionsRef.current,
        at: now,
      });
    },
    [debug]
  );

  const flipTo = useCallback(
    (position: CameraPosition, now: number) => {
      if (position === tracksRef.current.position) return;
      const r = onCameraFlipped(tracksRef.current, position, now);
      tracksRef.current = r.state;
      // What was in view belongs to the other camera: no "gone" events for it
      objectsRef.current = initialObjectState;
      lastDetectionsRef.current = [];
      epochRef.current++;
      debugLog(TAG, `camera flipped to ${position}`);
      logEvents(r.events);
      syncUserEmotion();
    },
    [logEvents, syncUserEmotion]
  );

  const startRecognition = useCallback(
    (ids: number[]) => {
      // Recognizer busy (e.g. a turn photo): do not even start, the tracks ask again later
      if (paramsRef.current.recognition.isRecognizing()) return;
      recognizingRef.current = true;
      tracksRef.current = onRecognitionStarted(tracksRef.current, ids);
      const position = tracksRef.current.position;
      const epoch = epochRef.current;
      debugLog(TAG, `recognize tracks ${JSON.stringify(ids)} (${position})`);
      void paramsRef.current.recognition
        .recognizeNow(position)
        .catch(() => null)
        .then((faces) => {
          recognizingRef.current = false;
          if (epoch !== epochRef.current) {
            // Tracks from before a flip or reset are gone; new tracks never had the flag set
            debugLog(TAG, `recognition result dropped (scene changed)`);
            return;
          }
          if (faces === 'busy') {
            // Nothing was tried: no attempt used
            debugLog(TAG, `recognition for ${JSON.stringify(ids)} skipped (busy)`);
            tracksRef.current = onRecognitionSkipped(tracksRef.current, ids);
            return;
          }
          debugLog(
            TAG,
            `recognition for ${JSON.stringify(ids)}: ${faces === null ? 'failed/busy' : JSON.stringify(faces.map((f) => ({ label: f.faceLabel, me: f.isMe, c: [f.center.x.toFixed(2), f.center.y.toFixed(2)] })))}`
          );
          const r = onRecognized(tracksRef.current, ids, faces, Date.now());
          tracksRef.current = r.state;
          logEvents(r.events);
          syncUserEmotion();
          publishDebug(Date.now(), true);
        });
    },
    [logEvents, syncUserEmotion, publishDebug]
  );

  const onSnapshot = useCallback(
    (s: FrameSnapshot) => {
      if (!activeRef.current) return;
      // Flips come only from onCameraPositionChange; a queued frame of the other camera is stale
      if (s.position !== tracksRef.current.position) return;
      const now = s.at;
      // The camera was off for a while (background, blur): what was in view is stale
      if (lastSnapshotAtRef.current > 0 && now - lastSnapshotAtRef.current > OBJECT_GONE_MS) {
        forgetScene('gap');
      }
      lastSnapshotAtRef.current = now;

      const faces = onFaces(tracksRef.current, trackableFaces(s.faces), now);
      tracksRef.current = faces.state;
      if (debug) frameRecDebug(s.faces, faces.state.tracks, now);
      const events = [...faces.events];
      if (s.objects !== null) {
        const objects = onObjects(objectsRef.current, s.objects, now);
        objectsRef.current = objects.state;
        lastDetectionsRef.current = s.objects;
        events.push(...objects.events);
      }
      logEvents(events);
      syncUserEmotion();
      if (faces.recognize.length > 0 && !recognizingRef.current) startRecognition(faces.recognize);
      publishDebug(now);
    },
    [forgetScene, logEvents, syncUserEmotion, startRecognition, publishDebug, debug]
  );

  const onCameraPositionChange = useCallback(
    (position: CameraPosition) => flipTo(position, Date.now()),
    [flipTo]
  );

  // Camera stopped (screen blurred): forget the scene so nothing stale survives
  useEffect(() => {
    activeRef.current = isActive;
    if (!isActive) {
      forgetScene('inactive');
      lastSnapshotAtRef.current = 0;
      if (debug) usePerceptionDebugStore.getState().set(null);
    }
  }, [isActive, forgetScene, debug]);

  // App in the background: the camera stops and the chat session ends
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next !== 'background') return;
      forgetScene('background');
      lastSnapshotAtRef.current = 0;
    });
    return () => sub.remove();
  }, [forgetScene]);

  /** Camera running and a recent frame: the tracked scene is current */
  const isFresh = useCallback(
    () => activeRef.current && Date.now() - lastSnapshotAtRef.current <= OBJECT_GONE_MS,
    []
  );
  const getPosition = useCallback(() => tracksRef.current.position, []);
  const lookBlockedByPeople = useCallback(
    () => isFresh() && lookBlockedByTracks(tracksRef.current.tracks),
    [isFresh]
  );
  const presentFaces = useCallback(
    () => (isFresh() ? presentFacesFromTracks(tracksRef.current.tracks) : []),
    [isFresh]
  );

  const sceneFacts = useCallback((): SceneFacts | null => {
    // Camera not running or no recent frame: nothing current to describe
    if (!isFresh()) return null;
    return {
      camera: tracksRef.current.position,
      faceEmotion: userEmotionFromTracks(tracksRef.current.tracks),
      objects: objectsInView(objectsRef.current),
      unrecognizedOthers: unrecognizedOthersCount(tracksRef.current.tracks),
    };
  }, [isFresh]);

  return useMemo(
    () => ({ onSnapshot, onCameraPositionChange, getPosition, isFresh, lookBlockedByPeople, presentFaces, sceneFacts }),
    [onSnapshot, onCameraPositionChange, getPosition, isFresh, lookBlockedByPeople, presentFaces, sceneFacts]
  );
}
