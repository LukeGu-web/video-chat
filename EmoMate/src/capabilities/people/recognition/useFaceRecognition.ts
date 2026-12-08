/**
 * Recognizes people on camera and feeds the result into the conversation:
 * - frame recognition (usePerception): verdicts about people other than the user join
 *   the session faces without a photo
 * - turns with a photo: the photo is recognized before the turn is sent (short wait)
 * - the prompt block for the next turn, the <seen>/<profile face=> bookkeeping after a
 *   reply, automatic avatars, and one greeting per person after a quiet moment
 * - a face crop when one is needed and the session face has none: one silent photo, the
 *   face in it most like the target is kept (avatars of people, the user's own avatar)
 * - first meeting: with no avatar of the main user and one stranger on the front camera she
 *   asks the owner's name; a `me.face=fN` for that face sets up the main user
 */
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { usePeopleStore } from '../../../store/peopleStore';
import { useObservationStore } from '../../../store/observationStore';
import type { EmotionType } from '../../../types/emotion';
import { debugLog } from '../../../utils/debug';
import { safeDeleteFile } from '../../../utils/fileSystemHelpers';
import type { CameraPosition } from '../../perception';
import { captureGate } from '../../vision/moments/captureGate';
import { withTimeout } from '../../vision/moments/withTimeout';
import { ME_ID } from '../types';
import { displayName, fieldText } from '../fields';
import {
  firstMeetingLine,
  holdSilenceTopics,
  firstMeetingOver,
  initialFirstMeetState,
  recordFirstMeetingAsked,
  shouldStartFirstMeeting,
  withoutFirstMeetFace,
  type FirstMeetState,
} from '../firstMeeting';
import { FIRST_MEET_KEY } from '../peopleConfig';
import { loadKV, saveKV } from '../peopleKV';
import { localDay, type SelfAvatarOutcome } from '../selfAvatar';
import { faceCutByEdge } from './cropGeometry';
import { GREET_SILENCE_MS } from './recognitionConfig';
import { mentionedPeopleIn } from '../mentions';
import { savePersonPhoto, saveSelfAvatar } from '../personPhotos';
import { acceptSelfAvatarFace, assignFaces, type Verdict } from './classify';
import { embedFacesInPhoto, warmUpEmbedder } from './faceEmbedder';
import { resolveFaceTags } from './faceTag';
import { getGallery, syncGallery } from './gallerySync';
import { pickCropFor } from './pickCrop';
import { formatPresentPeople, formatRecentPeople } from './recognitionPrompt';
import { currentSessionState, updateSessionState } from './recognitionStore';
import { uprightPhoto } from './uprightPhoto';
import { cosine } from './vectors';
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
  attachCrop,
  autoSaveTarget,
  removeFace,
  touchInView,
  shouldAutoSave,
  type RecognizedFace as VerdictFace,
} from './sessionFaces';

export interface UseFaceRecognitionParams {
  /** Takes a photo now (temporary file), filled by PerceptionCamera; used for face crops on demand */
  captureNowRef: { current: ((options?: { silent?: boolean }) => Promise<string | null>) | null };
  /** She is thinking, generating or speaking */
  isBusy: () => boolean;
  /** Says a fixed line on her own */
  sayProactively: (text: string) => Promise<void>;
  /** Labels of the recognized faces the tracker sees right now (empty when the camera is stopped or stale) */
  getPresentLabels: () => string[];
  /** Every tracked face right now with the camera position; null when the scene is not fresh */
  getTrackedFaces: () => {
    position: CameraPosition;
    faces: { label: string | null; isMe: boolean; sinceMs: number }[];
  } | null;
  /** Binds the track holding the session face `label` as the main user; false when no track holds it */
  bindMe: (label: string) => boolean;
}

export interface UseFaceRecognitionReturn {
  /**
   * Adds a frame recognition verdict (with the averaged frame embedding) to the session
   * faces and returns its label; null for the user (and for a session that gave no label)
   */
  recognizeFrame: (verdict: Verdict, embedding: Float32Array) => string | null;
  /**
   * Takes one silent photo and saves the face in it most like `target` (the user's frame
   * embedding) as the user's avatar, if that face is surely the user; false otherwise.
   * `stillAlone` is checked right before the photo (the user must still be alone in view).
   * 'no-photo' when no photo was taken (not counted as an attempt)
   */
  captureSelfAvatar: (target: Float32Array, stillAlone: () => boolean) => Promise<SelfAvatarOutcome>;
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
  /**
   * The first meeting in progress for this turn's frame block (remembered as offered, so only
   * a `me.face` for that face counts after the reply, and peopleLines leaves that face out);
   * null when there is none or when `sceneFresh` is false (nothing is offered). Call it before
   * peopleLines.
   */
  firstMeetingForPrompt: (sceneFresh: boolean) => { label: string; name: string | null } | null;
  /** Bookkeeping after a reply; returns people who got a face crop instead of the turn photo */
  afterReply: (args: {
    seenLabels: string[];
    profileEntries: string[];
    createdIds: Record<string, string>;
    /** The user's words and the character's reply of this turn */
    texts: string[];
  }) => Promise<{ overriddenPersonIds: string[] }>;
}

/** A crop from a silent photo: its temporary file (null when none) and whether a photo was taken */
type CropResult = { uri: string | null; tookPhoto: boolean };

/** One face of a recognized photo: its session label (null for the user or no label) */
type PhotoFace = { faceLabel: string | null; isMe: boolean };

const GALLERY_SYNC_DEBOUNCE_MS = 1000;
const GREETING_CHECK_MS = 1000;
/** Longest wait for the camera to take a crop photo */
const CROP_CAPTURE_TIMEOUT_MS = 3000;

/** How the main user is called, null without a name */
function mainUserName(): string | null {
  const me = usePeopleStore.getState().people.find((p) => p.id === ME_ID);
  if (!me) return null;
  return fieldText(me.fields.name?.value).trim() || me.aliases[0] || null;
}

function mainUserPhotoCount(): number {
  return usePeopleStore.getState().photos.filter((p) => p.personId === ME_ID).length;
}

function describePerson(personId: string): { name: string; text: string } {
  const person = usePeopleStore.getState().people.find((p) => p.id === personId);
  if (!person) return { name: '这个人', text: '这个人' };
  const name = displayName(person);
  const relation = fieldText(person.fields.relation?.value);
  return { name, text: relation ? `${name}(${relation})` : name };
}

/** Avatars of a person with the gallery embedding of each (for the near-copy check) */
function avatarsOf(personId: string): { singleFace: boolean; embedding?: Float32Array }[] {
  const gallery = getGallery();
  return usePeopleStore
    .getState()
    .photos.filter((p) => p.personId === personId)
    .map((p) => ({
      singleFace: p.singleFace,
      embedding: gallery.find((g) => g.photoId === p.id && g.personId === personId)?.embedding,
    }));
}

async function autoSaveAvatarsNow(labels: string[], cropForLabel: (label: string) => Promise<string | null>): Promise<void> {
  for (const label of labels) {
    const before = currentSessionState();
    const face = before.faces.find((f) => f.label === label);
    if (!face?.personId) continue;
    const personId = face.personId;
    if (!shouldAutoSave(face, before, avatarsOf(personId))) continue;
    const cropUri = await cropForLabel(label);
    if (!cropUri) continue;
    // The photo took a while: still the same person of the same session, and still worth saving
    const after = currentSessionState();
    const still = autoSaveTarget(after, label, { sessionId: before.sessionId, personId });
    if (!still || !shouldAutoSave(still, after, avatarsOf(personId))) {
      debugLog('FaceRecognition', `auto avatar for ${label} dropped (changed while taking the photo)`);
      continue;
    }
    const saved = await savePersonPhoto(personId, cropUri, null, { requireSingleFace: true, source: 'auto' });
    if (saved) {
      updateSessionState((s) => recordAutoSave(s, label, personId, saved.id));
      debugLog('FaceRecognition', `auto avatar for ${personId} (${label})`);
    }
  }
}

// Automatic avatars run one batch at a time (frame verdicts and turn photos may overlap)
let autoSaveChain: Promise<void> = Promise.resolve();

/**
 * Saves recognized faces as new avatars when they add something (sure, not full, not a near
 * copy). A face without a crop gets one from a photo; when that fails nothing is recorded,
 * so the next time the person is recognized it tries again.
 */
function autoSaveAvatars(labels: string[], cropForLabel: (label: string) => Promise<string | null>): Promise<void> {
  const run = autoSaveChain.then(() => autoSaveAvatarsNow(labels, cropForLabel));
  autoSaveChain = run.catch((error) => console.warn('[FaceRecognition] Auto avatar failed', error));
  return autoSaveChain;
}

export function useFaceRecognition(params: UseFaceRecognitionParams): UseFaceRecognitionReturn {
  const paramsRef = useRef(params);
  paramsRef.current = params;
  const runningRef = useRef<Promise<PhotoFace[] | null> | null>(null);
  // Labels offered in the last prompt, so tags in the reply can be checked against them
  const offeredRef = useRef<{ labels: string[]; strangers: string[] }>({ labels: [], strangers: [] });
  const lastBusyAtRef = useRef(0);
  const greetCountRef = useRef(0);
  // Crop photos run one at a time
  const cropChainRef = useRef<Promise<unknown>>(Promise.resolve());
  // First meeting in progress: the face she asked about
  const firstMeetRef = useRef<{ label: string; name: string | null; askedAt: number; lastInViewAt: number } | null>(null);
  // The first-meeting face offered in the last prompt
  const offeredFirstMeetRef = useRef<string | null>(null);

  /**
   * One silent photo; the clear face in it most like `target` is kept (its temporary crop
   * file is returned, the caller owns it), the photo and the other crops are deleted.
   * No crop when the camera is off, the photo failed or timed out, or no face matched;
   * tookPhoto is false when no photo was even tried (not ready, camera off, or dropped by the
   * capture gate because a photo the user asked for is pending).
   * A photo that arrives after the timeout is deleted.
   * `ready` is checked right before the photo; `accept` must approve the chosen face.
   */
  const cropFromPhoto = useCallback(
    (
      target: Float32Array,
      what: string,
      opts: { ready?: () => boolean; accept?: (embedding: Float32Array) => boolean } = {}
    ): Promise<CropResult> => {
      const run = cropChainRef.current.then(async (): Promise<CropResult> => {
        if (opts.ready && !opts.ready()) {
          debugLog('FaceRecognition', `crop for ${what}: no longer ready, no photo`);
          return { uri: null, tookPhoto: false };
        }
        const capture = paramsRef.current.captureNowRef.current;
        if (!capture) {
          debugLog('FaceRecognition', `crop for ${what}: camera off, no photo`);
          return { uri: null, tookPhoto: false };
        }
        const gated = await captureGate.runSilent(() =>
          withTimeout(capture({ silent: true }), CROP_CAPTURE_TIMEOUT_MS, (late) => {
            if (late) void safeDeleteFile(late);
          })
        );
        if (gated.dropped) {
          debugLog('FaceRecognition', `crop for ${what}: a user photo goes first, no photo`);
          return { uri: null, tookPhoto: false };
        }
        const photoUri = gated.value;
        if (!photoUri) {
          debugLog('FaceRecognition', `crop for ${what}: no photo`);
          return { uri: null, tookPhoto: true };
        }
        let uprightUri: string | null = null;
        try {
          // The camera file is sideways with an orientation flag the face detector ignores
          const upright = await withTimeout(uprightPhoto(photoUri), CROP_CAPTURE_TIMEOUT_MS, (late) => {
            if (late) void safeDeleteFile(late.uri);
          });
          if (!upright) {
            debugLog('FaceRecognition', `crop for ${what}: upright copy timed out`);
            return { uri: null, tookPhoto: true };
          }
          uprightUri = upright.uri;
          const faces = await embedFacesInPhoto(upright.uri);
          debugLog(
            'FaceRecognition',
            `crop for ${what}: photo ${upright.width}x${upright.height}, ${faces.length} faces`,
            faces.map((f) => ({
              x: Math.round(f.bounds.x),
              y: Math.round(f.bounds.y),
              w: Math.round(f.bounds.width),
              h: Math.round(f.bounds.height),
              yaw: Math.round(f.yaw),
              clear: f.clear,
              cut: faceCutByEdge(f.bounds, upright.width, upright.height),
              score: Number(cosine(target, f.embedding).toFixed(2)),
            }))
          );
          let chosen = pickCropFor(target, faces);
          const chosenFace = faces.find((f) => f.cropUri === chosen);
          if (chosenFace && opts.accept && !opts.accept(chosenFace.embedding)) {
            debugLog('FaceRecognition', `crop for ${what}: matching face not accepted`);
            chosen = null;
          } else if (!chosen) {
            debugLog('FaceRecognition', `crop for ${what}: no matching face among ${faces.length}`);
          }
          faces.forEach((f) => {
            if (f.cropUri !== chosen) void safeDeleteFile(f.cropUri);
          });
          return { uri: chosen, tookPhoto: true };
        } catch (error) {
          console.warn('[FaceRecognition] Crop photo failed', error);
          return { uri: null, tookPhoto: true };
        } finally {
          void safeDeleteFile(photoUri);
          if (uprightUri) void safeDeleteFile(uprightUri);
        }
      });
      cropChainRef.current = run.catch(() => null);
      return run;
    },
    []
  );

  /**
   * A face crop for a session face: the one an earlier photo gave it, or one from a new
   * photo (kept on the session face, like crops from turn photos, so it is taken once)
   */
  const cropForLabel = useCallback(
    async (label: string): Promise<string | null> => {
      const { sessionId, faces } = currentSessionState();
      const face = faces.find((f) => f.label === label);
      if (!face) return null;
      if (face.cropUri) return face.cropUri;
      const { uri: cropUri } = await cropFromPhoto(face.embedding, label);
      if (!cropUri) return null;
      // Labels restart in a new session: the crop belongs only to the session it was taken for
      let kept = false;
      updateSessionState((s) => {
        const r = attachCrop(s, sessionId, label, cropUri);
        kept = r.kept;
        return r.state;
      });
      if (kept) return cropUri;
      void safeDeleteFile(cropUri);
      const now = currentSessionState();
      // Same session, but a turn photo gave the face a crop meanwhile: use that one
      return now.sessionId === sessionId ? (now.faces.find((f) => f.label === label)?.cropUri ?? null) : null;
    },
    [cropFromPhoto]
  );

  const captureSelfAvatar = useCallback(
    async (target: Float32Array, stillAlone: () => boolean): Promise<SelfAvatarOutcome> => {
      // A face surely recognized as the user (or, with no avatar of the user yet, the face most
      // like the owner confirmed at the first meeting) becomes the user's avatar
      const { uri: cropUri, tookPhoto } = await cropFromPhoto(target, 'me', {
        ready: stillAlone,
        accept: (embedding) => acceptSelfAvatarFace(embedding, getGallery()),
      });
      if (!cropUri) return tookPhoto ? 'not-saved' : 'no-photo';
      try {
        return (await saveSelfAvatar(cropUri)) ? 'saved' : 'not-saved';
      } finally {
        void safeDeleteFile(cropUri);
      }
    },
    [cropFromPhoto]
  );

  const recognize = useCallback((uri: string, position: CameraPosition): Promise<PhotoFace[] | null> => {
    // One recognition at a time; a later photo waits for the running one
    const previous = runningRef.current;
    if (previous) return previous.then(() => recognize(uri, position));
    const run = (async (): Promise<PhotoFace[] | null> => {
      const now = Date.now();
      debugLog('FaceDiag',`recognize start (${position}), gallery ${getGallery().length} faces`);
      // Someone appearing counts as activity: a long-idle session starts over
      useObservationStore.getState().touch(now);
      const sessionId = currentSessionState().sessionId;
      const faces = await embedFacesInPhoto(uri);
      const verdicts = assignFaces(faces, getGallery());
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
      // Not awaited: an automatic avatar may wait for a crop photo, the turn must not
      void autoSaveAvatars(sureLabels, cropForLabel);
      // The user's own crop is not needed
      recognized.forEach((r) => {
        if (r.isMe && r.cropUri) void safeDeleteFile(r.cropUri);
      });
      // Labels come in the order of the faces other than the user
      let next = 0;
      return verdicts.map((v) => ({
        faceLabel: v.isMe ? null : (photoLabels[next++] ?? null),
        isMe: v.isMe,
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
  }, [cropForLabel]);

  const recognizeFrame = useCallback((verdict: Verdict, embedding: Float32Array): string | null => {
    // The user is never a session face
    if (verdict.kind === 'sure' && verdict.personId === ME_ID) return null;
    const sessionId = currentSessionState().sessionId;
    const face: VerdictFace = { ...verdict, index: 0, isMe: false, scores: [], embedding };
    let label: string | null = null;
    updateSessionState((s) => {
      const merged = mergeRecognitionWithLabels(s, sessionId, [face], Date.now());
      label = merged.labels[0] ?? null;
      return merged.state;
    });
    debugLog('FaceDiag', `frame verdict ${verdict.kind}${verdict.personId ? `(${verdict.personId})` : ''} -> ${label}`);
    // A person recognized for sure may get a new avatar (a photo is taken only when it adds something)
    if (label && verdict.kind === 'sure') void autoSaveAvatars([label], cropForLabel);
    return label;
  }, [cropForLabel]);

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
    // The first-meeting face of this prompt is the owner: not listed, not offered as a stranger
    const faces = withoutFirstMeetFace(
      facesInView(
        current,
        Date.now(),
        present.map((p) => p.faceLabel)
      ),
      offeredFirstMeetRef.current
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

  const firstMeetingForPrompt = useCallback((sceneFresh: boolean) => {
    const meet = sceneFresh ? firstMeetRef.current : null;
    offeredFirstMeetRef.current = meet?.label ?? null;
    return meet ? { label: meet.label, name: meet.name } : null;
  }, []);

  /**
   * The user confirmed the first-meeting face is the main user: its crop (taken before the
   * face leaves the session) becomes the first avatar, the track is bound as the user and the
   * face is no longer listed as a stranger. Without a saved avatar the next first meeting or
   * self-avatar attempt fills it in.
   */
  const setUpMainUser = useCallback(
    async (label: string) => {
      const cropUri = await cropForLabel(label);
      const saved = cropUri ? await saveSelfAvatar(cropUri) : false;
      const bound = paramsRef.current.bindMe(label);
      updateSessionState((s) => removeFace(s, label));
      // The session no longer holds the face: its crop file goes too
      if (cropUri) void safeDeleteFile(cropUri);
      firstMeetRef.current = null;
      holdSilenceTopics(null);
      debugLog(
        'FaceRecognition',
        `first meeting: ${label} is the main user (${saved ? 'avatar saved' : cropUri ? 'no clear face, not saved' : 'no crop, not saved'}, ${bound ? 'track bound' : 'no track'})`
      );
    },
    [cropForLabel]
  );

  const afterReply = useCallback(
    async (args: { seenLabels: string[]; profileEntries: string[]; createdIds: Record<string, string>; texts: string[] }) => {
      const offered = offeredRef.current;
      offeredRef.current = { labels: [], strangers: [] };
      // me.face counts only for the face of the first-meeting block that went into this turn's prompt
      const offeredFirstMeet = offeredFirstMeetRef.current;
      offeredFirstMeetRef.current = null;
      const firstMeetLabel =
        offeredFirstMeet !== null && firstMeetRef.current?.label === offeredFirstMeet ? offeredFirstMeet : null;
      const mentionedIds = mentionedPeopleIn(args.texts.join('\n'), usePeopleStore.getState().people);
      let state = updateSessionState((s) => refreshMentioned(markSeen(s, args.seenLabels), mentionedIds, Date.now()));
      debugLog('FaceDiag',
        `afterReply: session ${state.sessionId}, seen ${JSON.stringify(args.seenLabels)}, faces ${state.faces.map((f) => f.label).join(',')}, mentioned ${JSON.stringify(state.mentioned)}`
      );
      const assignments = resolveFaceTags(
        args.profileEntries,
        args.createdIds,
        offered.labels,
        offered.strangers,
        firstMeetLabel
      );
      const overriddenPersonIds: string[] = [];
      for (const { personId, label } of assignments) {
        if (personId === ME_ID) {
          await setUpMainUser(label);
          continue;
        }
        const store = usePeopleStore.getState();
        const face = state.faces.find((f) => f.label === label);
        if (!face || !store.people.some((p) => p.id === personId)) continue;
        // A face saved automatically for someone else was a mistake
        const autoPhotoId = state.autoPhotoByLabel[label];
        const autoPhoto = autoPhotoId ? store.photos.find((p) => p.id === autoPhotoId) : undefined;
        if (autoPhoto && autoPhoto.personId !== personId) store.removePhoto(autoPhoto.id);
        // A face recognized on camera frames only gets its crop from a photo; without one the binding still holds
        const cropUri = await cropForLabel(label);
        const saved = cropUri ? await savePersonPhoto(personId, cropUri, null, { requireSingleFace: true }) : null;
        if (saved) overriddenPersonIds.push(personId);
        state = updateSessionState((s) =>
          markSeen(
            { ...s, faces: s.faces.map((f) => (f.label === label ? { ...f, kind: 'sure' as const, personId } : f)) },
            [label]
          )
        );
        debugLog(
          'FaceRecognition',
          `face ${label} -> ${personId}${saved ? '' : cropUri ? ' (no clear face, not saved)' : ' (no crop, not saved)'}`
        );
      }
      return { overriddenPersonIds };
    },
    [cropForLabel, setUpMainUser]
  );

  /**
   * Clears a first meeting that is over (retry time passed, the main user has an avatar, the
   * face out of view for a grace period) and starts one when every condition holds. True while a first meeting is
   * in progress: the greeting must not speak then (first meeting comes first).
   */
  const checkFirstMeeting = useCallback((now: number, busy: boolean, lastActivityAt: number): boolean => {
    const tracked = paramsRef.current.getTrackedFaces();
    const mePhotoCount = mainUserPhotoCount();
    const meet = firstMeetRef.current;
    if (meet) {
      const inView = tracked?.faces.some((f) => f.label === meet.label) ?? false;
      if (inView) meet.lastInViewAt = now;
      if (firstMeetingOver({ now, askedAt: meet.askedAt, mePhotoCount, inView, lastInViewAt: meet.lastInViewAt })) {
        debugLog('FaceRecognition', `first meeting with ${meet.label} over`);
        firstMeetRef.current = null;
        holdSilenceTopics(null);
      } else {
        return true;
      }
    }
    if (mePhotoCount > 0 || !tracked) return false;
    const sessionFaces = currentSessionState().faces;
    const today = localDay(now);
    const state = loadKV<FirstMeetState>(FIRST_MEET_KEY, initialFirstMeetState);
    const label = shouldStartFirstMeeting({
      mePhotoCount,
      position: tracked.position,
      faces: tracked.faces.map((f) => ({
        ...f,
        stranger: f.label !== null && sessionFaces.some((sf) => sf.label === f.label && sf.kind === 'stranger'),
      })),
      idle: !busy && now - lastActivityAt >= GREET_SILENCE_MS,
      state,
      today,
      now,
    });
    if (!label) return false;
    saveKV(FIRST_MEET_KEY, recordFirstMeetingAsked(state, today, now));
    const name = mainUserName();
    firstMeetRef.current = { label, name, askedAt: now, lastInViewAt: now };
    holdSilenceTopics(firstMeetRef.current);
    const text = firstMeetingLine(name);
    debugLog('FaceRecognition', `first meeting with ${label}: ${text}`);
    void paramsRef.current.sayProactively(text);
    return true;
  }, []);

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

  // First meeting first, then one greeting per recognized person after both have been quiet for a moment
  useEffect(() => {
    const interval = setInterval(() => {
      const now = Date.now();
      const busy = paramsRef.current.isBusy();
      if (busy) lastBusyAtRef.current = now;
      updateSessionState((s) => touchInView(s, paramsRef.current.getPresentLabels(), now));
      const lastActivityAt = Math.max(useObservationStore.getState().session.lastActivityAt, lastBusyAtRef.current);
      if (checkFirstMeeting(now, busy, lastActivityAt)) return;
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
  }, [checkFirstMeeting]);

  return useMemo(
    () => ({
      recognizeFrame,
      captureSelfAvatar,
      recognizePhoto,
      peopleLines,
      recognizedInView,
      recognizedPeopleInView,
      firstMeetingForPrompt,
      afterReply,
    }),
    [recognizeFrame, captureSelfAvatar, recognizePhoto, peopleLines, recognizedInView, recognizedPeopleInView, firstMeetingForPrompt, afterReply]
  );
}
