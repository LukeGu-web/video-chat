/**
 * Recognizes people on camera and feeds the result into the conversation:
 * - on request (from face tracking): a recognition photo with per-face results (not an
 *   observation, never sent to Claude)
 * - turns with a photo: the photo is recognized before the turn is sent (short wait)
 * - the prompt block for the next turn, the <seen>/<profile face=> bookkeeping after a
 *   reply, automatic avatars, and one greeting per person after a quiet moment
 */
import { useCallback, useEffect, useMemo, useRef } from 'react';
import * as ImageManipulator from 'expo-image-manipulator';
import { usePeopleStore } from '../../../store/peopleStore';
import { useObservationStore } from '../../../store/observationStore';
import type { EmotionType } from '../../../types/emotion';
import { debugLog } from '../../../utils/debug';
import { safeDeleteFile } from '../../../utils/fileSystemHelpers';
import type { CameraPosition, RecognizedFace } from '../../perception';
import { withTimeout } from '../../vision/moments/withTimeout';
import { displayName, fieldText } from '../fields';
import { mentionedPeopleIn } from '../mentions';
import { savePersonPhoto } from '../personPhotos';
import { assignFaces } from './classify';
import { embedFacesInPhoto, warmUpEmbedder } from './faceEmbedder';
import { resolveFaceTags } from './faceTag';
import { getGallery, syncGallery } from './gallerySync';
import { formatPresentPeople, formatRecentPeople } from './recognitionPrompt';
import { currentSessionState, updateSessionState } from './recognitionStore';
import {
  greetingText,
  hasRecognizedPresent,
  markGreeted,
  markSeen,
  mergeRecognitionWithLabels,
  pickGreeting,
  recognizedPresentPeople,
  facesInView,
  recordAutoSave,
  refreshMentioned,
  touchInView,
  shouldAutoSave,
  type RecognizedFace as VerdictFace,
} from './sessionFaces';

export interface UseFaceRecognitionParams {
  /** Takes a photo now (temporary file), filled by PerceptionCamera */
  captureNowRef: { current: ((options?: { silent?: boolean }) => Promise<string | null>) | null };
  /** She is thinking, generating or speaking */
  isBusy: () => boolean;
  /** Says a fixed line on her own */
  sayProactively: (text: string) => Promise<void>;
  /** Labels of the recognized faces the tracker sees right now (empty when the camera is stopped or stale) */
  getPresentLabels: () => string[];
}

export interface UseFaceRecognitionReturn {
  /**
   * Takes a recognition photo now (not an observation, never sent to Claude) and
   * recognizes every face in it, the user included. Resolves to 'busy' when nothing was
   * tried (a recognition is already running or the camera is not ready), to null when the
   * photo or the recognition failed; never rejects.
   */
  recognizeNow: (position: CameraPosition) => Promise<RecognizedFace[] | null | 'busy'>;
  /** A recognition request or recognition (turn photos included) is running */
  isRecognizing: () => boolean;
  /**
   * Recognizes the faces in a photo, waiting at most `waitMs`; resolves to the labels of
   * the faces other than the user, or null when recognition did not finish
   */
  recognizePhoto: (uri: string, position: CameraPosition, waitMs: number) => Promise<string[] | null>;
  /** Prompt lines of people in view and seen earlier (remembers what was offered); `present` are here right now */
  peopleLines: (present: { faceLabel: string; emotion: EmotionType }[]) => { presentLines?: string; recentLines?: string };
  /** A recognized person (not a stranger) of this session is among `present` right now */
  recognizedInView: (present: { faceLabel: string }[]) => boolean;
  /** People of this session surely recognized among `present` right now, with how they are named */
  recognizedPeopleInView: (present: { faceLabel: string }[]) => { name: string; text: string }[];
  /** Bookkeeping after a reply; returns people who got a face crop instead of the turn photo */
  afterReply: (args: {
    seenLabels: string[];
    profileEntries: string[];
    createdIds: Record<string, string>;
    /** The user's words and the character's reply of this turn */
    texts: string[];
  }) => Promise<{ overriddenPersonIds: string[] }>;
}

const GALLERY_SYNC_DEBOUNCE_MS = 1000;
const GREETING_CHECK_MS = 1000;
/** Recognition photos are resized to this height (a face stays well above the size limit) */
const RECOGNITION_PHOTO_HEIGHT_PX = 1280;

function describePerson(personId: string): { name: string; text: string } {
  const person = usePeopleStore.getState().people.find((p) => p.id === personId);
  if (!person) return { name: '这个人', text: '这个人' };
  const name = displayName(person);
  const relation = fieldText(person.fields.relation?.value);
  return { name, text: relation ? `${name}(${relation})` : name };
}

/** Saves recognized faces as new avatars when they add something (sure, not full, not a near copy) */
async function autoSaveAvatars(labels: string[]): Promise<void> {
  const gallery = getGallery();
  for (const label of labels) {
    const state = currentSessionState();
    const face = state.faces.find((f) => f.label === label);
    if (!face?.personId) continue;
    const photos = usePeopleStore.getState().photos.filter((p) => p.personId === face.personId);
    const personPhotos = photos.map((p) => ({
      singleFace: p.singleFace,
      embedding: gallery.find((g) => g.photoId === p.id && g.personId === face.personId)?.embedding,
    }));
    if (!shouldAutoSave(face, state, personPhotos)) continue;
    const saved = await savePersonPhoto(face.personId, face.cropUri, null, { requireSingleFace: true, source: 'auto' });
    if (saved) {
      updateSessionState((s) => recordAutoSave(s, label, face.personId!, saved.id));
      debugLog('FaceRecognition', `auto avatar for ${face.personId} (${label})`);
    }
  }
}

export function useFaceRecognition(params: UseFaceRecognitionParams): UseFaceRecognitionReturn {
  const paramsRef = useRef(params);
  paramsRef.current = params;
  const runningRef = useRef<Promise<RecognizedFace[] | null> | null>(null);
  // A recognizeNow request is in flight (capture and resize happen before recognize starts)
  const requestingRef = useRef(false);
  // Labels offered in the last prompt, so tags in the reply can be checked against them
  const offeredRef = useRef<{ labels: string[]; strangers: string[] }>({ labels: [], strangers: [] });
  const lastBusyAtRef = useRef(0);
  const greetCountRef = useRef(0);

  const recognize = useCallback((uri: string, position: CameraPosition): Promise<RecognizedFace[] | null> => {
    // One recognition at a time; a later photo waits for the running one
    const previous = runningRef.current;
    if (previous) return previous.then(() => recognize(uri, position));
    const run = (async (): Promise<RecognizedFace[] | null> => {
      const now = Date.now();
      debugLog('FaceDiag',`recognize start (${position}), gallery ${getGallery().length} faces`);
      // Someone appearing counts as activity: a long-idle session starts over
      useObservationStore.getState().touch(now);
      const sessionId = currentSessionState().sessionId;
      const faces = await embedFacesInPhoto(uri);
      const verdicts = assignFaces(faces, getGallery(), position);
      debugLog('FaceDiag',
        `recognize done in ${Date.now() - now}ms: ${faces.length} faces, ${faces.filter((f) => f.clear).length} clear`,
        JSON.stringify(
          verdicts.map((v) => ({
            i: v.index,
            me: v.isMe,
            kind: v.kind,
            top: v.scores.slice(0, 2).map((s) => `${s.personId}:${s.score.toFixed(2)}`),
          }))
        )
      );
      const recognized: VerdictFace[] = verdicts.map((v) => ({
        ...v,
        embedding: faces[v.index].embedding,
        cropUri: faces[v.index].cropUri,
      }));
      let photoLabels: string[] = [];
      const state = updateSessionState((s) => {
        const merged = mergeRecognitionWithLabels(s, sessionId, recognized, Date.now());
        photoLabels = merged.labels;
        return merged.state;
      });
      const sureLabels = state.faces
        .filter((f) => f.kind === 'sure' && recognized.some((r) => !r.isMe && r.personId === f.personId))
        .map((f) => f.label);
      await autoSaveAvatars(sureLabels);
      // The user's own crop is not needed
      recognized.filter((r) => r.isMe).forEach((r) => void safeDeleteFile(r.cropUri));
      // Labels come in the order of the faces other than the user
      let next = 0;
      return verdicts.map((v) => ({
        faceLabel: v.isMe ? null : (photoLabels[next++] ?? null),
        isMe: v.isMe,
        center: faces[v.index].center,
      }));
    })()
      .catch((error) => {
        console.warn('[FaceRecognition] Recognition failed', error);
        return null;
      })
      .finally(() => {
        runningRef.current = null;
      });
    runningRef.current = run;
    return run;
  }, []);

  const recognizeNow = useCallback(
    async (position: CameraPosition): Promise<RecognizedFace[] | null | 'busy'> => {
      const capture = paramsRef.current.captureNowRef.current;
      // One recognition at a time: a request while another request or any recognition
      // (turn photos included) is running is dropped without trying
      if (!capture || requestingRef.current || runningRef.current) return 'busy';
      requestingRef.current = true;
      let tempUri: string | null = null;
      let uprightUri: string | null = null;
      try {
        // Tracker-driven recognition photos are silent (they never leave the phone)
        tempUri = await withTimeout(capture({ silent: true }), 3000);
        if (!tempUri) return null;
        // The camera file may be stored sideways with an orientation flag; the face
        // detector needs the pixels upright (turn photos get this from savePhoto)
        // A hung resize must not block recognition for the rest of the session
        const upright = await withTimeout(
          ImageManipulator.manipulateAsync(tempUri, [{ resize: { height: RECOGNITION_PHOTO_HEIGHT_PX } }], {
            compress: 0.9,
            format: ImageManipulator.SaveFormat.JPEG,
          }),
          3000
        );
        if (!upright) return null;
        uprightUri = upright.uri;
        debugLog('FaceDiag', `recognition photo (${position}) ${upright.width}x${upright.height}`);
        return await recognize(uprightUri, position);
      } catch (error) {
        console.warn('[FaceRecognition] Recognition photo failed', error);
        return null;
      } finally {
        requestingRef.current = false;
        if (tempUri) void safeDeleteFile(tempUri);
        if (uprightUri) void safeDeleteFile(uprightUri);
      }
    },
    [recognize]
  );

  const isRecognizing = useCallback(() => requestingRef.current || runningRef.current !== null, []);

  const recognizePhoto = useCallback(
    async (uri: string, position: CameraPosition, waitMs: number) => {
      const started = Date.now();
      const faces = await withTimeout(recognize(uri, position), waitMs);
      const labels = faces === null ? null : faces.filter((f) => !f.isMe && f.faceLabel !== null).map((f) => f.faceLabel!);
      debugLog('FaceDiag',`photo: ${labels === null ? `not ready after ${waitMs}ms` : `other faces ${JSON.stringify(labels)}`} (${Date.now() - started}ms)`);
      return labels;
    },
    [recognize]
  );

  const recognizedInView = useCallback(
    (present: { faceLabel: string }[]) =>
      hasRecognizedPresent(
        currentSessionState(),
        Date.now(),
        present.map((p) => p.faceLabel)
      ),
    []
  );

  const recognizedPeopleInView = useCallback(
    (present: { faceLabel: string }[]) =>
      recognizedPresentPeople(
        currentSessionState(),
        Date.now(),
        present.map((p) => p.faceLabel)
      ).map(describePerson),
    []
  );

  const peopleLines = useCallback((present: { faceLabel: string; emotion: EmotionType }[]) => {
    const current = currentSessionState();
    debugLog('FaceDiag',`peopleLines: session ${current.sessionId}, mentioned ${JSON.stringify(current.mentioned)}, present ${JSON.stringify(present)}`);
    const faces = facesInView(
      current,
      Date.now(),
      present.map((p) => p.faceLabel)
    ).map((f) => ({ ...f, emotion: present.find((p) => p.faceLabel === f.label)?.emotion }));
    offeredRef.current = {
      labels: faces.map((f) => f.label),
      strangers: faces.filter((f) => f.kind === 'stranger').map((f) => f.label),
    };
    debugLog('FaceDiag',`prompt block: ${faces.map((f) => `${f.label}:${f.kind}${f.mentioned ? '(mentioned)' : ''}${f.presentNow ? '(present)' : ''}`).join(', ') || 'none'}`);
    const now = Date.now();
    const presentLines = formatPresentPeople(faces, describePerson);
    const recentLines = formatRecentPeople(faces, describePerson, now);
    if (presentLines || recentLines) debugLog('FaceDiag',`people lines:\n${presentLines ?? ''}\n${recentLines ?? ''}`);
    return { presentLines, recentLines };
  }, []);

  const afterReply = useCallback(
    async (args: { seenLabels: string[]; profileEntries: string[]; createdIds: Record<string, string>; texts: string[] }) => {
      const offered = offeredRef.current;
      offeredRef.current = { labels: [], strangers: [] };
      const mentionedIds = mentionedPeopleIn(args.texts.join('\n'), usePeopleStore.getState().people);
      let state = updateSessionState((s) => refreshMentioned(markSeen(s, args.seenLabels), mentionedIds, Date.now()));
      debugLog('FaceDiag',
        `afterReply: session ${state.sessionId}, seen ${JSON.stringify(args.seenLabels)}, faces ${state.faces.map((f) => f.label).join(',')}, mentioned ${JSON.stringify(state.mentioned)}`
      );
      const assignments = resolveFaceTags(args.profileEntries, args.createdIds, offered.labels, offered.strangers);
      const overriddenPersonIds: string[] = [];
      for (const { personId, label } of assignments) {
        const store = usePeopleStore.getState();
        const face = state.faces.find((f) => f.label === label);
        if (!face || !store.people.some((p) => p.id === personId)) continue;
        // A face saved automatically for someone else was a mistake
        const autoPhotoId = state.autoPhotoByLabel[label];
        const autoPhoto = autoPhotoId ? store.photos.find((p) => p.id === autoPhotoId) : undefined;
        if (autoPhoto && autoPhoto.personId !== personId) store.removePhoto(autoPhoto.id);
        const saved = await savePersonPhoto(personId, face.cropUri, null, { requireSingleFace: true });
        if (saved) overriddenPersonIds.push(personId);
        state = updateSessionState((s) =>
          markSeen(
            { ...s, faces: s.faces.map((f) => (f.label === label ? { ...f, kind: 'sure' as const, personId } : f)) },
            [label]
          )
        );
        debugLog('FaceRecognition', `face ${label} -> ${personId}${saved ? '' : ' (no clear face, not saved)'}`);
      }
      return { overriddenPersonIds };
    },
    []
  );

  // Model and gallery ready at start; the gallery follows avatar changes
  useEffect(() => {
    void warmUpEmbedder()
      .then(() => debugLog('FaceDiag', 'model loaded'))
      .catch((error) => console.warn('[FaceRecognition] Model failed to load', error));
    void syncGallery();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = usePeopleStore.subscribe((s, prev) => {
      if (s.photos === prev.photos) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void syncGallery(), GALLERY_SYNC_DEBOUNCE_MS);
    });
    return () => {
      unsubscribe();
      if (timer) clearTimeout(timer);
    };
  }, []);

  // One greeting per recognized person after both have been quiet for a moment
  useEffect(() => {
    const interval = setInterval(() => {
      const now = Date.now();
      const busy = paramsRef.current.isBusy();
      if (busy) lastBusyAtRef.current = now;
      updateSessionState((s) => touchInView(s, paramsRef.current.getPresentLabels(), now));
      const lastActivityAt = Math.max(useObservationStore.getState().session.lastActivityAt, lastBusyAtRef.current);
      const face = pickGreeting(
        currentSessionState(),
        now,
        lastActivityAt,
        busy,
        paramsRef.current.getPresentLabels()
      );
      if (!face?.personId) return;
      updateSessionState((s) => markGreeted(s, face.label));
      const text = greetingText(describePerson(face.personId).name, greetCountRef.current++);
      debugLog('FaceRecognition', `greeting ${face.label}: ${text}`);
      void paramsRef.current.sayProactively(text);
    }, GREETING_CHECK_MS);
    return () => clearInterval(interval);
  }, []);

  return useMemo(
    () => ({ recognizeNow, isRecognizing, recognizePhoto, peopleLines, recognizedInView, recognizedPeopleInView, afterReply }),
    [recognizeNow, isRecognizing, recognizePhoto, peopleLines, recognizedInView, recognizedPeopleInView, afterReply]
  );
}
