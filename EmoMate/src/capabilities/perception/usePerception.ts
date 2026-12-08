/**
 * Perception orchestrator: turns camera snapshots into the live scene.
 *
 * - faces go to the track reducer, objects (detector runs only) to the object reducer
 * - frame recognition: face embeddings accumulate per track; one track at a time is judged
 *   against the avatar gallery and bound to the user, a person or a stranger (only this
 *   sets isMe; an unbound track never drives the avatar)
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
import {
  addSamples,
  averageSamples,
  classifyFrame,
  decide,
  dueTracks,
  resetFrameRec,
  setDecided,
  type Binding,
  type FrameRecState,
} from '../people/recognition/frameRecognition';
import { galleryHasMe } from '../people/recognition/classify';
import { getGallery } from '../people/recognition/gallerySync';
import { currentSessionState } from '../people/recognition/recognitionStore';
import type { UseFaceRecognitionReturn } from '../people/recognition/useFaceRecognition';
import { describeEvent } from './eventText';
import { frameRecDebug } from './frameRecDebug';
import { initialObjectState, objectsInView, onObjects, type ObjectState } from './objectReducer';
import { DEBUG_OVERLAY_INTERVAL_MS, OBJECT_GONE_MS } from './perceptionConfig';
import {
  lookBlockedByTracks,
  meAloneInTracks,
  nameForFace,
  presentFacesFromTracks,
  trackableFaces,
  unrecognizedOthersCount,
  userEmotionFromTracks,
  type PresentFace,
} from './presentPeople';
import {
  applyBinding,
  claimTrackAsMe,
  clearFaceLabels,
  initialTrackState,
  meTakenByOther,
  onCameraFlipped,
  onFaces,
  type TrackState,
} from './trackReducer';
import type { CameraPosition, FrameSnapshot, ObjectDetection, PerceptionEventDraft } from './types';

const TAG = 'Perception';

export interface UsePerceptionParams {
  recognition: Pick<UseFaceRecognitionReturn, 'recognizeFrame'>;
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
  /** Exactly one face in the current fresh frame and its track is the user; false when not fresh */
  meAlone: () => boolean;
  /**
   * The user's averaged frame embedding (newest samples, else the average of the last check);
   * null when the scene is not fresh or the user is not tracked
   */
  meEmbedding: () => Float32Array | null;
  /** A track confirmed as the user is in the current fresh frame */
  meInView: () => boolean;
  /** Every tracked face with how long it has been in view (first meeting); null when not fresh */
  trackedFaces: () => {
    position: CameraPosition;
    faces: { label: string | null; isMe: boolean; sinceMs: number }[];
  } | null;
  /**
   * First meeting (after the first avatar of the user was saved): the track holding the session
   * face `label` becomes the user (no person-left for the label); false when no track holds it
   */
  bindMe: (label: string) => boolean;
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
  // Bumped whenever the scene is forgotten (flip, inactive, gap); frame recognition starts over
  const epochRef = useRef(0);
  const frameRecRef = useRef<FrameRecState>(resetFrameRec(0));
  // Average used at each track's last check (a check empties the samples); same epoch as frameRecRef
  const lastAverageRef = useRef<{ epoch: number; byTrack: Record<number, Float32Array> }>({ epoch: 0, byTrack: {} });
  // Chat session the track labels belong to (null before the first check)
  const labelSessionRef = useRef<string | null>(null);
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
      frameRecRef.current = resetFrameRec(epochRef.current);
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
      frameRecRef.current = resetFrameRec(epochRef.current);
      debugLog(TAG, `camera flipped to ${position}`);
      logEvents(r.events);
      syncUserEmotion();
    },
    [logEvents, syncUserEmotion]
  );

  /**
   * Labels belong to one chat session: when it changed, every track forgets its label
   * (no events) and frame recognition starts over. Returns true when that happened.
   */
  const checkSession = useCallback((): boolean => {
    const sessionId = currentSessionState().sessionId;
    const previous = labelSessionRef.current;
    labelSessionRef.current = sessionId;
    if (previous === null || previous === sessionId) return false;
    tracksRef.current = clearFaceLabels(tracksRef.current);
    frameRecRef.current = resetFrameRec(epochRef.current);
    debugLog(TAG, `chat session changed (${previous} -> ${sessionId}): labels cleared`);
    return true;
  }, []);

  /** Accumulate this frame's embeddings, judge at most one track and bind it when its verdict changed */
  const recognizeFrames = useCallback(
    (faces: FrameSnapshot['faces'], now: number): PerceptionEventDraft[] => {
      // Every tracked id (not only the faces of this frame): tracks missing from the list lose their state
      const liveIds = tracksRef.current.tracks.map((t) => t.trackingId);
      frameRecRef.current = addSamples(frameRecRef.current, faces, liveIds);
      const [trackingId] = dueTracks(frameRecRef.current, faces.length, now);
      if (trackingId === undefined) return [];
      const avg = averageSamples(frameRecRef.current.byTrack[trackingId]);
      const epoch = frameRecRef.current.epoch;
      const kept = lastAverageRef.current.epoch === epoch ? lastAverageRef.current.byTrack : {};
      lastAverageRef.current = { epoch, byTrack: { ...kept, [trackingId]: avg } };
      const gallery = getGallery();
      const verdict = classifyFrame(avg, gallery);
      // The gallery has no avatar of the main user yet: a track bound as the user at the first
      // meeting keeps that binding (its avatar was just saved and the gallery picks it up after
      // a debounce and an embedding run; if that fails, the binding still holds for this visit)
      // At most one track is the user: with another one already bound, a user verdict is a maybe
      const decided = decide(frameRecRef.current, trackingId, verdict, now, {
        protectMe: !galleryHasMe(gallery),
        meTaken: meTakenByOther(tracksRef.current, trackingId),
      });
      frameRecRef.current = decided.state;
      const binding: Binding | null = decided.changed;
      if (!binding) return [];
      // Someone appearing counts as activity: a long-idle session starts over here, before
      // the label is taken, so the label and the events belong to the same session
      useObservationStore.getState().touch(now);
      // The session changed: this verdict is dropped with the rest, the track is judged again
      if (checkSession()) return [];
      const label = binding.kind === 'me' ? null : paramsRef.current.recognition.recognizeFrame(verdict, avg);
      if (debug) {
        const target = binding.kind === 'me' ? 'me' : binding.kind === 'stranger' ? `${label ?? '-'} (stranger)` : (label ?? '-');
        debugLog('FrameRec', `bind #${trackingId} -> ${target}`);
      }
      const r = applyBinding(tracksRef.current, trackingId, binding, label, now);
      tracksRef.current = r.state;
      return r.events;
    },
    [checkSession, debug]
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

      // Before the reducers run, so no event of this frame carries a label of an old session
      checkSession();
      const trackable = trackableFaces(s.faces);
      const faces = onFaces(tracksRef.current, trackable, now);
      tracksRef.current = faces.state;
      const events = [...faces.events, ...recognizeFrames(trackable, now)];
      if (debug) frameRecDebug(s.faces, tracksRef.current.tracks, now);
      if (s.objects !== null) {
        const objects = onObjects(objectsRef.current, s.objects, now);
        objectsRef.current = objects.state;
        lastDetectionsRef.current = s.objects;
        events.push(...objects.events);
      }
      logEvents(events);
      syncUserEmotion();
      publishDebug(now);
    },
    [forgetScene, checkSession, logEvents, syncUserEmotion, recognizeFrames, publishDebug, debug]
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

  const meAlone = useCallback(() => isFresh() && meAloneInTracks(tracksRef.current.tracks), [isFresh]);

  const meEmbedding = useCallback((): Float32Array | null => {
    if (!isFresh()) return null;
    const me = tracksRef.current.tracks.find((t) => t.isMe);
    if (!me) return null;
    const rec = frameRecRef.current.byTrack[me.trackingId];
    if (rec && rec.samples.length > 0) return averageSamples(rec);
    const last = lastAverageRef.current;
    return last.epoch === frameRecRef.current.epoch ? (last.byTrack[me.trackingId] ?? null) : null;
  }, [isFresh]);

  const meInView = useCallback(() => isFresh() && tracksRef.current.tracks.some((t) => t.isMe), [isFresh]);

  const trackedFaces = useCallback(() => {
    if (!isFresh()) return null;
    const now = Date.now();
    const { position, tracks } = tracksRef.current;
    return {
      position,
      faces: tracks.map((t) => ({ label: t.faceLabel, isMe: t.isMe, sinceMs: now - t.firstSeenAt })),
    };
  }, [isFresh]);

  const bindMe = useCallback(
    (label: string): boolean => {
      const now = Date.now();
      const r = claimTrackAsMe(tracksRef.current, label, now);
      if (r.trackingId === null) return false;
      tracksRef.current = r.state;
      // Frame recognition agrees, so a later recheck neither needs confirmations nor rebinds away
      frameRecRef.current = setDecided(frameRecRef.current, r.trackingId, { kind: 'me' }, now);
      debugLog(TAG, `first meeting: #${r.trackingId} (${label}) is the user`);
      syncUserEmotion();
      return true;
    },
    [syncUserEmotion]
  );

  return useMemo(
    () => ({
      onSnapshot,
      onCameraPositionChange,
      getPosition,
      isFresh,
      lookBlockedByPeople,
      presentFaces,
      sceneFacts,
      meAlone,
      meEmbedding,
      meInView,
      trackedFaces,
      bindMe,
    }),
    [
      onSnapshot,
      onCameraPositionChange,
      getPosition,
      isFresh,
      lookBlockedByPeople,
      presentFaces,
      sceneFacts,
      meAlone,
      meEmbedding,
      meInView,
      trackedFaces,
      bindMe,
    ]
  );
}
