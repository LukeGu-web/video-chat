# Perception Fusion Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the three separate camera paths (facial emotion, face-count recognition trigger, visual-moment auto photos + background Claude observation) with one real-time on-device perception module that tracks people, their expressions and objects, silently logs changes as events, feeds them to the prompt and to memory extraction, and shows a debug overlay.

**Architecture:** One VisionCamera 5 frame output runs MLKit face detection (tracking on) on every throttled frame and a tflite object detector every N ms inside the same worklet; plain snapshots go to the JS thread. Pure reducers (`trackReducer`, `objectReducer`, `emotionStabilizer`) turn snapshots into a live scene and event drafts; `usePerception` wires them to the existing face recognition (photo + MobileFaceNet), the observation store (now holding events too), the prompt and the debug overlay. Claude is only called when the user asks to look (phrases, `look_at_camera`).

**Tech Stack:** Expo SDK 58, React Native 0.88, TypeScript 6, react-native-vision-camera 5.2.5 (+ react-native-vision-camera-worklets 5.2.5, new), react-native-vision-camera-face-detector 2.x, react-native-fast-tflite 3.0.1, react-native-worklets 0.13, Zustand, MMKV, jest-expo.

**Spec:** `EmoMate/docs/superpowers/specs/2026-12-05-perception-fusion-design.md` (read it first; this plan argues from it).

## Global Constraints

- All paths below are relative to `EmoMate/`. Run commands from `EmoMate/`.
- iOS only. Native dependency changes need an EAS development build: `npm run build:dev` (local Xcode 16.1 is too old). The user installs and runs device builds; ask them to.
- Code comments in English; user-facing copy and prompt text in Chinese.
- Passive observation never calls Claude and never stores photos. Claude sees a photo only for a phrase-triggered photo ("这是什么/你看看…") or `look_at_camera`.
- Front and back camera behave identically. The only difference: on the front camera a single face is the user.
- Debug overlay only when `isDebugMode()` (`src/utils/debug.ts`, `SHOW_TEST_COMPONENTS=true`); normal mode draws nothing on the camera view.
- Events are kept 7 days (`RETENTION_MS`), shown on the 观察记录 timeline, deletable; a deleted event leaves the prompt and pending memory extraction.
- New domain code lives in `src/capabilities/perception/` with an `index.ts` barrel. Tests sit next to code as `*.test.ts`.
- Every task ends with `npx tsc --noEmit` clean and `npx jest` passing.
- Feature work on branch `feat/perception-fusion` from `main`; the spike on `spike/perception-frames` (throwaway). Do not push or merge without the user asking. Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Before merging: device verification of the checklist in Task 12 (user rule: features other than API keys are device-tested before merge).

## Review Focus

1. MLKit gives a person a new tracking id after a head turn or brief occlusion → no "离开/出现" event pair for the same person (Task 3 test `rebinding the same face within PERSON_LEFT_CONFIRM_MS logs nothing`).
2. Flipping the camera drops every track → nobody is logged as having left (Task 3 test `camera flip clears tracks without person-left events`).
3. The recognition photo fails or times out → a track is retried at most `MAX_RECOGNIZE_ATTEMPTS` times, never an endless photo loop (Task 3 test `stops asking to recognize after MAX_RECOGNIZE_ATTEMPTS`).
4. A detector flickers on a label (present/absent alternating, low scores) → at most one "出现" event and no "消失" spam (Task 4 test `flickering label logs a single appearance`).
5. The user deletes an event → it is gone from the prompt and from the next extraction (Task 5 test `deleted event is not in the prompt`, Task 10 test `deleted events are not sent to extraction`).

---

### Task 1: Spike — one frame output with MLKit + tflite (gate)

Throwaway branch. Answers what later tasks need; nothing here is merged.

**Files (branch `spike/perception-frames` only):**
- Modify: `package.json` (add `react-native-vision-camera-worklets@5.2.5` via `npx expo install`)
- Create: `assets/models/object_detector.tflite` (EfficientDet-Lite0 or SSD MobileNet COCO, Apache-2.0, with metadata-free float or uint8 IO) and `assets/models/coco_labels.txt`
- Create: `src/spike/PerceptionSpike.tsx` (debug-only component mounted in place of `EmotionDetector` when `isDebugMode()`)

- [ ] **Step 1:** Branch `spike/perception-frames` from `main`; install `react-native-vision-camera-worklets` (version must match vision-camera 5.2.5); confirm the reanimated babel plugin already compiles `'worklet'` functions (it delegates to react-native-worklets).
- [ ] **Step 2:** In `PerceptionSpike`: `useFaceDetector({ performanceMode: 'fast', runClassifications: true, runLandmarks: true, runContours: false, trackingEnabled: true, minFaceSize: 0.15, cameraFacing })`, `useTensorflowModel(require('../../assets/models/object_detector.tflite'))`, `useFrameOutput({ targetResolution: { width: 640, height: 480 }, pixelFormat: 'rgb', onFrame })`. In `onFrame` (worklet): detect faces, every 1000 ms resize the frame to the model input and `model.runSync`, `scheduleOnRN` a summary, `frame.dispose()`. Pass the frame output plus a `usePhotoOutput` to `<Camera outputs>`.
- [ ] **Step 3:** EAS dev build (`npm run build:dev`); the user runs it. Record on device for 10 minutes, front and back: face ms, object ms, dropped frames, whether `trackingId` stays stable while the head turns, phone temperature, whether `photoOutput.capturePhoto` still works while the frame output runs, and whether normalized face centers from the frame match centers from a photo taken at the same time (front camera mirroring).
- [ ] **Step 4:** Record how the frame is turned into model input (which resize path works on VisionCamera 5: `vision-camera-resize-plugin` if compatible, otherwise `targetResolution` + manual crop/convert from `frame.getPixelBuffer()`), model input shape/type and output tensor layout.
- [ ] **Step 5:** Append a "## 试验结果" section to the spec with the numbers and decisions; set in it: `FACE_INTERVAL_MS`, `OBJECT_INTERVAL_MS` (fallback per spec: object detection every ~2500 ms when hot or slow; face tracking stays real-time), MLKit `performanceMode`, model file, input conversion, and whether photo↔frame centers need mirroring. Commit the spec change on `main`-based feature branch later (Task 2 Step 1), not on the spike branch.
- [ ] **Step 6 (gate):** If MLKit + tflite cannot share one frame output at all, stop and bring the findings to the user before continuing.

---

### Task 2: Perception types, config and emotion stabilizer

**Files:**
- Create: `src/capabilities/perception/types.ts`, `perceptionConfig.ts`, `emotionStabilizer.ts`, `emotionStabilizer.test.ts`, `index.ts`
- Modify: `src/capabilities/vision/faceDetection/emotionAlgorithm.ts` (neutral path)
- Modify: `docs/superpowers/specs/2026-12-05-perception-fusion-design.md` (spike results from Task 1)

**Interfaces:**
- Produces (`types.ts`):

```ts
export type CameraPosition = 'front' | 'back';
export interface NormBox { x: number; y: number; width: number; height: number } // 0–1, upright, as shown on screen (front mirrored)
export interface FaceSample {
  trackingId: number;
  box: NormBox;
  smilingProbability: number;
  avgEyeOpen: number;
  mouthAspectRatio: number;
  yaw: number;
  pitch: number;
}
export interface ObjectDetection { label: string; score: number; box: NormBox } // label = COCO English name
export interface FrameSnapshot { at: number; position: CameraPosition; faces: FaceSample[]; objects: ObjectDetection[] | null } // objects null = detector did not run on this frame
export type PerceptionEventType = 'person-appeared' | 'person-left' | 'emotion-changed' | 'object-appeared' | 'object-gone' | 'camera-flipped';
export interface PerceptionEventDraft { type: PerceptionEventType; at: number; subjectKey: string; faceLabel?: string; emotion?: EmotionType; objectLabel?: string; position?: CameraPosition } // subjectKey: 'me' | face label 'f2' | 'obj:cup' | 'camera'
```

- Produces (`perceptionConfig.ts`), values from the spec / spike: `FACE_INTERVAL_MS = 200`, `OBJECT_INTERVAL_MS = 1000` (or the spike's value), `FRAME_TARGET = { width: 640, height: 480 }`, `TRACK_STABLE_MS = 1000`, `TRACK_LOST_MS = 1500`, `PERSON_LEFT_CONFIRM_MS = 10_000`, `MAX_RECOGNIZE_ATTEMPTS = 2`, `MATCH_MAX_DISTANCE = 0.25`, `EMOTION_SAMPLE_MS = 2500`, `EMOTION_STABILITY_COUNT = 3`, `EMOTION_MIN_CONFIDENCE = 0.6`, `OBJECT_MIN_SCORE = 0.5`, `OBJECT_APPEAR_WINDOW_MS = 3000`, `OBJECT_GONE_MS = 10_000`, `MAX_EVENTS_PER_SESSION = 60`, `DEBUG_OVERLAY_INTERVAL_MS = 200`.
- Produces (`emotionStabilizer.ts`):

```ts
export interface EmotionStabilizer { current: EmotionType; candidate: EmotionType; count: number; lastSampleAt: number }
export const initialEmotionStabilizer: EmotionStabilizer; // current/candidate 'neutral', count 0, lastSampleAt -Infinity
export function sampleEmotion(s: EmotionStabilizer, sample: { emotion: EmotionType; confidence: number }, now: number): { state: EmotionStabilizer; changed: boolean };
```

- [ ] **Step 1:** Copy the spike results into the spec (Task 1 Step 5) and commit on `feat/perception-fusion`.
- [ ] **Step 2: Write failing tests** in `emotionStabilizer.test.ts`:
  - `ignores samples closer than EMOTION_SAMPLE_MS` — two `joy` samples 1000 ms apart → count stays 1.
  - `changes after EMOTION_STABILITY_COUNT equal samples` — three `joy` (0.8) at 0/2500/5000 → third returns `changed: true`, `current === 'joy'`.
  - `neutral passes regardless of confidence` — after `joy` is current, three `neutral` samples with confidence 0.5 → `current === 'neutral'`, `changed: true`.
  - `low-confidence non-neutral sample is ignored` — `anger` 0.55 does not raise the count.
  - `a different emotion resets the candidate` — joy, joy, sadness → count 1, candidate sadness.
- [ ] **Step 3:** Run `npx jest src/capabilities/perception/emotionStabilizer.test.ts` → FAIL (module missing).
- [ ] **Step 4:** Implement `types.ts`, `perceptionConfig.ts`, `emotionStabilizer.ts`, barrel `index.ts`. In `emotionAlgorithm.ts` keep the rules but return neutral with confidence 1 (the stabilizer no longer gates neutral by confidence anyway; the old `useFaceDetection` gate is deleted in Task 7).
- [ ] **Step 5:** Run the tests → PASS; `npx tsc --noEmit` clean.
- [ ] **Step 6:** Commit `feat(EmoMate): perception types, config and emotion stabilizer`.

---

### Task 3: Track reducer (people in view)

**Files:**
- Create: `src/capabilities/perception/trackReducer.ts`, `trackReducer.test.ts`

**Interfaces:**
- Consumes: Task 2 types, `sampleEmotion`, `detectEmotionFromFace` (`src/capabilities/vision/faceDetection/emotionAlgorithm.ts`).
- Produces:

```ts
export interface Track {
  trackingId: number;
  box: NormBox;
  firstSeenAt: number;
  lastSeenAt: number;
  isMe: boolean;
  faceLabel: string | null; // session face label from sessionFaces ('f1'…), null until recognized
  recognizeAttempts: number;
  recognizing: boolean;
  emotion: EmotionStabilizer;
}
export interface TrackState { position: CameraPosition; tracks: Track[]; departed: { faceLabel: string; lostAt: number; logged: boolean }[] }
export const initialTrackState: TrackState;
export interface RecognizedFace { faceLabel: string | null; isMe: boolean; center: { x: number; y: number } } // from Task 6
export function onFaces(s: TrackState, faces: FaceSample[], now: number): { state: TrackState; events: PerceptionEventDraft[]; recognize: number[] };
export function onRecognitionStarted(s: TrackState, trackingIds: number[]): TrackState;
export function onRecognized(s: TrackState, trackingIds: number[], faces: RecognizedFace[] | null, now: number): { state: TrackState; events: PerceptionEventDraft[] };
export function onCameraFlipped(s: TrackState, position: CameraPosition, now: number): { state: TrackState; events: PerceptionEventDraft[] };
export function matchFacesToTracks(faces: RecognizedFace[], tracks: Pick<Track, 'trackingId' | 'box'>[]): Map<number, RecognizedFace>; // trackingId -> face
```

Rules (from the spec, pinned here):
- Front camera and exactly one face in the snapshot, no existing `isMe` track → that track `isMe = true`, never recognized. Once a track is `isMe` it stays so while tracked.
- `recognize` lists tracks with `!isMe && faceLabel === null && !recognizing && recognizeAttempts < MAX_RECOGNIZE_ATTEMPTS && now - firstSeenAt >= TRACK_STABLE_MS`.
- `onRecognized`: increments `recognizeAttempts` for every id passed, clears `recognizing`; `faces === null` (failed) binds nothing. Matching: greedy nearest center of `track.box` to `face.center`, distance ≤ `MATCH_MAX_DISTANCE`. A matched face with `isMe` makes the track `isMe`; otherwise sets `faceLabel`. Binding emits `person-appeared` unless the same `faceLabel` is in `departed` (then it is removed from `departed`, no event).
- A track missing from snapshots for `TRACK_LOST_MS` is dropped; if it had a `faceLabel` it goes to `departed`. `person-left` is emitted once a departed label has been gone `PERSON_LEFT_CONFIRM_MS` without a track rebinding it.
- Emotion: each snapshot face is run through `detectEmotionFromFace` + `sampleEmotion`; `changed` to a non-neutral emotion emits `emotion-changed` with `subjectKey` `'me'` or the face label (unrecognized tracks emit nothing).
- `onCameraFlipped`: clears tracks and departed, emits one `camera-flipped` event, no `person-left`.

- [ ] **Step 1: Write failing tests** (`trackReducer.test.ts`, helper `face(id, x, opts?)` building a `FaceSample`):
  - `single front face becomes me and is never recognized` — 1500 ms of one face on front → `recognize` always `[]`, track `isMe`.
  - `second face is recognized after TRACK_STABLE_MS` — second face at t=0 → `recognize` `[]` at 900 ms, `[id2]` at 1000 ms.
  - `back camera recognizes a single face` — position back, one face → `recognize` `[id]` after 1000 ms.
  - `binding logs person-appeared` — `onRecognized([id2], [{ faceLabel: 'f1', isMe: false, center }])` → event `{ type: 'person-appeared', faceLabel: 'f1' }`.
  - `stops asking to recognize after MAX_RECOGNIZE_ATTEMPTS` — two `onRecognized(..., null)` → `recognize` stays `[]` afterwards.
  - `rebinding the same face within PERSON_LEFT_CONFIRM_MS logs nothing` — f1 bound, track lost, new trackingId bound to f1 after 4 s → no `person-left`, no second `person-appeared`.
  - `person-left after PERSON_LEFT_CONFIRM_MS` — f1 lost and not rebound → exactly one `person-left` once 1500 + 10000 ms passed.
  - `camera flip clears tracks without person-left events` — events equal `[{ type: 'camera-flipped', ... }]`.
  - `stable emotion change of a recognized face logs emotion-changed` — three joy samples 2500 ms apart for f1 → one event `{ emotion: 'joy', faceLabel: 'f1' }`.
  - `matchFacesToTracks ignores faces farther than MATCH_MAX_DISTANCE`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement `trackReducer.ts` (pure, no imports from React or stores).
- [ ] **Step 4:** Run → PASS; tsc clean.
- [ ] **Step 5:** Commit `feat(EmoMate): track people in view across frames`.

---

### Task 4: Object reducer (things in view)

**Files:**
- Create: `src/capabilities/perception/objectReducer.ts`, `objectReducer.test.ts`, `cocoLabelsZh.ts`

**Interfaces:**
- Produces:

```ts
export const COCO_ZH: Record<string, string>; // COCO English label -> Chinese ('cup' -> '杯子'); all 80 classes except 'person'
export interface ObjectState { runs: number[]; seen: Record<string, number[]>; present: Record<string, number> } // run timestamps in window; label -> hit timestamps; label -> lastSeenAt
export const initialObjectState: ObjectState;
export function onObjects(s: ObjectState, detections: ObjectDetection[], now: number): { state: ObjectState; events: PerceptionEventDraft[] };
export function objectsInView(s: ObjectState): string[]; // Chinese names, present labels, sorted by first appearance
```

Rules: drop `score < OBJECT_MIN_SCORE`, `person`, and labels missing from `COCO_ZH`; several boxes of one label count once. A label appears when it was hit in more than half of the runs inside the last `OBJECT_APPEAR_WINDOW_MS` and in at least 2 runs; it is gone after `OBJECT_GONE_MS` without a hit. Events carry `subjectKey: 'obj:<label>'`, `objectLabel: <label>`.

- [ ] **Step 1: Write failing tests:**
  - `label seen in 3 of 3 runs appears once` (runs at 0/1000/2000).
  - `single detection does not appear`.
  - `flickering label logs a single appearance` — present/absent alternating every 1000 ms for 20 s → exactly one `object-appeared`, no `object-gone`.
  - `object-gone after OBJECT_GONE_MS without hits`.
  - `person and low scores are ignored`.
  - `two cups count as one cup`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement (pure). **Step 4:** Run → PASS; tsc clean.
- [ ] **Step 5:** Commit `feat(EmoMate): debounce detected objects into appear/gone events`.

---

### Task 5: Events in the observation store + prompt formatting

Events share the observation store, session, timeline, retention and the `<mentioned>` mechanism with photos; labels become `e1, e2…` for both.

**Files:**
- Modify: `src/capabilities/vision/moments/observationLog.ts` (+ `observationLog.test.ts`)
- Modify: `src/store/observationStore.ts`
- Create: `src/capabilities/perception/eventText.ts`, `eventText.test.ts`

**Interfaces:**
- `ObservationEntry` gains `kind?: 'photo' | 'event'` (absent = photo, for entries persisted before), `eventType?: PerceptionEventType`, `subjectKey?: string`, `text?: string`. Events have `photoUri: ''`, `observation: null`.
- `nextLabel(entries, sessionId)` returns `e${n}`.
- `formatObservationsForPrompt(entries, sessionId)` keeps its signature; a photo line uses `observation`, an event line uses `text`; entries with neither are skipped. Line format unchanged: `[e3] 20:15 Tracy 出现了(还没提过)`.
- Store gains `addEvent(input: { type: PerceptionEventType; subjectKey: string; text: string; at: number }): ObservationEntry | null` — `null` when the session already has `MAX_EVENTS_PER_SESSION` events, or an `emotion-changed` event with the same `subjectKey` and `text` exists in the session. `deleteEntry`, `deleteAll`, `pruneExpired` only call `deletePhoto` for entries with a non-empty `photoUri`.
- `eventText.ts`: `describeEvent(draft: PerceptionEventDraft, nameOf: (faceLabel: string) => string): string` — copy: `'{name}出现了'`, `'{name}离开了'`, `'你看起来{情绪}'` (subjectKey `me`), `'{name}看起来{情绪}'`, `'画面里多了{物体}'`, `'{物体}不见了'`, `'切到了{前置|后置}摄像头'`. `EMOTION_ZH: Record<EmotionType, string>`: joy 开心, sadness 难过, anger 生气, fear 害怕, surprise 惊讶, disgust 嫌弃, trust 放松, anticipation 期待, neutral 平静.

- [ ] **Step 1: Write failing tests:**
  - `observationLog.test.ts`: `labels are e-numbered per session`; `event lines use their text`; `deleted event is not in the prompt` (format after removing the entry from the array); update existing expectations from `o` to `e`.
  - `eventText.test.ts`: one assertion per event type with the exact copy above.
  - A store test is not needed; `addEvent` dedupe/cap logic goes in a pure helper `shouldAddEvent(entries, sessionId, input): boolean` in `observationLog.ts` with tests `caps events per session` and `skips a repeated emotion of the same person`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS; tsc clean.
- [ ] **Step 5:** Commit `feat(EmoMate): perception events in the observation log`.

---

### Task 6: Face recognition driven by tracks

Remove the face-count trigger and presence guess; recognition is asked for by `usePerception` and reports per-face results.

**Files:**
- Modify: `src/capabilities/people/recognition/useFaceRecognition.ts`, `faceEmbedder.ts`, `recognitionPrompt.ts` (+ test), `index.ts`
- Delete: `faceCountTrigger.ts`, `faceCountTrigger.test.ts`, `presence.ts`, `presence.test.ts`

**Interfaces:**
- `EmbeddedFace` gains `center: { x: number; y: number }` (normalized to the upright photo).
- `UseFaceRecognitionReturn` becomes:

```ts
recognizeNow: (position: CameraPosition) => Promise<RecognizedFace[] | null>; // takes a recognition photo (not an observation, never sent to Claude); null on failure or when one is running
recognizePhoto: (uri: string, position: CameraPosition, waitMs: number) => Promise<string[] | null>; // unchanged, for turn photos
contextBlock: (present: { faceLabel: string; emotion: EmotionType }[]) => string | undefined;
afterReply: (unchanged)
```

  `onFaceCountChange` and `presentLabels` are removed. `recognize()` internally returns `RecognizedFace[]` (me included with `faceLabel: null, isMe: true`); `recognizePhoto` maps it to non-me labels as today. `RecognizedFace` is the type from Task 3 (import from `capabilities/perception`).
- `formatRecognitionBlock(faces, describe)` faces gain optional `emotion?: EmotionType`; a present face line appends `,看起来{EMOTION_ZH}` when emotion is set and not neutral.

- [ ] **Step 1: Write failing test** in `recognitionPrompt.test.ts`: `present recognized face shows its emotion` → line contains `看起来开心`; neutral adds nothing.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement the changes; `captureAndRecognize` becomes `recognizeNow` (same photo/upright/resize code, returns results, keeps "one recognition at a time"). Delete the trigger/presence files and their exports. Greeting, auto-avatar and `afterReply` keep behaving as today.
- [ ] **Step 4:** Run `npx jest src/capabilities/people` → PASS; tsc will fail in `HomeScreen.tsx`/`useAIConversationFlow.ts` until Task 8 — fix those call sites minimally here (drop `onFaceCountChange` prop, pass `[]` to `contextBlock`, drop `presentLabels`) so tsc is clean.
- [ ] **Step 5:** Commit `refactor(EmoMate): face recognition on request with per-face results`.

---

### Task 7: Frame processing hook and camera wiring

**Files:**
- Create: `src/capabilities/perception/usePerceptionFrames.ts`
- Modify: `components/vision/EmotionDetector.tsx` → rename to `components/vision/PerceptionCamera.tsx` (update `components/vision/index.ts`), `components/vision/VisionCamera.tsx` (remove the face indicator dot), `src/types/emotion.ts` (`EmotionDetectorProps` → `PerceptionCameraProps`)
- Delete: `src/capabilities/vision/faceDetection/useFaceDetection.ts` (and its export)
- Modify: `package.json` (`react-native-vision-camera-worklets@5.2.5`), add model files from the spike: `assets/models/object_detector.tflite`

**Interfaces:**
- Consumes: Task 1 findings (input conversion, intervals), Task 2 types/config.
- Produces:

```ts
export function usePerceptionFrames(args: { isActive: boolean; position: CameraPosition; onSnapshot: (s: FrameSnapshot) => void }): CameraOutput;
```

- `PerceptionCameraProps`: `{ isActive?: boolean; captureNowRef?; onCameraPositionChange?: (p: CameraPosition) => void; onSnapshot: (s: FrameSnapshot) => void; overlay?: React.ReactNode; expandable?: boolean }`. `onEmotionDetected`, `detectionInterval`, `onFacePresenceChange`, `onFaceCountChange` are removed.

- [ ] **Step 1:** Implement `usePerceptionFrames` per the spike: one `useFrameOutput` (`FRAME_TARGET`, `'rgb'`), `useFaceDetector` with `runContours: false, trackingEnabled: true`, faces every `FACE_INTERVAL_MS`, objects every `OBJECT_INTERVAL_MS` via the tflite model, boxes normalized (front mirrored as on screen), features computed with `calculateAvgEyeOpen` / `calculateMouthAspectRatio`, snapshot sent with `scheduleOnRN`, frame always disposed. Inactive → no processing.
- [ ] **Step 2:** `PerceptionCamera` outputs `[frameOutput, photoOutput]`; keeps permission UI, flip button, `captureNowRef`, position reporting.
- [ ] **Step 3:** tsc clean (HomeScreen wiring is completed in Task 8; temporarily pass a no-op `onSnapshot` if needed).
- [ ] **Step 4:** EAS dev build; on device confirm in debug logs that snapshots arrive with faces/trackingIds and objects at the configured rates, and photos still capture.
- [ ] **Step 5:** Commit `feat(EmoMate): one frame output for faces and objects`.

---

### Task 8: `usePerception` orchestrator and HomeScreen wiring

**Files:**
- Create: `src/capabilities/perception/usePerception.ts`, `sceneBlock.ts`, `sceneBlock.test.ts`, `src/store/perceptionDebugStore.ts`
- Modify: `src/screens/HomeScreen.tsx`, `src/hooks/useAIConversationFlow.ts`

**Interfaces:**
- Produces:

```ts
export interface UsePerceptionParams { recognition: UseFaceRecognitionReturn; onUserEmotion: (e: EmotionType) => void }
export interface UsePerceptionReturn {
  onSnapshot: (s: FrameSnapshot) => void;
  onCameraPositionChange: (p: CameraPosition) => void;
  getPosition: () => CameraPosition;
  othersInView: () => boolean;        // a tracked face that is not the user
  presentFaces: () => { faceLabel: string; emotion: EmotionType }[];
  sceneBlock: () => string | undefined;
}
export function formatSceneBlock(args: { position: CameraPosition; userEmotion: EmotionType | null; objects: string[] }): string;
```

- `formatSceneBlock` copy (exact):

```
# 镜头里现在
用户用的是{前置|后置}摄像头。{userEmotion 非空且非平静时: 用户看起来{情绪}。}{objects 非空时: 画面里有:{objects 用"、"连接}。}
这些是手机在本地实时看到的,以这里为准,不要把"最近的变化"里的旧事当成现在。表情只是大概的判断:不要报告或追问对方的表情,只在很明显又和话题相关时自然地关心一句。画面里的东西只在相关时顺带提,不要逐个描述。
```

- `usePerception` behaviour: feeds snapshots to `onFaces`/`onObjects`; when `recognize` is non-empty and none running, calls `onRecognitionStarted`, then `recognition.recognizeNow(position)` and `onRecognized`; every event draft → `describeEvent` (names from `usePeopleStore` via the session face's `personId`, `一个陌生人` for strangers) → `observationStore.addEvent`; the `isMe` track's stabilized emotion → `onUserEmotion` (no user track → nothing sent); flips → `onCameraFlipped`; in debug mode writes `{ position, tracks, objects boxes }` to `perceptionDebugStore` at most every `DEBUG_OVERLAY_INTERVAL_MS`.

- [ ] **Step 1: Write failing tests** `sceneBlock.test.ts`: `front camera with joy and objects` (exact string), `neutral emotion and no objects omit both sentences`, `back camera wording`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement `sceneBlock.ts`, `usePerception.ts`, `perceptionDebugStore.ts`.
- [ ] **Step 4:** HomeScreen: `useFaceRecognition` without `getPosition` from visual moments (use `perception.getPosition`); `usePerception({ recognition, onUserEmotion: setFacialEmotion })`; `<PerceptionCamera onSnapshot={perception.onSnapshot} onCameraPositionChange={perception.onCameraPositionChange} …>`. Conversation flow: `peopleBlock = recognition.contextBlock(merge of perception.presentFaces() and this turn's photo labels)`, `visionContext` = `[buildVisionContext(...), perception.sceneBlock(), peopleBlock]`.
- [ ] **Step 5:** Run all tests → PASS; tsc clean.
- [ ] **Step 6:** Commit `feat(EmoMate): perception module drives scene, events and recognition`.

---

### Task 9: Trim visual moments; look tool on both cameras

**Files:**
- Modify: `src/capabilities/vision/moments/useVisualMoments.ts`, `pickMoment.ts` (+ test), `lookTool.ts` (+ test), `visionPrompt.ts` (+ test), `types.ts`, `index.ts`, `src/capabilities/people/recognition/photoRoute.ts` (+ test), `src/hooks/useAIConversationFlow.ts`, `src/screens/HomeScreen.tsx`
- Delete: `visualMomentMachine.ts` (+ test), `backgroundObservation.ts`, unused constants in `momentsConfig.ts` (`SETTLE_MS`, `FACE_PRESENT_BEFORE_OCCLUSION_MS`, `OCCLUSION_MS`, `UTTERANCE_LOOKBACK_MS`, `BACKGROUND_OBSERVE_DELAY_MS`, `MOMENT_COOLDOWN_MS`, `MAX_BACKGROUND_OBSERVATIONS`, `MAX_KEPT_MOMENTS`)

**Interfaces:**
- `freshCaptureTrigger(args: { text: string; namesNeedingPhoto?: string[] }): MomentTrigger | null` → `'introduce' | 'keyword' | null` (no `position`, no `picked`); `pickMomentForUtterance` removed.
- `MomentTrigger` union keeps old values (persisted entries) but new code only produces `'keyword' | 'asked' | 'introduce'`.
- `useVisualMoments` params lose `apiKey` and `shouldObserve`; return loses `onFacePresenceChange`, `onCameraPositionChange`; `getCameraState` becomes `getCameraReady: () => boolean`. `takeForUtterance({ text })` takes a photo only when `freshCaptureTrigger` says so.
- `shouldOfferLookTool(args: { hasImage: boolean; cameraReady: boolean; othersInView: boolean }): boolean` = `!hasImage && cameraReady && !othersInView`. `LOOK_TOOL.description` = `'看一眼用户摄像头现在的画面。只在回答需要看到用户正在展示的东西时使用。'`.
- `photoNeedsVision` drops the `occlusion` branch.
- `buildVisionContext`: `observationRules` heading becomes `# 最近的变化` with the same tag rules; everything else unchanged.

- [ ] **Step 1: Update/write failing tests:** `pickMoment.test.ts` — `back camera without a phrase takes no photo` is gone because position is not an input; assert `freshCaptureTrigger({ text: '今天好累' }) === null`, `'你看这是什么' → 'keyword'`, introduce case unchanged. `lookTool.test.ts` — `offered on any camera when nobody else is in view`, `not offered with others in view`. `visionPrompt.test.ts` — heading `# 最近的变化`. `photoRoute.test.ts` — remove the occlusion case.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement; remove the `shouldObserveRef`/background wiring in HomeScreen. In `useAIConversationFlow` the camera position (for `recognizePhoto` and `maybeCaptureSelfAvatar`) now comes from `perception.getPosition()` (pass `perception` into the flow next to `recognition`) and readiness from `visualMoments.getCameraReady()`; the self-avatar rule (turn without any photo) is unchanged.
- [ ] **Step 4:** Run all tests → PASS; tsc clean.
- [ ] **Step 5:** Commit `refactor(EmoMate): photos only when the user asks; look tool on both cameras`.

---

### Task 10: Events into memory extraction

**Files:**
- Modify: `src/capabilities/people/extraction.ts` (+ `extraction.test.ts`), `src/hooks/useMemoryExtraction.ts`, `src/store/memoryStore.ts`

**Interfaces:**
- `buildPeopleExtractionPrompt(messages, people, notes, now, observations: string[] = [])` — when non-empty adds a section after the conversation:

```
## 这段时间兰兰在镜头里看到的
{每行一条,格式 "HH:MM 文本"}
这些是手机自动记下的画面变化。一次性的、琐碎的不要记;只有能说明用户生活的(比如家里的宠物、常来的人、常做的事)才写进笔记或事实。
```

- `memoryStore` gains `analyzedObservationsAt: number` (persisted, default 0) and `setAnalyzedObservationsAt(ms: number)`.
- `extractNewMessages` (only when it already has a message batch — no extra Haiku call for event-only sessions): observations = current store entries with `createdAt > analyzedObservationsAt`, `kind === 'event'` → `text`, photo entries with `observation` → `observation`; after a successful save set `analyzedObservationsAt` to the newest included `createdAt`.
- Pure helper in `extraction.ts`: `pendingObservationLines(entries: ObservationEntry[], since: number): { lines: string[]; newest: number }`.

- [ ] **Step 1: Write failing tests** (`extraction.test.ts`): `prompt includes observation section when given`, `no section without observations`, `pendingObservationLines skips entries at or before since`, `deleted events are not sent to extraction` (entry absent from the array → absent from lines).
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS; tsc clean.
- [ ] **Step 5:** Commit `feat(EmoMate): perception events feed memory extraction`.

---

### Task 11: Timeline shows events; debug overlay

**Files:**
- Modify: `src/components/observations/ObservationCard.tsx`, `src/screens/ObservationTimelineScreen.tsx`, `src/components/vision/DraggableCameraView.tsx`, `src/components/vision/PerceptionCamera.tsx`
- Create: `src/components/vision/PerceptionOverlay.tsx`

**Interfaces:**
- `ObservationCard` renders `kind === 'event'` entries as one compact row (`HH:MM` + `text`, delete button); photo entries unchanged.
- Timeline delete confirm for events: title `删除这条记录?`, message `兰兰也会忘掉这一条。`. Header copy: `照片和观察记录只保存在这台手机上,7 天后自动删除。只有你让兰兰看的照片会发送到 Claude。`. Empty copy: `还没有观察记录。`.
- `PerceptionOverlay` reads `perceptionDebugStore`; draws face boxes with `{名字|陌生人|我} · {EMOTION_ZH} · #{trackingId}` and object boxes with `{中文名} {score.toFixed(2)}`; optional corner text with face/object ms if Task 1 code exposes them.
- `DraggableCameraView` gains `expanded?: boolean`; in debug mode `PerceptionCamera` toggles it on tap (expanded size: screen width − 32, 4:3 tall), renders `PerceptionOverlay` only when `isDebugMode()`.

- [ ] **Step 1:** Implement the timeline changes; open the screen in the simulator or device with a few events and check grouping, deletion and copy.
- [ ] **Step 2:** Implement overlay + expand; device check in debug mode (boxes line up on both cameras, front mirrored) and in normal mode (nothing drawn, no dot).
- [ ] **Step 3:** tsc clean; tests pass.
- [ ] **Step 4:** Commit `feat(EmoMate): event timeline rows and debug perception overlay`.

---

### Task 12: Docs and device verification

**Files:**
- Modify: `docs/EMOTION_VISION.md`, `docs/MEMORY_SYSTEM.md`, `CLAUDE.md` (EmoMate), `../CLAUDE.md` (repo root) — vision/emotion/face recognition paragraphs: one perception module, passive local events, Claude only on request, debug overlay.

- [ ] **Step 1:** Update the docs (no completion-percentage claims). Commit `docs(EmoMate): perception module`.
- [ ] **Step 2:** EAS dev build; the user runs this checklist on device, front and back camera each where it applies, and reports:
  1. Alone on the front camera: no recognition photos are taken (debug log), the avatar follows your expression, and it returns to calm.
  2. A second person (with an avatar) joins: recognized within a few seconds; "镜头里有谁?" is answered by name without a photo being sent.
  3. Head turns / brief cover: no 离开/出现 events for the same person in the timeline.
  4. Person leaves for > 10 s: one "离开了" event.
  5. Put a cup / phone / cat in view: one "出现" event; remove it: "不见了" after ~10 s; she may mention it later only when relevant.
  6. "你看看我手里是什么": photo goes to Claude and the answer uses the local names; look tool works on the back camera too.
  7. Back camera pointed at a friend: recognized the same way as on the front.
  8. Timeline shows events; deleting one removes it from her next replies.
  9. 10 minutes of use: phone temperature and frame drops acceptable; if not, raise `OBJECT_INTERVAL_MS` to 2500 per the spec.
  10. Normal mode: nothing drawn on the camera view. Debug mode: tap enlarges and shows labels.
- [ ] **Step 3:** Fix what the checklist finds (each fix its own commit with a test where it is pure logic). Then use superpowers:finishing-a-development-branch.
