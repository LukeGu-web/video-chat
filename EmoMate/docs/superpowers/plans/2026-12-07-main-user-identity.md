# 阶段 2:主用户身份 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 主用户只由认人确认(不再按"前置单人"猜),被动认人改在相机帧上做,第一次见面时兰兰问称呼并建立主用户。

**Architecture:** 帧处理 worklet 对一张合格的脸(按 roll 转正、侧脸 ≤ 30°)算 MobileFaceNet 特征,随 `FaceSample` 回到 JS;纯函数 `frameRecognition.ts` 按跟踪累积、平均、给出结论和复核节奏;`trackReducer` 按帧上结论绑定 `isMe` / `faceLabel`,删掉"前置单人就是用户"和跟踪器触发的静音拍照。需要裁脸图片(用户指定 `.face=`、自动补头像)时拍一张照片,在照片里找和这张脸特征最像的那张裁下来。初次见面是一个纯触发函数 + 当前画面块里的一段 + 只在这时接受的 `me.face`。

**Tech Stack:** React Native 0.88 / Expo SDK 58、react-native-vision-camera 5(frame output worklet)、react-native-fast-tflite(`mobilefacenet.tflite`)、MLKit face detector、Zustand、MMKV、Jest(jest-expo)。

**Spec:** `EmoMate/docs/superpowers/specs/2026-12-06-vision-priority-and-main-user-design.md`(第 1 节、第 3 节里 look 的条件、"分阶段"的阶段 2、测试)。提示词结构以 `2026-12-07-prompt-restructure-design.md`(已合并到 main c118dda)为准:原设计里的"场景块 / 认人块"现在是当前画面块(`capabilities/prompt/frameBlock.ts`)和短期记忆里的"刚才见过的人"。

参考试验代码:分支 `spike/frame-recognition`(c632ea9)的 `usePerceptionFrames.ts` 第 2b 步、`frameRecSpike.ts`(帧上裁脸、归一化、多帧平均、按跟踪记录)。只参考,不合并那个分支。

## Global Constraints

- 代码注释用英文;提示文案和兰兰说的话按本计划给的原文写。
- 新逻辑是纯函数并有单元测试,测试放在代码旁(`*.test.ts`)。
- 帧上和照片上的特征必须可比:同一模型 `mobilefacenet.tflite`、同一裁法(中心在脸框中心、边长取脸框长边)、同一归一化 `(v − 127.5) / 128`、输出 L2 归一化。
- 认人阈值沿用 `recognitionConfig.ts`:sure 0.42、maybe 0.30、margin 0.10;帧上用自己的一组常量(起点同值),放 `recognitionConfig.ts`,Task 4 的真机测试后可能调整。
- 帧处理代码在 worklet 里只能调用标了 `'worklet'` 的函数;结果用现有的 `deliver` / `scheduleOnRN` 路径回到 JS。
- 每个任务结束时 `cd EmoMate && npx tsc --noEmit` 无错误,`npx jest` 全部通过。
- 工作分支:从 `main` 拉出 `feat/main-user-identity`。
- 合并前必须真机验证(Task 9)。iOS 开发版走 EAS;本计划不加原生依赖,JS 改动用 Metro 即可。

## Review Focus

1. **前置两张脸,一个是用户、一个是朋友**:只有被认成主用户的那条跟踪 `isMe`,朋友不会因为"后来只剩他一个"或"和用户头像有点像但不够 sure"而变成用户——Task 5 的测试。
2. **复核时结论来回跳(sure ↔ maybe,或者第一名在两人之间跳)**:只有连续两次复核都确定是另一个人 / 陌生人才改绑,maybe 不改绑——Task 2 的测试。
3. **切换摄像头、场景重置、会话换了**:按跟踪累积的特征清空;跟踪上旧会话的 `faceLabel` 不再指向新会话的 fN——Task 2、Task 5 的测试。
4. **别人对着镜头说"这是我"**:不在初次见面块里的 `me.face=fN` 一律忽略——Task 7 的测试。
5. **头像库是空的或主用户没有头像**:帧上认人全判陌生人,不报错;初次见面能触发——Task 2、Task 7 的测试。

---

### Task 1: 帧上算特征(只出数据和日志,不改行为)

**Files:**
- Modify: `EmoMate/src/capabilities/perception/frameMath.ts`(新增 `faceToEmbedInput`)、`EmoMate/src/capabilities/perception/types.ts`、`EmoMate/src/capabilities/perception/usePerceptionFrames.ts`、`EmoMate/src/capabilities/people/recognition/recognitionConfig.ts`
- Test: `EmoMate/src/capabilities/perception/frameMath.test.ts`

**Interfaces:**
- Produces:
  - `FaceSample` 新增 `roll: number`、`embedding?: number[]`(L2 归一化,长度同模型输出;只在这一帧算过特征的那张脸上)
  - `faceToEmbedInput(pixels, srcW, srcH, bytesPerRow, channels, orientation, bounds, rollDeg: number, size: number, out: Float32Array): void`(`'worklet'`)——同 `faceToModelInput` 的裁法,但先按 `-rollDeg` 绕脸中心旋转采样坐标(把歪头转正),双线性采样,直接写入 `(v − 127.5) / 128`
  - `isEmbeddableFace(face: { box: NormBox; yaw: number }): boolean`(`'worklet'`)——`|yaw| ≤ FRAME_MAX_YAW_DEG` 且 `box.width ≥ FRAME_MIN_FACE_WIDTH`
  - `recognitionConfig.ts`:`FRAME_MAX_YAW_DEG = 30`、`FRAME_MIN_FACE_WIDTH = 0.12`(归一化宽度)、`FRAME_SURE = 0.42`、`FRAME_MAYBE = 0.3`、`FRAME_MARGIN = 0.1`

- [ ] **Step 1: 写失败的测试**

```ts
describe('faceToEmbedInput', () => {
  it('normalizes pixels to (v - 127.5) / 128', () => {
    // 4x4 grey frame (value 255), whole-frame face box, no roll
    const out = new Float32Array(2 * 2 * 3);
    faceToEmbedInput(greyFrame(4, 4, 255), 4, 4, 16, 'rgba', 'up', { x: 0, y: 0, width: 4, height: 4 }, 0, 2, out);
    expect([...out].every((v) => Math.abs(v - (255 - 127.5) / 128) < 1e-6)).toBe(true);
  });
  it('rolling the crop by the head roll puts a tilted feature back upright', () => {
    // a bright dot right of centre in the upright crop when roll = 0 ...
    const upright = sampleDot(0);
    // ... is found at the same output pixel when the face (and dot) is rotated by 20 deg and roll = 20
    expect(brightestIndex(sampleDot(20, { rollDeg: 20 }))).toBe(brightestIndex(upright));
  });
});

describe('isEmbeddableFace', () => {
  it('takes frontal faces of a usable size only', () => {
    expect(isEmbeddableFace({ box: box(0.3), yaw: 10 })).toBe(true);
    expect(isEmbeddableFace({ box: box(0.3), yaw: 31 })).toBe(false);
    expect(isEmbeddableFace({ box: box(0.1), yaw: 0 })).toBe(false);
  });
});
```

(`greyFrame`、`sampleDot`、`brightestIndex`、`box` 写在测试文件里;`sampleDot(angle, opts)` 造一帧在脸框内按 `angle` 旋转过的亮点,再用给定 roll 采样。)

- [ ] **Step 2: 运行,确认失败**

Run: `cd EmoMate && npx jest src/capabilities/perception/frameMath.test.ts`
Expected: FAIL(`faceToEmbedInput` / `isEmbeddableFace` 未导出)

- [ ] **Step 3: 实现**

- `frameMath.ts`:两个 worklet 函数。roll 的符号以 MLKit `rollAngle` 为准(正值 = 头向右肩倾,实现者用真机日志核对一次并在注释里写明)。
- `usePerceptionFrames.ts`:加载 `assets/models/mobilefacenet.tflite`(同试验);人脸步骤记下 `roll: f.rollAngle`;在表情模型之后加"特征"一步:在 `isEmbeddableFace` 的脸里按 `nextEmotionFace` 轮流选一张(`WorkletState.lastEmbedId`),每帧最多一张,算出特征放进那张脸的 `embedding`。`FrameMeta` / 调试窗口加 `embedMs` / `embRuns`(同试验)。
- 调试模式下,JS 侧每秒每条跟踪打一行 `[FrameRec] #id roll yaw w | top2 scores -> verdict`(同试验的 `frameRecSpike` 日志格式,文件名改成 `frameRecDebug.ts`,只在 `debug` 时调用),供 Task 4 的真机测试读。

- [ ] **Step 4: 运行测试和类型检查**

Run: `cd EmoMate && npx jest src/capabilities/perception && npx tsc --noEmit`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add EmoMate/src/capabilities/perception EmoMate/src/capabilities/people/recognition/recognitionConfig.ts
git commit -m "feat(EmoMate): face embeddings on frame crops, roll-aligned, debug log only"
```

---

### Task 2: 按跟踪累积和判定(纯函数)

**Files:**
- Create: `EmoMate/src/capabilities/people/recognition/frameRecognition.ts`、`frameRecognition.test.ts`
- Modify: `recognitionConfig.ts`

**Interfaces:**
- Consumes: Task 1 `FaceSample.embedding`;`scorePeople` / `classify` 的 `PersonScore`、`Verdict`;`GalleryFace`
- Produces:
  - 常量:`FRAME_FIRST_SAMPLES = 3`、`FRAME_AVG_SAMPLES = 5`、`FRAME_RECHECK_MS = 30_000`、`FRAME_RECHECK_SINGLE_MS = 60_000`、`FRAME_REBIND_CONFIRMATIONS = 2`
  - `interface TrackRecognition { samples: Float32Array[]; decided: Binding | null; decidedAt: number; pending: { binding: Binding; count: number } | null }`
  - `type Binding = { kind: 'me' } | { kind: 'person'; personId: string } | { kind: 'stranger' }`
  - `type FrameRecState = { epoch: number; byTrack: Record<number, TrackRecognition> }`
  - `classifyFrame(embedding: Float32Array, gallery: GalleryFace[]): Verdict`——`scorePeople` + 帧上阈值(`FRAME_SURE` / `FRAME_MAYBE` / `FRAME_MARGIN`)
  - `bindingOf(v: Verdict): Binding | null`——sure + `ME_ID` → me;sure 别人 → person;stranger → stranger;maybe → `null`(不下结论)
  - `addSamples(s: FrameRecState, faces: { trackingId: number; embedding?: number[] }[], liveIds: number[]): FrameRecState`——只留最近 `FRAME_AVG_SAMPLES` 个;不在 `liveIds` 里的跟踪删掉
  - `dueTracks(s: FrameRecState, faceCount: number, now: number): number[]`——还没结论且样本 ≥ `FRAME_FIRST_SAMPLES`;或有结论、样本 ≥ `FRAME_FIRST_SAMPLES` 且距上次结论 ≥ 复核间隔(`faceCount === 1` 用 `FRAME_RECHECK_SINGLE_MS`,否则 `FRAME_RECHECK_MS`)。每次最多返回一个(按 trackingId 轮流,最久没判的优先)
  - `decide(s: FrameRecState, trackingId: number, verdict: Verdict, now: number): { state: FrameRecState; changed: Binding | null }`——规则见测试;判定后清空该跟踪的样本(下次复核重新攒)
  - `resetFrameRec(epoch: number): FrameRecState`——换摄像头 / 场景重置时用新 epoch 清空

- [ ] **Step 1: 写失败的测试**

```ts
describe('first verdict', () => {
  it('waits for 3 samples, then binds sure / stranger, not maybe', () => {
    let s = addSamples(resetFrameRec(1), [face(7)], [7]);
    expect(dueTracks(s, 1, 0)).toEqual([]);
    s = addSamples(addSamples(s, [face(7)], [7]), [face(7)], [7]);
    expect(dueTracks(s, 1, 0)).toEqual([7]);
    expect(decide(s, 7, sure('me'), 0).changed).toEqual({ kind: 'me' });
    expect(decide(s, 7, maybe('p1'), 0).changed).toBeNull();
    expect(decide(s, 7, stranger(), 0).changed).toEqual({ kind: 'stranger' });
  });
});

describe('recheck', () => {
  it('rechecks every 30 s with several faces, every 60 s with one', () => {
    const s = decided(7, { kind: 'me' }, 0); // helper: decided at t=0, 3 fresh samples
    expect(dueTracks(s, 2, 29_999)).toEqual([]);
    expect(dueTracks(s, 2, 30_000)).toEqual([7]);
    expect(dueTracks(s, 1, 59_999)).toEqual([]);
    expect(dueTracks(s, 1, 60_000)).toEqual([7]);
  });
  it('rebinds only after two sure rechecks in a row for someone else', () => {
    let s = decided(7, { kind: 'person', personId: 'p1' }, 0);
    let r = decide(s, 7, sure('p2'), 30_000);
    expect(r.changed).toBeNull();
    r = decide(r.state, 7, maybe('p2'), 60_000); // maybe breaks the run
    r = decide(r.state, 7, sure('p2'), 90_000);
    expect(r.changed).toBeNull();
    r = decide(r.state, 7, sure('p2'), 120_000);
    expect(r.changed).toEqual({ kind: 'person', personId: 'p2' });
  });
  it('a recheck agreeing with the binding clears a pending change', () => {
    let r = decide(decided(7, { kind: 'me' }, 0), 7, stranger(), 60_000);
    r = decide(r.state, 7, sure('me'), 120_000);
    r = decide(r.state, 7, stranger(), 180_000);
    expect(r.changed).toBeNull();
  });
});

describe('scene changes', () => {
  it('drops samples of tracks no longer live and everything on reset', () => {
    const s = addSamples(addSamples(resetFrameRec(1), [face(7), face(8)], [7, 8]), [face(8)], [8]);
    expect(Object.keys(s.byTrack)).toEqual(['8']);
    expect(resetFrameRec(2).byTrack).toEqual({});
  });
});

it('an empty gallery is a stranger', () => {
  expect(classifyFrame(vec(1), []).kind).toBe('stranger');
});
```

- [ ] **Step 2: 运行,确认失败**

Run: `cd EmoMate && npx jest src/capabilities/people/recognition/frameRecognition.test.ts`
Expected: FAIL(模块不存在)

- [ ] **Step 3: 实现** 按 Interfaces。平均 = 各样本相加后再 L2 归一化(同试验 `average`);`decide` 用传入的 verdict,不自己算平均(调用方先 `averageSamples` 再 `classifyFrame`,`averageSamples(t: TrackRecognition): Float32Array` 一并导出)。

- [ ] **Step 4: 运行测试和类型检查**

Run: `cd EmoMate && npx jest src/capabilities/people && npx tsc --noEmit`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add EmoMate/src/capabilities/people/recognition
git commit -m "feat(EmoMate): per-track frame recognition: samples, verdicts, recheck, rebind"
```

---

### Task 3: 主用户头像:至少保留一张 + 一次性检查旧头像

**Files:**
- Create: `EmoMate/src/capabilities/people/mainAvatars.ts`、`mainAvatars.test.ts`
- Modify: `EmoMate/src/store/peopleStore.ts`(`removePhoto`)、`EmoMate/src/screens/PersonDetailScreen.tsx`、`EmoMate/src/capabilities/people/index.ts`

**Interfaces:**
- Produces:
  - `canDeletePhoto(photo: PersonPhoto, photos: PersonPhoto[]): boolean`——主用户(`ME_ID`)的最后一张返回 false,其他都 true
  - `findOutlierAvatars(faces: { photoId: string; embedding: Float32Array }[], minSimilarity = 0.42): string[]`——少于 3 张返回 `[]`;否则返回"和其余每一张的相似度都低于 `minSimilarity`"的 photoId
  - `MAIN_AVATAR_CHECK_KEY = 'main_avatar_check_v1'`(MMKV,存 `{ done: boolean; flagged: string[] }`)
  - `runMainAvatarCheckOnce(): { flagged: string[] }`——没跑过就用 `getGallery()` 里 `personId === ME_ID` 的特征跑一次并存下;跑过就返回存下的(去掉已删除的照片)

文案(原文):
- 删除按钮禁用时的说明:`主用户至少要保留一张头像,不能删除最后一张。`
- 主用户详情页顶部的提示(有 flagged 时):`这几张头像和你的其他头像不太像,可能存进了别人的脸。确认不是你的话可以删掉。`,被标记的照片加一个醒目的边框,删除仍受"至少保留一张"约束。

- [ ] **Step 1: 写失败的测试**

```ts
it('the main user keeps the last avatar', () => {
  expect(canDeletePhoto(photo('a', ME_ID), [photo('a', ME_ID)])).toBe(false);
  expect(canDeletePhoto(photo('a', ME_ID), [photo('a', ME_ID), photo('b', ME_ID)])).toBe(true);
  expect(canDeletePhoto(photo('c', 'p1'), [photo('c', 'p1')])).toBe(true);
});
it('flags an avatar unlike all the others, needs at least 3', () => {
  const me = [emb('a', [1, 0]), emb('b', [0.95, 0.1]), emb('c', [0, 1])];
  expect(findOutlierAvatars(me)).toEqual(['c']);
  expect(findOutlierAvatars(me.slice(1))).toEqual([]);
});
it('removePhoto refuses the main user\'s last avatar', () => {
  // store test with mocked database: one ME photo, removePhoto(id) leaves it in place
});
```

- [ ] **Step 2: 运行,确认失败**

Run: `cd EmoMate && npx jest src/capabilities/people/mainAvatars.test.ts src/store`
Expected: FAIL

- [ ] **Step 3: 实现** 按 Interfaces;`peopleStore.removePhoto` 先查 `canDeletePhoto`,不能删就直接返回(防住所有调用方,包括 `afterReply` 里删错存的自动头像);`PersonDetailScreen` 对主用户显示提示和禁用状态。检查在 `PersonDetailScreen` 打开主用户时调用 `runMainAvatarCheckOnce()`。

- [ ] **Step 4: 运行测试和类型检查**

Run: `cd EmoMate && npx jest && npx tsc --noEmit`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add EmoMate/src/capabilities/people EmoMate/src/store/peopleStore.ts EmoMate/src/screens/PersonDetailScreen.tsx
git commit -m "feat(EmoMate): main user keeps one avatar; flag avatars unlike the rest"
```

---

### Task 4: 真机关卡:陌生人和歪头(执行者和用户一起做)

不写代码,除非要调阈值。Metro 调试模式,读 `[FrameRec]` 日志。

- [ ] **Step 1: 先清理主用户头像**:打开"人物"→主用户,按 Task 3 的提示删掉被标记、确认不是用户的头像。记录删了几张。
- [ ] **Step 2: 陌生人**:一位没存头像的人分别在前置、后置正脸、侧脸各待 10 秒以上。Expected:平均分数(`avg5`)始终低于 `FRAME_SURE`,结论不出现 sure 的熟人。记录最高分。
- [ ] **Step 3: 歪头**:用户和 Tracy 各歪头约 20°。Expected:转正后平均分数 ≥ `FRAME_SURE`(试验里没转正是 0.39–0.47)。
- [ ] **Step 4: 判断**:
  - 两项都过:继续 Task 5。
  - 陌生人出现 sure:按记录的分数提高 `FRAME_SURE` 和 / 或 `FRAME_MARGIN`(只改常量),重测 Step 2–3;调不出一个同时满足两项的值,**停下来问用户**。
- [ ] **Step 5: 记录**:结果写进设计文档"试验结论"一节后面,常量改动和记录一起提交:

```bash
git add EmoMate/docs EmoMate/src/capabilities/people/recognition/recognitionConfig.ts
git commit -m "docs(EmoMate): frame recognition device gate (stranger, tilted head)"
```

---

### Task 5: 接线:帧上认人取代"猜用户"和静音拍照

**Files:**
- Modify: `EmoMate/src/capabilities/perception/trackReducer.ts`、`perceptionConfig.ts`、`usePerception.ts`、`EmoMate/src/capabilities/people/recognition/classify.ts`、`sessionFaces.ts`、`useFaceRecognition.ts`、`EmoMate/src/screens/HomeScreen.tsx`(只在接口变化处)
- 保留:`perception/frameRecDebug.ts`(仍只在调试模式调用)
- Test: `trackReducer.test.ts`、`classify.test.ts`、`sessionFaces.test.ts`、`usePerception` 相关测试按需迁移

**Interfaces:**
- Consumes: Task 2 全部
- Produces:
  - `onFaces` 不再设 `isMe`,不再返回 `recognize`;返回 `{ state, events }`
  - `applyBinding(s: TrackState, trackingId: number, binding: Binding, faceLabel: string | null, now: number): { state: TrackState; events: PerceptionEventDraft[] }`——取代跟踪器触发的 `onRecognized` 分支:me → `isMe = true, faceLabel = null`;person / stranger → `isMe = false`、`faceLabel` 设为会话标签;标签变了时按现有规则产生 person-left(旧标签,走 departed)/ person-appeared(新标签)事件
  - `onRecognized`(用户指令照片的结果)保留,但 `face.isMe` 只在照片判定 sure 主用户时为 true(见 `assignFaces`)
  - `assignFaces(faces, gallery)`:删掉 `position` 参数和前置兜底;`isMe` 只在 sure 且 `personId === ME_ID`
  - `RecognizedFace`(sessionFaces)的 `cropUri` 改成可选 `cropUri?: string`;`SessionFace.cropUri?: string`
  - `useFaceRecognition` 新增 `recognizeFrame(verdict: Verdict, embedding: Float32Array): string | null`——把帧上的非主用户结论并进会话人脸表(`mergeRecognitionWithLabels`,没有 cropUri),返回标签;主用户返回 null
  - 删除:`recognizeNow`、`onRecognitionStarted`、`onRecognitionSkipped`、`Track.recognizeAttempts / lastAttemptAt / recognizing`、`MAX_RECOGNIZE_ATTEMPTS`、`RECOGNIZE_RETRY_MS`
  - 会话换了(`currentSessionState().sessionId` 和上次绑定时不同):`usePerception` 在每次绑定前比较,不同就把所有跟踪的 `faceLabel` 清成 null、`resetFrameRec`,让它们重新判定

- [ ] **Step 1: 写失败的测试**

```ts
// trackReducer.test.ts
it('a lone face on the front camera is not the user until recognized', () => {
  const r = onFaces({ ...initialTrackState, position: 'front' }, [sample(1)], 0);
  expect(r.state.tracks[0].isMe).toBe(false);
});
it('binding a recognized user, then a friend on the same camera', () => {
  let s = onFaces(front(), [sample(1), sample(2)], 0).state;
  s = applyBinding(s, 1, { kind: 'me' }, null, 100).state;
  const r = applyBinding(s, 2, { kind: 'person', personId: 'p1' }, 'f1', 100);
  expect(r.state.tracks.map((t) => [t.isMe, t.faceLabel])).toEqual([[true, null], [false, 'f1']]);
  expect(r.events).toEqual([expect.objectContaining({ type: 'person-appeared', faceLabel: 'f1' })]);
});
it('an unrecognized lone face does not drive the avatar emotion', () => {
  // front camera, one track never bound, joy scores for 1 s -> no emotion-changed event with subjectKey 'me'
});
it('a friend left alone on the front camera stays the friend', () => {
  let s = applyBinding(onFaces(front(), [sample(1), sample(2)], 0).state, 2, { kind: 'person', personId: 'p1' }, 'f1', 0).state;
  s = onFaces(s, [sample(2)], 5_000).state;
  expect(s.tracks.find((t) => t.trackingId === 2)!.isMe).toBe(false);
});
it('rebinding to another label emits left for the old one and appeared for the new one', () => {
  // track 1 bound to f1, applyBinding(..., 'f2') -> person-appeared f2 now, person-left f1 after PERSON_LEFT_CONFIRM_MS
});

// classify.test.ts
it('no fallback: on a front photo nobody is the user unless sure', () => {
  const v = assignFaces([clear(vecNear('me', 0.35))], galleryWithMe());
  expect(v[0].isMe).toBe(false);
});

// sessionFaces.test.ts
it('frame verdicts merge without a crop', () => {
  const s = mergeRecognition(newSession('s1'), 's1', [{ ...verdict('p1'), embedding: vec(1) }], 0);
  expect(s.faces[0].cropUri).toBeUndefined();
});
```

- [ ] **Step 2: 运行,确认失败**

Run: `cd EmoMate && npx jest src/capabilities/perception src/capabilities/people`
Expected: FAIL

- [ ] **Step 3: 实现**
  - `usePerception.onSnapshot`:`onFaces` 之后 `frameRecRef = addSamples(frameRecRef, s.faces, liveIds)`;对 `dueTracks(frameRecRef, faceCount, now)` 里的一个跟踪:`averageSamples` → `classifyFrame(avg, getGallery())` → `decide`;`changed` 不为 null 时:me → `applyBinding(…, {kind:'me'}, null)`;其他 → `label = recognition.recognizeFrame(verdict, avg)` 再 `applyBinding`。`changed` 为 null 但这是该跟踪的第一个结论(`decided` 刚从 null 变成值)也要绑定——`decide` 对第一次结论把它放进 `changed`(Task 2 已这样定义)。
  - `flipTo` / `forgetScene` 时 `frameRecRef = resetFrameRec(epochRef.current)`。
  - 调试模式继续打 `[FrameRec]` 日志,并在绑定时打一行 `[FrameRec] bind #id -> me|fN|stranger`。
  - 用户指令照片(`recognizePhoto`)照旧在手机上认人,按位置对回跟踪(`onRecognized`)。

- [ ] **Step 4: 运行测试和类型检查**

Run: `cd EmoMate && npx jest && npx tsc --noEmit`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add EmoMate/src
git commit -m "feat(EmoMate): frame recognition binds tracks; no more guessing the user or silent photos"
```

---

### Task 6: 需要裁脸图片时拍一张

**Files:**
- Modify: `EmoMate/src/capabilities/people/recognition/useFaceRecognition.ts`、`EmoMate/src/capabilities/people/selfAvatar.ts`、`personPhotos.ts`、`EmoMate/src/hooks/useAIConversationFlow.ts`
- Create: `EmoMate/src/capabilities/people/recognition/pickCrop.ts`、`pickCrop.test.ts`

**Interfaces:**
- Consumes: Task 5 `SessionFace.cropUri?`、`recognizeFrame`
- Produces:
  - `pickCropFor(target: Float32Array, faces: { embedding: Float32Array; cropUri: string; clear: boolean }[]): string | null`——在照片的清楚的脸里取和 `target` 相似度最高、且 ≥ `STRANGER_MATCH` 的那张的 `cropUri`;否则 null
  - `useFaceRecognition` 内部 `cropForLabel(label: string): Promise<string | null>`——会话人脸有 `cropUri` 就用;否则静音拍一张(`captureNowRef`,`withTimeout` 3000)、`embedFacesInPhoto`、`pickCropFor(face.embedding, faces)`;用完删临时文件(选中的 crop 交给保存逻辑)
  - `afterReply` 的 `.face=` 分配、`autoSaveAvatars` 都改用 `cropForLabel`
  - `shouldTrySelfAvatar` 的 `position` 参数换成 `meAlone: boolean`(画面里只有一张脸,且它的跟踪 `isMe`);`maybeCaptureSelfAvatar(meAlone, capture)`;`useAIConversationFlow` 传 `perception.meAlone()`(`UsePerceptionReturn` 新增 `meAlone(): boolean`,画面不新鲜时 false)

- [ ] **Step 1: 写失败的测试**

```ts
it('picks the face most like the target, only if it is the same person', () => {
  const faces = [crop('a', vec(1), true), crop('b', vec(2), true)];
  expect(pickCropFor(vec(2), faces)).toBe('b');
  expect(pickCropFor(vec(9), faces)).toBeNull();          // nobody similar enough
  expect(pickCropFor(vec(2), [crop('b', vec(2), false)])).toBeNull(); // not a clear face
});
it('self avatar only when the confirmed user is alone in view', () => {
  expect(shouldTrySelfAvatar({ meAlone: false, photoCount: 0, state: fresh, today })).toBe(false);
  expect(shouldTrySelfAvatar({ meAlone: true, photoCount: 0, state: fresh, today })).toBe(true);
});
```

- [ ] **Step 2: 运行,确认失败**

Run: `cd EmoMate && npx jest src/capabilities/people`
Expected: FAIL

- [ ] **Step 3: 实现** 按 Interfaces。拍照失败或找不到同一张脸:不保存,日志一行,下次条件满足再试(`autoSaveAvatars` 已有的"不重复"记账照旧)。

- [ ] **Step 4: 运行测试和类型检查**

Run: `cd EmoMate && npx jest && npx tsc --noEmit`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add EmoMate/src
git commit -m "feat(EmoMate): take a photo for a face crop when one is needed"
```

---

### Task 7: 初次见面

**Files:**
- Create: `EmoMate/src/capabilities/people/firstMeeting.ts`、`firstMeeting.test.ts`
- Modify: `EmoMate/src/capabilities/people/recognition/faceTag.ts`、`useFaceRecognition.ts`、`EmoMate/src/capabilities/prompt/frameBlock.ts`(`FrameInput` 加一项)、`EmoMate/src/capabilities/prompt/turnFrame.ts`、`EmoMate/src/hooks/useAIConversationFlow.ts`、`EmoMate/src/capabilities/perception/usePerception.ts`

**Interfaces:**
- Produces:
  - 常量(`peopleConfig.ts`):`FIRST_MEET_STABLE_MS = 2000`、`FIRST_MEET_RETRY_MS = 3 * 60_000`、`FIRST_MEET_MAX_PER_DAY = 2`、`FIRST_MEET_KEY = 'first_meeting_v1'`(MMKV,`{ day: string; asked: number; lastAskedAt: number }`)
  - `shouldStartFirstMeeting(args: { mePhotoCount: number; position: CameraPosition | null; faces: { label: string | null; isMe: boolean; stranger: boolean; sinceMs: number }[]; idle: boolean; state: FirstMeetState; today: string; now: number }): string | null`——满足全部条件时返回那张脸的标签,否则 null:主用户 0 张头像;`position === 'front'`;正好一张脸,且它不是 me、结论是陌生人、已在画面里 ≥ `FIRST_MEET_STABLE_MS`;`idle`;今天问过 < 2 次;距上次问 ≥ `FIRST_MEET_RETRY_MS`
  - `firstMeetingLine(name: string | null): string`(原文见下)
  - `recordFirstMeetingAsked(state, today, now): FirstMeetState`
  - `resolveFaceTags(entries, createdIds, knownLabels, strangerLabels, firstMeetLabel: string | null)`——`me.face=fN` 只有 `firstMeetLabel === fN` 时生效,其他时候忽略
  - `FrameInput.firstMeeting?: { label: string; name: string | null }`;`buildFrameBlock` 有它时在"画面里的人"之后加一段(原文见下)
  - 收到生效的 `me.face=fN`:`usePerception` 把对应跟踪 `applyBinding(…, {kind:'me'}, null)`;会话人脸表里删掉 fN 这一项(不再按陌生人列出);`cropForLabel(fN)`(在删之前取)存成主用户头像;存失败时下次满足条件再补(Task 6 的自拍逻辑会接上)
  - 建立了主用户(主用户有头像)以后不再触发

兰兰说的话(原文,走 `sayProactively`):
- 没有称呼:`你好呀,我是兰兰~第一次见面,我该怎么称呼你呀?`
- 已有称呼:`是{name}吗?好像还没好好看过你的样子~`

当前画面块里的一段(原文,`{fN}`、`{name}` 是变量):

```
# 初次见面
画面里的 [{fN}] 应该就是这部手机的主人,你们是第一次见面,你刚才问了他怎么称呼。      ← 没有称呼时
画面里的 [{fN}] 应该就是这部手机的主人,你刚才问了他是不是{name}。                    ← 已有称呼时
他说出自己的称呼时,写 <profile>me.name=称呼; me.face={fN}</profile>;他确认就是{name}时,写 <profile>me.face={fN}</profile>。他说不是、或者没回答,就不写 me.face。
```

(已有称呼时第三行用"他确认就是{name}时"那半句;没有称呼时用"说出自己的称呼时"那半句。)

- [ ] **Step 1: 写失败的测试**

```ts
it('starts only with no main avatar, one stranger face on the front camera, idle, stable', () => {
  const ok = { mePhotoCount: 0, position: 'front', faces: [stranger('f1', 2000)], idle: true, state: fresh, today, now };
  expect(shouldStartFirstMeeting(ok)).toBe('f1');
  expect(shouldStartFirstMeeting({ ...ok, mePhotoCount: 1 })).toBeNull();
  expect(shouldStartFirstMeeting({ ...ok, position: 'back' })).toBeNull();
  expect(shouldStartFirstMeeting({ ...ok, faces: [stranger('f1', 2000), stranger('f2', 2000)] })).toBeNull();
  expect(shouldStartFirstMeeting({ ...ok, faces: [stranger('f1', 1999)] })).toBeNull();
  expect(shouldStartFirstMeeting({ ...ok, idle: false })).toBeNull();
});
it('asks at most twice a day, 3 minutes apart', () => {
  const once = recordFirstMeetingAsked(fresh, today, 0);
  expect(shouldStartFirstMeeting({ ...ok, state: once, now: 179_999 })).toBeNull();
  expect(shouldStartFirstMeeting({ ...ok, state: once, now: 180_000 })).toBe('f1');
  const twice = recordFirstMeetingAsked(once, today, 180_000);
  expect(shouldStartFirstMeeting({ ...ok, state: twice, now: 999_999 })).toBeNull();
  expect(shouldStartFirstMeeting({ ...ok, state: twice, today: tomorrow, now: 999_999 })).toBe('f1');
});
it('me.face counts only for the first-meeting face', () => {
  expect(resolveFaceTags(['me.face=f2'], {}, ['f2'], ['f2'], null)).toEqual([]);
  expect(resolveFaceTags(['me.face=f2'], {}, ['f2'], ['f2'], 'f3')).toEqual([]);
  expect(resolveFaceTags(['me.face=f2'], {}, ['f2'], ['f2'], 'f2')).toEqual([{ personId: ME_ID, label: 'f2' }]);
});
it('frame block carries the first-meeting section', () => {
  const t = buildFrameBlock({ ...base, firstMeeting: { label: 'f1', name: null } }, 'neutral', 'x');
  expect(t).toContain('# 初次见面');
  expect(t).toContain('me.name=称呼; me.face=f1');
});
it('first-meeting lines', () => {
  expect(firstMeetingLine(null)).toBe('你好呀,我是兰兰~第一次见面,我该怎么称呼你呀?');
  expect(firstMeetingLine('Luke')).toBe('是Luke吗?好像还没好好看过你的样子~');
});
```

- [ ] **Step 2: 运行,确认失败**

Run: `cd EmoMate && npx jest src/capabilities/people src/capabilities/prompt`
Expected: FAIL

- [ ] **Step 3: 实现**
  - 触发检查放在 `useFaceRecognition` 现有的问候定时器里(每 `GREETING_CHECK_MS`),优先于打招呼(设计 2.3:初次见面 > 认出熟人后的招呼);触发后记入 MMKV、记住 `firstMeetRef = { label, name, askedAt }`,`sayProactively(firstMeetingLine(name))`。
  - `firstMeetRef` 有值时,接下来的回合 `turnFrame` 带上 `firstMeeting`;`FIRST_MEET_RETRY_MS` 后、或建立了主用户、或那张脸离开画面时清掉。
  - `afterReply` 把 `firstMeetRef.current?.label ?? null` 传给 `resolveFaceTags`。
  - `idle` = 不在思考、不在说话、用户不在说话(沿用 `GREET_SILENCE_MS` 的判断)。

- [ ] **Step 4: 运行测试和类型检查**

Run: `cd EmoMate && npx jest && npx tsc --noEmit`
Expected: PASS

- [ ] **Step 5: 提交**

```bash
git add EmoMate/src
git commit -m "feat(EmoMate): first meeting: ask the owner's name and set up the main user"
```

---

### Task 8: 文档

**Files:**
- Modify: `EmoMate/CLAUDE.md`(Face recognition 一节去掉 "a lone face on the front camera is the user",改成帧上认人)、根目录 `CLAUDE.md`、`EmoMate/docs/EMOTION_VISION.md`、`VISION_FEATURES.md`、`MEMORY_SYSTEM.md`

- [ ] **Step 1: 按设计第 1 节和本计划改写**:帧上认人(转正、侧脸门限、多帧、复核节奏、改绑规则)、主用户只由认人确认、初次见面、主用户至少一张头像、一次性检查、裁脸时拍照。删掉"前置单人是用户""跟踪器触发静音拍照"等旧说法。
- [ ] **Step 2: 运行** `cd EmoMate && npx jest && npx tsc --noEmit`,Expected: PASS
- [ ] **Step 3: 提交**

```bash
git add EmoMate/docs EmoMate/CLAUDE.md CLAUDE.md
git commit -m "docs(EmoMate): main user identity and frame recognition"
```

---

### Task 9: 真机验证

执行者在后台启动 Metro(调试模式,日志写到 scratchpad),用户操作,执行者读 `FrameRec` / `FaceDiag` / `selfAvatar` 日志判断。

- [ ] **Step 1: 初次见面(没称呼)**:清掉主用户的称呼和头像(或新装),前置对着自己。Expected:约 2 秒后兰兰说"你好呀,我是兰兰~……";回答称呼后,`me.name` 和主用户第一张头像都有了,之后 `[FrameRec] bind … -> me`。
- [ ] **Step 2: 初次见面(有称呼)**:只清头像。Expected:"是Luke吗?……";确认后建头像;另起一次否认,不建。
- [ ] **Step 3: 别人说"这是我"**:主用户已建立,朋友在前置说"这是我"。Expected:不变成主用户(日志里没有 me 绑定)。
- [ ] **Step 4: 别人单独拿起手机**:Expected:绑定为熟人或陌生人,不是 me;兰兰头像不跟他的表情动;没有存成主用户头像(`selfAvatar` 日志)。
- [ ] **Step 5: 删不掉最后一张主用户头像**。
- [ ] **Step 6: 歪头、侧脸、远近**:主用户仍被认出;陌生人不被确定认成熟人(和 Task 4 的结论一致)。
- [ ] **Step 7: 帧率**:调试日志 `snapshots/s` 保持约 5,`Frame Dropped` 和现在差不多。
- [ ] **Step 8: 补测阶段 1 的 3、4**:前置两张脸时不提供 look;离开的人不被打招呼。
- [ ] **Step 9: 记录结果**:写进设计文档末尾"阶段 2 真机验证"一节,和代码一起提交;合并前问用户。
