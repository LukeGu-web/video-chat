# Facial Emotion Model Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the MLKit rule-based facial emotion (which only ever yields 平静/生气) with an on-device expression model that yields joy / sadness / surprise / neutral, confirmed in about 1 s.

**Architecture:** The camera worklet crops one face per face tick (round-robin), runs HSEmotion `mobilenet_7` via react-native-fast-tflite and attaches 7 softmax scores to that `FaceSample`. A pure classifier turns scores + MLKit eye-open + yaw into one of four emotions (or "don't trust"), a 1-second voting stabilizer confirms it per track, and the existing event / prompt / motion paths consume it unchanged except for softer sadness wording, no avatar motion on sadness, and a 60 s per-emotion motion cooldown.

**Tech Stack:** React Native 0.88 / Expo 58, react-native-vision-camera 5 frame output, react-native-vision-camera-face-detector (MLKit), react-native-fast-tflite 3.0.1, Jest (jest-expo). Model conversion: Python 3.12, TensorFlow 2.16.2, Keras 3.12 (already installed on the dev machine).

**Spec:** `EmoMate/docs/superpowers/specs/2026-12-06-facial-emotion-model-design.md`

## Global Constraints

- Work on branch `fix/facial-emotion`. Never push or merge; the user verifies on device before merging.
- Code comments in English; talk to the user in Chinese.
- Facial emotion outputs only `joy | sadness | surprise | neutral`. anger / disgust / fear scores never produce an emotion (they count as neutral). Text emotion analysis (8 types) and `combineEmotions` are untouched.
- Model classes, in order: `0 anger, 1 disgust, 2 fear, 3 happiness, 4 neutral, 5 sadness, 6 surprise`.
- Model I/O: input `[1,224,224,3] uint8 RGB`, output `[1,7] float32 softmax`; preprocessing (subtract `[103.939, 116.779, 123.68]` on R,G,B, no /255) is baked into the model.
- Thresholds (perceptionConfig.ts): joy ≥ 0.6, surprise ≥ 0.6, sadness ≥ 0.4; sadness not trusted when avgEyeOpen < 0.35; frame not trusted when |yaw| > 25°.
- Stabilizer: window 1000 ms, at least 3 samples, one label ≥ 0.75 of the window; window may stretch to 2000 ms when the 1 s window has fewer than 3 samples.
- Model runs once per face tick (`FACE_INTERVAL_MS` = 200 ms) on one face, round-robin by trackingId; no separate interval constant.
- A model failure never drops the face snapshot (the spike's bug: it lived inside the face `try`).
- Sadness wording in prompts / observation log: "好像有点难过". The debug overlay still says "难过".
- `MotionCoordinator.onCameraEmotion`: sadness → no motion; 60 s cooldown per emotion, started only when a motion was actually played; AI-requested motions unaffected; `EMOTION_PRESET` unchanged.
- Debug-only throttled log (≈1 line/s) of the last model scores + classification + MLKit smile/eye/yaw; nothing in normal mode.
- Do not merge or cherry-pick from `spike/face-emotion-model`; regenerate the model file with the committed script.

## Review Focus

1. **Eyes closed for several seconds (sleepy, squint, looking down at the phone)** — must never be recorded as sadness. Pinned in Task 2 (`classifyFaceEmotion` returns null for sadness with eye < 0.35) and Task 3 (null samples never confirm).
2. **Model fails to load or throws on device** — faces, recognition, presence events keep working; emotion just stays neutral. Task 6 keeps the model call in its own `try`; checked on device in Task 9.
3. **A face that is no longer the model's turn / two faces in view** — each track only updates from its own scores; a track without scores this frame keeps its state. Pinned in Task 4 (`trackReducer` test with two faces, only one carrying scores).
4. **Quick smile then back to neutral, repeated** — joy is confirmed once, neutral comes back in ~1 s, and the avatar does not repeat the happy motion within 60 s. Pinned in Task 3 (return to neutral) and Task 7 (cooldown).
5. **Head turned (|yaw| > 25°) with a scowl-like model output** — no emotion. Pinned in Task 2.

---

### Task 1: Model file and conversion script

**Files:**
- Create: `EmoMate/scripts/convert_face_emotion_model.py`
- Create: `EmoMate/assets/models/face_emotion.tflite` (generated)
- Create: `EmoMate/assets/models/FACE_EMOTION_MODEL.md` (source, license, I/O, how to regenerate)

**Interfaces:**
- Produces: `assets/models/face_emotion.tflite` with the I/O in Global Constraints.

- [ ] **Step 1: Write the script**

Usage: `python3 -I scripts/convert_face_emotion_model.py <mobilenet_7.h5> <out.tflite>`. Header comment: source URL `https://github.com/HSE-asavchenko/face-emotion-recognition/raw/main/models/affectnet_emotions/mobilenet_7.h5`, Apache-2.0, class order, preprocessing. Body, as used in the spike:

```python
base = keras.models.load_model(src, compile=False, safe_mode=True)
mean = tf.constant([103.939, 116.779, 123.68], dtype=tf.float32)

@tf.function(input_signature=[tf.TensorSpec([1, 224, 224, 3], tf.uint8)])
def serve(x):
    return base(tf.cast(x, tf.float32) - mean, training=False)

conv = tf.lite.TFLiteConverter.from_concrete_functions([serve.get_concrete_function()], base)
conv.optimizations = [tf.lite.Optimize.DEFAULT]
conv.target_spec.supported_types = [tf.float16]
```

then write the file and self-check: random uint8 input through Keras (with mean subtracted) and through `tf.lite.Interpreter`; print input shape/dtype, output shape and max abs diff; exit non-zero if the diff > 0.01 or shapes differ.

- [ ] **Step 2: Download the source model into a fresh scratch directory and run the script**

Run (download dir outside the repo, e.g. the session scratchpad): `curl -sL -o <dl>/mobilenet_7.h5 <URL above> && python3 -I EmoMate/scripts/convert_face_emotion_model.py <dl>/mobilenet_7.h5 EmoMate/assets/models/face_emotion.tflite`
Expected: `in [1 224 224 3] uint8 out (1, 7)` and `max abs diff` ≈ 0.001; file ≈ 6.9 MB.

- [ ] **Step 3: Write `FACE_EMOTION_MODEL.md`**

Source repo + file, Apache-2.0 notice (copyright holder as in the upstream LICENSE), AffectNet-7 accuracy 64.7 %, class order, I/O, regenerate command.

- [ ] **Step 4: Commit**

```bash
git add EmoMate/scripts/convert_face_emotion_model.py EmoMate/assets/models/face_emotion.tflite EmoMate/assets/models/FACE_EMOTION_MODEL.md
git commit -m "feat(EmoMate): face emotion model (HSEmotion mobilenet_7) and conversion script"
```

---

### Task 2: Score classifier

**Files:**
- Create: `EmoMate/src/capabilities/perception/faceEmotion.ts`
- Create: `EmoMate/src/capabilities/perception/faceEmotion.test.ts`
- Modify: `EmoMate/src/capabilities/perception/perceptionConfig.ts` (remove `EMOTION_SAMPLE_MS`, `EMOTION_STABILITY_COUNT`, `EMOTION_MIN_CONFIDENCE` in Task 3, not here)

**Interfaces:**
- Produces:
  - `export type FaceEmotion = 'joy' | 'sadness' | 'surprise' | 'neutral';`
  - `export const EMOTION_MODEL_CLASSES = ['anger','disgust','fear','happiness','neutral','sadness','surprise'] as const;`
  - `export function classifyFaceEmotion(scores: ArrayLike<number>, avgEyeOpen: number, yaw: number): FaceEmotion | null` (a worklet-safe plain function: add `'worklet';`, it is not called on the frame thread now but keep it cheap)
  - Config constants in `perceptionConfig.ts`: `EMOTION_JOY_MIN = 0.6`, `EMOTION_SURPRISE_MIN = 0.6`, `EMOTION_SAD_MIN = 0.4`, `EMOTION_SAD_MIN_EYE_OPEN = 0.35`, `EMOTION_MAX_YAW = 25` — with a comment that they come from the 2026-12-06 device data.

- [ ] **Step 1: Write the failing tests**

Helper `s(p: Partial<Record<typeof EMOTION_MODEL_CLASSES[number], number>>)` builds a 7-array (missing = 0).

```ts
it('joy at or above 0.6', () => expect(classifyFaceEmotion(s({ happiness: 0.6, neutral: 0.4 }), 0.99, 0)).toBe('joy'));
it('joy below 0.6 is neutral', () => expect(classifyFaceEmotion(s({ happiness: 0.56, neutral: 0.29 }), 0.51, 0)).toBe('neutral'));
it('surprise at 0.63', () => expect(classifyFaceEmotion(s({ surprise: 0.63, fear: 0.36 }), 1, 0)).toBe('surprise'));
it('surprise leak 0.5 in a calm face is neutral', () => expect(classifyFaceEmotion(s({ surprise: 0.5, neutral: 0.25 }), 1, 0)).toBe('neutral'));
it('sadness at 0.43 with open eyes', () => expect(classifyFaceEmotion(s({ sadness: 0.43, neutral: 0.25 }), 0.73, -11)).toBe('sadness'));
it('sadness with closed eyes is not trusted', () => expect(classifyFaceEmotion(s({ sadness: 0.79, disgust: 0.15 }), 0.03, 1)).toBeNull());
it('sadness at eye-open exactly 0.35 is trusted', () => expect(classifyFaceEmotion(s({ sadness: 0.5 }), 0.35, 0)).toBe('sadness'));
it('anger / disgust / fear never win', () => expect(classifyFaceEmotion(s({ anger: 0.9, disgust: 0.05, fear: 0.05 }), 0.9, 0)).toBe('neutral'));
it('head turned beyond 25 degrees is not trusted', () => {
  expect(classifyFaceEmotion(s({ anger: 0.37, neutral: 0.32 }), 0.58, 50)).toBeNull();
  expect(classifyFaceEmotion(s({ happiness: 0.99 }), 0.99, -26)).toBeNull();
  expect(classifyFaceEmotion(s({ happiness: 0.99 }), 0.99, 25)).toBe('joy');
});
it('highest of joy/sadness/surprise wins when both pass', () => expect(classifyFaceEmotion(s({ happiness: 0.3, sadness: 0.45 }), 0.9, 0)).toBe('sadness'));
```

- [ ] **Step 2: Run to verify failure**

Run: `cd EmoMate && npx jest src/capabilities/perception/faceEmotion.test.ts`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement `classifyFaceEmotion`**

Order: yaw gate → pick the highest of happiness/sadness/surprise among those at or above their threshold → sadness + eye gate → otherwise neutral.

- [ ] **Step 4: Run to verify pass** — same command, all PASS.

- [ ] **Step 5: Commit**

```bash
git add EmoMate/src/capabilities/perception/faceEmotion.ts EmoMate/src/capabilities/perception/faceEmotion.test.ts EmoMate/src/capabilities/perception/perceptionConfig.ts
git commit -m "feat(EmoMate): classify facial emotion from expression model scores"
```

---

### Task 3: 1-second voting stabilizer

**Files:**
- Modify (rewrite): `EmoMate/src/capabilities/perception/emotionStabilizer.ts`
- Modify (rewrite): `EmoMate/src/capabilities/perception/emotionStabilizer.test.ts`
- Modify: `EmoMate/src/capabilities/perception/perceptionConfig.ts`

**Interfaces:**
- Consumes: `FaceEmotion` from Task 2.
- Produces:
  - `export interface EmotionStabilizer { current: FaceEmotion; samples: { at: number; emotion: FaceEmotion }[] }`
  - `export const initialEmotionStabilizer: EmotionStabilizer` (`current: 'neutral'`, `samples: []`)
  - `export function sampleEmotion(s: EmotionStabilizer, emotion: FaceEmotion, now: number): { state: EmotionStabilizer; changed: boolean }`
  - Config: `EMOTION_WINDOW_MS = 1000`, `EMOTION_MAX_WINDOW_MS = 2000`, `EMOTION_MIN_SAMPLES = 3`, `EMOTION_AGREE_RATIO = 0.75`. Remove `EMOTION_SAMPLE_MS`, `EMOTION_STABILITY_COUNT`, `EMOTION_MIN_CONFIDENCE`.

Algorithm (not determined by the tests alone): append the sample; drop samples older than `now - EMOTION_MAX_WINDOW_MS`; the window is the samples within `EMOTION_WINDOW_MS`, or all kept samples (≤ 2 s) if that has fewer than `EMOTION_MIN_SAMPLES`; if the window has ≥ `EMOTION_MIN_SAMPLES` and the most common label has share ≥ `EMOTION_AGREE_RATIO` and differs from `current`, switch and report `changed`. Callers pass only trusted samples (null is skipped by the caller).

- [ ] **Step 1: Write the failing tests** (replace the old file)

```ts
const feed = (s: EmotionStabilizer, list: [FaceEmotion, number][]) => { let r = { state: s, changed: false }; const changes: boolean[] = []; for (const [e, t] of list) { r = sampleEmotion(r.state, e, t); changes.push(r.changed); } return { state: r.state, changes }; };

it('confirms joy after 1 s at 5 samples/s', () => {
  const r = feed(initialEmotionStabilizer, [['joy', 0], ['joy', 200], ['joy', 400], ['joy', 600], ['joy', 800]]);
  expect(r.state.current).toBe('joy');
  expect(r.changes.indexOf(true)).toBe(2); // third sample: 3 samples, 100 %
});
it('one off-sample in a 1 s window does not block confirmation', () => {
  const r = feed(initialEmotionStabilizer, [['joy', 0], ['neutral', 200], ['joy', 400], ['joy', 600], ['joy', 800]]);
  expect(r.state.current).toBe('joy'); // 4 of 5 = 0.8
});
it('a mixed window does not confirm', () => {
  const r = feed(initialEmotionStabilizer, [['joy', 0], ['neutral', 200], ['joy', 400], ['neutral', 600]]);
  expect(r.state.current).toBe('neutral');
  expect(r.changes).toEqual([false, false, false, false]);
});
it('returns to neutral in about 1 s', () => {
  const joy = feed(initialEmotionStabilizer, [['joy', 0], ['joy', 200], ['joy', 400]]).state;
  const r = feed(joy, [['neutral', 1600], ['neutral', 1800], ['neutral', 2000]]);
  expect(r.state.current).toBe('neutral');
  expect(r.changes[2]).toBe(true);
});
it('stretches to 2 s when samples are sparse (two faces, ~2.5/s)', () => {
  const r = feed(initialEmotionStabilizer, [['sadness', 0], ['sadness', 400], ['sadness', 800]]);
  expect(r.state.current).toBe('sadness'); // 3 samples within 1 s anyway
  const r2 = feed(initialEmotionStabilizer, [['sadness', 0], ['sadness', 600], ['sadness', 1200]]);
  expect(r2.state.current).toBe('sadness'); // 1 s window has 2, the 2 s window has 3
});
it('samples older than 2 s are dropped', () => {
  const r = feed(initialEmotionStabilizer, [['joy', 0], ['joy', 100], ['joy', 2500]]);
  expect(r.state.current).toBe('neutral');
  expect(r.state.samples).toHaveLength(1);
});
it('a repeated confirmed emotion does not report changed again', () => {
  const r = feed(initialEmotionStabilizer, [['joy', 0], ['joy', 200], ['joy', 400], ['joy', 600]]);
  expect(r.changes).toEqual([false, false, true, false]);
});
```

- [ ] **Step 2: Run to verify failure**

Run: `cd EmoMate && npx jest src/capabilities/perception/emotionStabilizer.test.ts`
Expected: FAIL (signature / shape mismatch).

- [ ] **Step 3: Rewrite `emotionStabilizer.ts`** per the algorithm above.

- [ ] **Step 4: Run to verify pass** — same command, all PASS. (`trackReducer.ts` will not type-check until Task 4; do not run `tsc` yet.)

- [ ] **Step 5: Commit**

```bash
git add EmoMate/src/capabilities/perception/emotionStabilizer.ts EmoMate/src/capabilities/perception/emotionStabilizer.test.ts EmoMate/src/capabilities/perception/perceptionConfig.ts
git commit -m "feat(EmoMate): 1-second voting stabilizer for facial emotion"
```

---

### Task 4: Track reducer uses model scores; remove the rule algorithm

**Files:**
- Modify: `EmoMate/src/capabilities/perception/types.ts` (`FaceSample`)
- Modify: `EmoMate/src/capabilities/perception/trackReducer.ts:1-6, 160-185`
- Modify: `EmoMate/src/capabilities/perception/trackReducer.test.ts` (fixture + emotion tests)
- Modify: `EmoMate/src/capabilities/perception/presentPeople.test.ts:44` (fixture)
- Modify: `EmoMate/src/capabilities/perception/usePerceptionFrames.ts` (drop the `mouthAspectRatio` field and import; set `runLandmarks: false`)
- Delete: `EmoMate/src/capabilities/vision/faceDetection/emotionAlgorithm.ts`; remove its export from `faceDetection/index.ts`
- Modify: `EmoMate/src/capabilities/vision/faceDetection/faceFeatures.ts` (delete `calculateMouthAspectRatio` and `MLKitLandmarks` if nothing else uses them — check with grep)
- Modify: `EmoMate/src/constants/vision.ts` (delete `EMOTION_THRESHOLDS`, `EmotionThresholds`)

**Interfaces:**
- Consumes: `classifyFaceEmotion` (Task 2), `sampleEmotion` / `EmotionStabilizer` (Task 3).
- Produces: `FaceSample` = `{ trackingId; box; smilingProbability; avgEyeOpen; yaw; pitch; emotionScores?: number[] }` (`mouthAspectRatio` removed). `emotionScores` = the 7 model scores, present only on the face the model ran on this frame. `Track.emotion` is now the Task 3 `EmotionStabilizer`; `t.emotion.current` keeps its meaning (presentPeople, usePerception debug read it unchanged).

- [ ] **Step 1: Update fixtures and write the failing tests**

Fixture `face()` drops `mouthAspectRatio`. Replace the old `joy = { smilingProbability: 0.9, avgEyeOpen: 0.8 }` with `joyScores = [0, 0, 0, 0.95, 0.05, 0, 0]`, used as `face(id, x, { emotionScores: joyScores, avgEyeOpen: 0.9 })`. Rewrite the existing emotion tests to feed frames 200 ms apart and add:

```ts
it('emits emotion-changed for me after ~1 s of joy scores', ...)           // once the track is the user (set up as the existing emotion tests do), the 3rd scored frame 200 ms apart emits { type: 'emotion-changed', subjectKey: 'me', emotion: 'joy' }
it('frames without scores leave a track emotion untouched', ...)           // joy confirmed, then 10 frames with no emotionScores: current stays 'joy', no events
it('two faces: only the scored face is sampled', ...)                      // face A has joyScores, face B none, for 5 frames: A becomes joy, B stays neutral
it('sadness with closed eyes never confirms', ...)                         // sadScores [0,0.15,0,0,0.05,0.8,0] with avgEyeOpen 0.03 for 10 frames: no emotion-changed
it('confirmed neutral emits no event', ...)                                // existing behavior kept
```

- [ ] **Step 2: Run to verify failure**

Run: `cd EmoMate && npx jest src/capabilities/perception/trackReducer.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

In the per-track loop: skip the track if `f.emotionScores == null`; `const e = classifyFaceEmotion(f.emotionScores, f.avgEyeOpen, f.yaw)`; skip if `e == null`; otherwise `sampleEmotion(t.emotion, e, now)`; event rules unchanged. Delete the old algorithm, constants and landmark code listed above.

- [ ] **Step 4: Verify**

Run: `cd EmoMate && npx jest src/capabilities/perception && npx tsc --noEmit`
Expected: all PASS, tsc clean. `grep -rn "emotionAlgorithm\|EMOTION_THRESHOLDS\|mouthAspectRatio\|detectEmotionFromFace" src` → nothing.

- [ ] **Step 5: Commit**

```bash
git add -A EmoMate/src
git commit -m "feat(EmoMate): track emotion from model scores, remove MLKit emotion rules"
```

---

### Task 5: Face crop and round-robin helpers

**Files:**
- Modify: `EmoMate/src/capabilities/perception/frameMath.ts`
- Modify: `EmoMate/src/capabilities/perception/frameMath.test.ts`

**Interfaces:**
- Produces:
  - `export function faceToModelInput(pixels: Uint8Array, srcW: number, srcH: number, bytesPerRow: number, channels: ChannelOrder, orientation: FrameOrientation, bounds: { x: number; y: number; width: number; height: number }, size: number, out: Uint8Array): void` — `bounds` are MLKit raw-buffer pixels (same as `frameBoxToUpright`'s input). Square crop in the **upright** picture centered on the face, side = max(upright face width, height) in pixels, nearest-neighbour, out-of-picture coordinates clamped to the edge; RGB into `out` (size*size*3). Worklet.
  - `export function nextEmotionFace(trackingIds: readonly number[], lastId: number): number` — the smallest id greater than `lastId`, wrapping to the smallest id; `-1` for an empty list. Worklet.
- Reuse the raw↔upright mapping of `frameToModelInput` (extract a shared worklet helper rather than duplicating the four branches).

- [ ] **Step 1: Write the failing tests**

Build a small synthetic BGRA buffer where each pixel encodes its own (x, y) (e.g. R = x, G = y, B = 7), `bytesPerRow` padded (> width*4) to catch stride bugs.

```ts
it("'up': centre pixel of a square crop is the face centre", ...)      // 40x40 buffer, bounds {x:10,y:10,w:10,h:10}, size 10 → out at (5,5) has R≈15, G≈15
it("'up': a tall face gets a square crop of side = height", ...)       // bounds {x:10,y:5,w:6,h:20}, size 20 → top-left out pixel R≈3 (13-10), G≈5
it('clamps at the picture edge', ...)                                  // bounds at the corner {x:0,y:0,w:10,h:10} with side expanding past 0 → no NaN, values within 0..39
it('rgba channel order', ...)                                          // R and B swapped vs bgra
it("'right': matches frameToModelInput on a whole-picture square crop", ...) // square buffer, bounds = whole buffer → same bytes as frameToModelInput(size)
it('nextEmotionFace rotates and wraps', () => {
  expect(nextEmotionFace([5, 2, 9], -1)).toBe(2);
  expect(nextEmotionFace([5, 2, 9], 2)).toBe(5);
  expect(nextEmotionFace([5, 2, 9], 9)).toBe(2);
  expect(nextEmotionFace([7], 7)).toBe(7);
  expect(nextEmotionFace([], 3)).toBe(-1);
});
```

- [ ] **Step 2: Run to verify failure** — `cd EmoMate && npx jest src/capabilities/perception/frameMath.test.ts` → FAIL.
- [ ] **Step 3: Implement both functions** (and the shared mapping helper; existing `frameToModelInput` tests must still pass).
- [ ] **Step 4: Run to verify pass** — same command, all PASS.
- [ ] **Step 5: Commit**

```bash
git add EmoMate/src/capabilities/perception/frameMath.ts EmoMate/src/capabilities/perception/frameMath.test.ts
git commit -m "feat(EmoMate): face crop and round-robin helpers for the emotion model"
```

---

### Task 6: Run the model in the frame output

**Files:**
- Modify: `EmoMate/src/capabilities/perception/usePerceptionFrames.ts`

**Interfaces:**
- Consumes: `faceToModelInput`, `nextEmotionFace` (Task 5); `FaceSample.emotionScores` (Task 4); `classifyFaceEmotion` (Task 2, debug log only).
- Produces: `FrameSnapshot.faces[i].emotionScores` on at most one face per snapshot.

- [ ] **Step 1: Implement**

- Load `require('../../../assets/models/face_emotion.tflite')` with `useTensorflowModel`, same pattern and error log as the object detector. Constant `EMOTION_INPUT_SIZE = 224`.
- `WorkletState` gains `lastEmotionId: number` (init `-1`, reset when the camera key changes).
- After the faces loop and **outside** the face `try` (its own `try/catch`, errors go to `meta.error` as `emotion: ...`): if the model is loaded, faces exist, pixel format is bgra/rgba and `frame.hasPixelBuffer`, pick `id = nextEmotionFace(ids, st.lastEmotionId)`, crop with `faceToModelInput` using that face's raw `bounds` and `orientation`, `runSync`, copy the 7 floats into a plain `number[]` on that `FaceSample`, store `st.lastEmotionId = id`. Get the pixel buffer once per frame and share it with the object detector. Faces must be pushed before this step so a model error never drops them. Add `meta.emotionMs` and show the average in the existing debug summary.
- Debug log (debug mode only, ≈1 line/s, in `deliver`): for the last scored face, `[usePerceptionFrames] emotion #id scores a=.. d=.. f=.. h=.. n=.. s=.. u=.. → <classification|null> smile=.. eye=.. yaw=..`.
- Add the model to the `onFrame` dependency list.

- [ ] **Step 2: Verify**

Run: `cd EmoMate && npx tsc --noEmit && npx jest`
Expected: tsc clean, all tests PASS.

- [ ] **Step 3: Commit**

```bash
git add EmoMate/src/capabilities/perception/usePerceptionFrames.ts
git commit -m "feat(EmoMate): run the face emotion model in the perception frame output"
```

---

### Task 7: Softer sadness wording; no motion on sadness; 60 s motion cooldown

**Files:**
- Modify: `EmoMate/src/capabilities/perception/eventText.ts` (+ test `eventText.test.ts`)
- Modify: `EmoMate/src/capabilities/perception/sceneBlock.ts` (+ `sceneBlock.test.ts`)
- Modify: `EmoMate/src/capabilities/people/recognition/recognitionPrompt.ts` (+ `recognitionPrompt.test.ts`)
- Modify: `EmoMate/src/capabilities/motion/MotionCoordinator.ts`
- Create: `EmoMate/src/capabilities/motion/MotionCoordinator.test.ts`

**Interfaces:**
- Produces:
  - `export function moodPhrase(emotion: EmotionType): string` in `eventText.ts` — `'好像有点难过'` for sadness, `EMOTION_ZH[emotion]` otherwise. Used in the three "看起来…" places; `overlayMath.ts` keeps `EMOTION_ZH`.
  - `motionCoordinator.onCameraEmotion(emotion: EmotionType, now: number = Date.now()): void`
  - `const CAMERA_EMOTION_COOLDOWN_MS = 60_000` in `MotionCoordinator.ts`; per-emotion last-played timestamps in a module `Map`, not cleared by `reset()`. Add `__resetCameraCooldownForTests()` export only if the tests need it (prefer advancing `now`).

- [ ] **Step 1: Write the failing tests**

```ts
// eventText.test.ts
expect(describeEvent({ type: 'emotion-changed', at: 0, subjectKey: 'me', emotion: 'sadness' }, nameOf)).toBe('你看起来好像有点难过');
expect(describeEvent({ type: 'emotion-changed', at: 0, subjectKey: 'me', emotion: 'joy' }, nameOf)).toBe('你看起来开心');
// sceneBlock.test.ts
expect(formatSceneBlock({ position: 'front', userEmotion: 'sadness', objects: [] })).toContain('用户看起来好像有点难过。');
// recognitionPrompt.test.ts: a presentNow sure face with emotion 'sadness' → line contains ',看起来好像有点难过'
// MotionCoordinator.test.ts (register a jest.fn handler; reset() before each test, then mockClear() since reset() itself sends the idle preset)
it('sadness plays nothing', ...)                       // onCameraEmotion('sadness', 0) → handler not called
it('joy plays the happy preset when idle', ...)        // handler called with { type: 'playPreset', data: { name: 'happy' } }
it('same emotion within 60 s plays nothing', ...)      // joy at t, reset() (back to Idle), joy at t+59_999 → no call; joy at t+60_000 → called
it('cooldown is per emotion', ...)                     // joy at t, then surprise at t+1000 → 'surprised' preset sent
it('ignored while not idle does not start the cooldown', ...) // onAIThinking(true); joy at t (ignored); onAIThinking(false); joy at t+1000 → called
```

Use distinct base timestamps per test (e.g. 1e6, 2e6, …) so the module-level cooldown map does not leak between tests.

- [ ] **Step 2: Run to verify failure**

Run: `cd EmoMate && npx jest src/capabilities/perception src/capabilities/people/recognition src/capabilities/motion`
Expected: the new assertions FAIL.

- [ ] **Step 3: Implement** `moodPhrase` and use it in the three places; in `onCameraEmotion` return early for sadness, check/set the cooldown only on the path that actually sends the preset.

- [ ] **Step 4: Verify** — same jest command plus `npx tsc --noEmit`: all PASS, clean.

- [ ] **Step 5: Commit**

```bash
git add -A EmoMate/src
git commit -m "feat(EmoMate): softer sadness wording, no avatar motion on sadness, 60 s camera motion cooldown"
```

---

### Task 8: Docs

**Files:**
- Modify: `EmoMate/docs/EMOTION_VISION.md`, `EmoMate/docs/VISION_FEATURES.md`, `EmoMate/docs/diagrams/emotion-fusion.mermaid`
- Modify: `CLAUDE.md` (repo root) and `EmoMate/CLAUDE.md` — the "MLKit smilingProbability + eyeOpenProbability" / facial emotion lines

- [ ] **Step 1: Update** — facial emotion now: expression model (HSEmotion mobilenet_7, on device) on one face per 200 ms tick, four emotions, gates (eye < 0.35 for sadness, |yaw| > 25°), 1 s voting stabilizer, sadness wording, motion rules (no motion on sadness, 60 s cooldown). Remove descriptions of the rule thresholds and the 7.5 s stabilizer. No completion-percentage claims.
- [ ] **Step 2: Verify** — `grep -rn "EMOTION_THRESHOLDS\|emotionAlgorithm\|smilingProbability + eyeOpen" CLAUDE.md EmoMate/CLAUDE.md EmoMate/docs --include=*.md --include=*.mermaid | grep -v superpowers` → nothing.
- [ ] **Step 3: Commit**

```bash
git add CLAUDE.md EmoMate/CLAUDE.md EmoMate/docs
git commit -m "docs(EmoMate): facial emotion model"
```

---

### Task 9: Device verification (the user tests, Claude reads the Metro log)

- [ ] **Step 1:** Start Metro in debug mode in the background with output to a log file (`cd EmoMate && npm run debug < /dev/null > <scratchpad>/metro.log 2>&1`); the user fully closes and reopens the app and picks the server, so the debug config is loaded.
- [ ] **Step 2:** User checks, Claude confirms in the log:
  1. Calm face for 10 s: no negative emotion; overlay shows 平静.
  2. Smile ~1 s: 开心 on the overlay and an `emotion-changed` (joy) event; avatar does the happy motion when idle.
  3. Smile again within 60 s: event dedup as before, no repeated avatar motion.
  4. Sad face: 难过 recorded; observation timeline says "你看起来好像有点难过"; no avatar motion.
  5. Eyes closed / squint for 5 s: never 难过.
  6. Surprise: 惊讶 recorded; avatar reacts when idle.
  7. Debug summary: `snapshots/s` ≈ 5, emotion ms ≈ 35, no `emotion:` errors; phone not noticeably hot after a few minutes.
- [ ] **Step 3:** Report results to the user. Do not push or merge.
