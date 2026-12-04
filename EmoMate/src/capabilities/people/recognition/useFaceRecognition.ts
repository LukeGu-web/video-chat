/**
 * Recognizes people on camera and feeds the result into the conversation:
 * - front camera: a recognition photo when the face count rises (not an observation,
 *   never sent to Claude)
 * - turns with a photo: the photo is recognized before the turn is sent (short wait)
 * - the prompt block for the next turn, the <seen>/<profile face=> bookkeeping after a
 *   reply, automatic avatars, and one greeting per person after a quiet moment
 */
import { useCallback, useEffect, useMemo, useRef } from 'react';
import * as ImageManipulator from 'expo-image-manipulator';
import { usePeopleStore } from '../../../store/peopleStore';
import { useObservationStore } from '../../../store/observationStore';
import { debugLog } from '../../../utils/debug';
import { safeDeleteFile } from '../../../utils/fileSystemHelpers';
import { withTimeout } from '../../vision/moments/withTimeout';
import { displayName, fieldText } from '../fields';
import { savePersonPhoto } from '../personPhotos';
import { assignFaces } from './classify';
import { embedFacesInPhoto, warmUpEmbedder } from './faceEmbedder';
import { initialTriggerState, onFaceCount, type TriggerState } from './faceCountTrigger';
import { resolveFaceTags } from './faceTag';
import { emptyPresence, onPresenceFaceCount, recordFrontRecognition, type Presence } from './presence';
import { getGallery, syncGallery } from './gallerySync';
import { formatRecognitionBlock } from './recognitionPrompt';
import { FACE_COUNT_STABLE_MS } from './recognitionConfig';
import { currentSessionState, updateSessionState } from './recognitionStore';
import {
  greetingText,
  markGreeted,
  markSeen,
  mergeRecognitionWithLabels,
  pickGreeting,
  facesInView,
  recordAutoSave,
  shouldAutoSave,
  type RecognizedFace,
} from './sessionFaces';

type Position = 'front' | 'back';

export interface UseFaceRecognitionParams {
  /** Takes a photo now (temporary file), filled by EmotionDetector */
  captureNowRef: { current: (() => Promise<string | null>) | null };
  getPosition: () => Position;
  /** She is thinking, generating or speaking */
  isBusy: () => boolean;
  /** Says a fixed line on her own */
  sayProactively: (text: string) => Promise<void>;
}

export interface UseFaceRecognitionReturn {
  onFaceCountChange: (count: number) => void;
  /**
   * Recognizes the faces in a photo, waiting at most `waitMs`; resolves to the labels of
   * the faces other than the user, or null when recognition did not finish
   */
  recognizePhoto: (uri: string, position: Position, waitMs: number) => Promise<string[] | null>;
  /** People recognized in front of the front camera who are still there */
  presentLabels: () => string[];
  /** Prompt block of people in view (remembers what was offered); `presentLabels` are here right now */
  contextBlock: (presentLabels?: string[]) => string | undefined;
  /** Bookkeeping after a reply; returns people who got a face crop instead of the turn photo */
  afterReply: (args: {
    seenLabels: string[];
    profileEntries: string[];
    createdIds: Record<string, string>;
  }) => Promise<{ overriddenPersonIds: string[] }>;
}

const GALLERY_SYNC_DEBOUNCE_MS = 1000;
const GREETING_CHECK_MS = 1000;
/** Front recognition photos are resized to this height (a face stays well above the size limit) */
const FRONT_PHOTO_HEIGHT_PX = 1280;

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
  const triggerRef = useRef<TriggerState>(initialTriggerState);
  const presenceRef = useRef<Presence>(emptyPresence);
  const lastCountRef = useRef(0);
  const recheckRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const runningRef = useRef<Promise<string[] | null> | null>(null);
  // Labels offered in the last prompt, so tags in the reply can be checked against them
  const offeredRef = useRef<{ labels: string[]; strangers: string[] }>({ labels: [], strangers: [] });
  const lastBusyAtRef = useRef(0);
  const greetCountRef = useRef(0);

  const recognize = useCallback((uri: string, position: Position): Promise<string[] | null> => {
    // One recognition at a time; a later photo waits for the running one
    const previous = runningRef.current;
    if (previous) return previous.then(() => recognize(uri, position));
    const run = (async (): Promise<string[] | null> => {
      const now = Date.now();
      console.log(`[FaceDiag] recognize start (${position}), gallery ${getGallery().length} faces`);
      // Someone appearing counts as activity: a long-idle session starts over
      useObservationStore.getState().touch(now);
      const sessionId = currentSessionState().sessionId;
      const faces = await embedFacesInPhoto(uri);
      const verdicts = assignFaces(faces, getGallery(), position);
      console.log(
        `[FaceDiag] recognize done in ${Date.now() - now}ms: ${faces.length} faces, ${faces.filter((f) => f.clear).length} clear`,
        JSON.stringify(
          verdicts.map((v) => ({
            i: v.index,
            me: v.isMe,
            kind: v.kind,
            top: v.scores.slice(0, 2).map((s) => `${s.personId}:${s.score.toFixed(2)}`),
          }))
        )
      );
      const recognized: RecognizedFace[] = verdicts.map((v) => ({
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
      return photoLabels;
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

  const captureAndRecognize = useCallback(async () => {
    const capture = paramsRef.current.captureNowRef.current;
    if (!capture || runningRef.current) return;
    const tempUri = await withTimeout(capture(), 3000);
    if (!tempUri) return;
    let uprightUri: string | null = null;
    // The face count that triggered this photo: fewer faces later means someone left
    const faceCount = lastCountRef.current;
    try {
      // The camera file may be stored sideways with an orientation flag; the face
      // detector needs the pixels upright (turn photos get this from savePhoto)
      const upright = await ImageManipulator.manipulateAsync(tempUri, [{ resize: { height: FRONT_PHOTO_HEIGHT_PX } }], {
        compress: 0.9,
        format: ImageManipulator.SaveFormat.JPEG,
      });
      uprightUri = upright.uri;
      console.log(`[FaceDiag] front photo ${upright.width}x${upright.height}`);
      const labels = await recognize(uprightUri, 'front');
      if (labels && paramsRef.current.getPosition() === 'front') {
        presenceRef.current = recordFrontRecognition(labels, faceCount);
      }
    } catch (error) {
      console.warn('[FaceRecognition] Front photo failed', error);
    } finally {
      void safeDeleteFile(tempUri);
      if (uprightUri) void safeDeleteFile(uprightUri);
    }
  }, [recognize]);

  const feedCount = useCallback(
    (count: number) => {
      if (recheckRef.current) {
        clearTimeout(recheckRef.current);
        recheckRef.current = null;
      }
      // The front camera only: the user is assumed to be one of the faces
      if (paramsRef.current.getPosition() !== 'front') {
        triggerRef.current = initialTriggerState;
        presenceRef.current = emptyPresence;
        return;
      }
      presenceRef.current = onPresenceFaceCount(presenceRef.current, count);
      const { state, fire } = onFaceCount(triggerRef.current, count, Date.now());
      triggerRef.current = state;
      if (fire) {
        void captureAndRecognize();
      } else if (state.pendingSince !== null) {
        // The count only reports changes: look again once it may have been stable long enough
        recheckRef.current = setTimeout(() => feedCount(lastCountRef.current), FACE_COUNT_STABLE_MS);
      }
    },
    [captureAndRecognize]
  );

  const onFaceCountChange = useCallback(
    (count: number) => {
      lastCountRef.current = count;
      feedCount(count);
    },
    [feedCount]
  );

  const recognizePhoto = useCallback(
    async (uri: string, position: Position, waitMs: number) => {
      const started = Date.now();
      const labels = await withTimeout(recognize(uri, position), waitMs);
      console.log(`[FaceDiag] photo: ${labels === null ? `not ready after ${waitMs}ms` : `other faces ${JSON.stringify(labels)}`} (${Date.now() - started}ms)`);
      return labels;
    },
    [recognize]
  );

  const presentLabels = useCallback(() => presenceRef.current.labels, []);

  const contextBlock = useCallback((present: string[] = []) => {
    const current = currentSessionState();
    console.log(`[FaceDiag] contextBlock: session ${current.sessionId}, mentioned ${JSON.stringify(current.mentioned)}, present ${JSON.stringify(present)}`);
    const faces = facesInView(current, Date.now(), present);
    offeredRef.current = {
      labels: faces.map((f) => f.label),
      strangers: faces.filter((f) => f.kind === 'stranger').map((f) => f.label),
    };
    console.log(`[FaceDiag] prompt block: ${faces.map((f) => `${f.label}:${f.kind}${f.mentioned ? '(mentioned)' : ''}${f.presentNow ? '(present)' : ''}`).join(', ') || 'none'}`);
    const block = formatRecognitionBlock(faces, describePerson);
    if (block) console.log(`[FaceDiag] block text:\n${block}`);
    return block;
  }, []);

  const afterReply = useCallback(
    async (args: { seenLabels: string[]; profileEntries: string[]; createdIds: Record<string, string> }) => {
      const offered = offeredRef.current;
      offeredRef.current = { labels: [], strangers: [] };
      let state = updateSessionState((s) => markSeen(s, args.seenLabels));
      console.log(
        `[FaceDiag] afterReply: session ${state.sessionId}, seen ${JSON.stringify(args.seenLabels)}, faces ${state.faces.map((f) => f.label).join(',')}, mentioned ${JSON.stringify(state.mentioned)}`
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
      .then(() => console.log('[FaceDiag] model loaded'))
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
      if (recheckRef.current) clearTimeout(recheckRef.current);
    };
  }, []);

  // One greeting per recognized person after both have been quiet for a moment
  useEffect(() => {
    const interval = setInterval(() => {
      const now = Date.now();
      const busy = paramsRef.current.isBusy();
      if (busy) lastBusyAtRef.current = now;
      const lastActivityAt = Math.max(useObservationStore.getState().session.lastActivityAt, lastBusyAtRef.current);
      const face = pickGreeting(currentSessionState(), now, lastActivityAt, busy);
      if (!face?.personId) return;
      updateSessionState((s) => markGreeted(s, face.label));
      const text = greetingText(describePerson(face.personId).name, greetCountRef.current++);
      debugLog('FaceRecognition', `greeting ${face.label}: ${text}`);
      void paramsRef.current.sayProactively(text);
    }, GREETING_CHECK_MS);
    return () => clearInterval(interval);
  }, []);

  return useMemo(
    () => ({ onFaceCountChange, recognizePhoto, presentLabels, contextBlock, afterReply }),
    [onFaceCountChange, recognizePhoto, presentLabels, contextBlock, afterReply]
  );
}
