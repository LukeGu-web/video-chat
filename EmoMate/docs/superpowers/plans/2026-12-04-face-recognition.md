# 认人(项目二) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 兰兰认出镜头里有头像的人,写进提示自然用上;陌生人问一句并能建档挂脸;认定的人自动攒头像;对话里能纠正。

**Architecture:** 新目录 `src/capabilities/people/recognition/`:纯逻辑(像素转张量、裁剪几何、打分分档、脸数触发、会话状态、提示段落、标签解析)全部 TDD;原生/IO 薄层(tflite 模型、nitro-image 裁剪、SQLite 特征表、zustand 会话 store、`useFaceRecognition` hook)接到 HomeScreen 和 `useAIConversationFlow`。

**Tech Stack:** react-native-fast-tflite 3.0.1 + MobileFaceNet、react-native-nitro-image、MLKit 静态图检测、expo-sqlite、zustand、jest-expo。

**Spec:** `docs/superpowers/specs/2026-12-04-face-recognition-design.md`

## Global Constraints

- 原生依赖:`react-native-fast-tflite@3.0.1` + Expo 插件 `'react-native-fast-tflite'`;模型 `assets/models/mobilefacenet.tflite`(从 `spike/face-recognition` 取同一文件,sha256 `be4bc7cf…4854`)。和试验构建的原生依赖完全一致,试验构建可直接用来测,无需新 EAS 构建。
- 模型输入 `[1,112,112,3]` float32,`(v-127.5)/128`,RGB;输出 192 维,L2 归一化;相似度 = 点积。
- 转正:nitro-image `rotateAsync(+rollAngle)`;先裁边长 `2×side` 的方框(夹在图内),旋转后按旋转映射找回脸中心,再裁 `side` 正方形。`side = max(bounds.width, bounds.height)`。
- 常量(`recognition/recognitionConfig.ts`):`RECOGNIZE_SURE = 0.42`、`RECOGNIZE_MAYBE = 0.30`、`RECOGNIZE_MARGIN = 0.10`、`STRANGER_MATCH = 0.42`、`AUTO_AVATAR_MAX_SIMILARITY = 0.85`、`RECOGNIZE_WAIT_MS = 300`、`FACE_COUNT_STABLE_MS = 1000`、`RECOGNIZE_MIN_INTERVAL_MS = 60_000`、`GREET_SILENCE_MS = 5000`、`EMBEDDING_MODEL_VERSION = 'mobilefacenet-v1'`。
- 清楚脸:沿用 `CLEAR_FACE_MIN_WIDTH_RATIO` 0.2、`CLEAR_FACE_MAX_YAW_DEG` 25。
- 特征和陌生人脸不发给 Claude、不进日志(只记分数);陌生人未建档就不落盘。
- 代码注释英文;纯逻辑 TDD,测试与源码同目录;提交尾注 `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`。
- 分支:从 main 新开 `feat/face-recognition`;不推送、不合并。

## Review Focus

- 识别跑到一半聊天结束或换镜头:结果属于旧 session 时丢弃(`mergeRecognition` 按 sessionId 校验)。
- 头像被删除后特征没删,导致仍"认得"被删的人:同步函数要删孤儿特征(Task 3 测试)。
- 同一陌生人在一次聊天里反复进出:按 `STRANGER_MATCH` 去重,只问一次(Task 6 测试)。
- 回复里 `face=` 指向不存在的编号或 `new2` 没建成:忽略,不崩(Task 8 测试)。
- 前置画面两张脸都不像"我"(比如用户转头):分数最高的当"我",另一张才进提示(Task 4 测试)。

---

### Task 1: 依赖、常量、像素与向量

**Files:**
- Modify: `package.json`(`npx expo install react-native-fast-tflite@3.0.1`)、`app.config.ts`(插件)
- Create: `assets/models/mobilefacenet.tflite`(`git show spike/face-recognition:EmoMate/assets/models/mobilefacenet.tflite`)
- Create: `src/capabilities/people/recognition/recognitionConfig.ts`、`vectors.ts`、`vectors.test.ts`

**Interfaces:**
- Produces: `cosine(a: Float32Array, b: Float32Array): number`;`l2normalize(v: Float32Array): Float32Array`;`pixelsToInput(buffer: ArrayBuffer, width: number, height: number, pixelFormat: string): Float32Array`(长度 `width*height*3`,行跨度 = `byteLength/height`,未知格式抛错);`encodeEmbedding(v: Float32Array): Uint8Array` / `decodeEmbedding(bytes: Uint8Array): Float32Array`(SQLite BLOB)。

- [ ] 测试:`pixelsToInput` 对 2×1 的 BGRA `[10,20,30,255, 0,0,0,255]` 得到 `[(30-127.5)/128,(20-127.5)/128,(10-127.5)/128, -127.5/128 ×3]`;RGBA、RGB 各一例;行有填充(每行多 4 字节)时取对像素;`'unknown'` 抛错。`l2normalize([3,4])` → `[0.6,0.8]`;`cosine` 归一化向量自身为 1;encode/decode 往返相等。
- [ ] 运行 → FAIL;实现;运行 → PASS。
- [ ] 装依赖、加插件、拷模型;`npx expo config --type introspect` 含插件;`npx tsc --noEmit`、`npx jest` 通过。提交。

### Task 2: 裁剪几何 + 特征提取(原生薄层)

**Files:**
- Create: `recognition/cropGeometry.ts`、`cropGeometry.test.ts`、`recognition/faceEmbedder.ts`

**Interfaces:**
- Produces(纯):`clampSquare(cx: number, cy: number, half: number, w: number, h: number): Rect | null`(`Rect = {x0,y0,x1,y1}`,边长 < 20 返回 null);`rotatedPoint(px: number, py: number, srcW: number, srcH: number, deg: number, outW: number, outH: number): {x: number; y: number}`(以源图中心为原点按 UIKit 方向 `x'=x cosθ − y sinθ, y'=x sinθ + y cosθ` 映射到输出图)。
- Produces(IO):`warmUpEmbedder(): Promise<void>`;`embedFacesInPhoto(uri: string): Promise<EmbeddedFace[]>`,`EmbeddedFace = { embedding: Float32Array; bounds: FaceBox; yaw: number; roll: number; clear: boolean; cropUri: string }`(按脸宽降序;`clear` 用 `pickClearFaces` 同样的规则;`cropUri` 是对齐后正方形裁剪的临时 jpg)。

- [ ] 测试:`clampSquare` 居中、贴边被夹、过小为 null;`rotatedPoint` 0° 恒等、90° 时 `(1,0)` 相对中心变成 `(0,1)`、输出比源大时中心对中心。
- [ ] FAIL → 实现 → PASS。
- [ ] 实现 `faceEmbedder.ts`(用 Task 1 + 本任务纯函数,参考试验分支 `faceSpike.ts`);tsc 通过。提交。

### Task 3: 特征表、头像来源、图库同步、群照归属

**Files:**
- Modify: `src/capabilities/people/types.ts`(`PersonPhoto.source?: 'auto'`)、`peopleDatabase.ts`(`person_photos` 加列 `source TEXT`,用 `ALTER TABLE` 并忽略"已存在";新表 `face_embeddings(photo_id TEXT, face_index INTEGER, person_id TEXT, embedding BLOB, model_version TEXT, created_at INTEGER, PRIMARY KEY(photo_id, face_index))`)、`personPhotos.ts`(`savePersonPhoto` opts 加 `source?: 'auto'`)
- Create: `recognition/gallery.ts`(纯)、`gallery.test.ts`、`recognition/embeddingDatabase.ts`、`recognition/gallerySync.ts`(IO)

**Interfaces:**
- Produces(纯):`GalleryFace = { photoId: string; faceIndex: number; personId: string | null; embedding: Float32Array }`;`syncPlan(photos: PersonPhoto[], stored: {photoId: string; faceIndex: number; modelVersion: string}[], version: string): { toCompute: string[]; toDelete: {photoId: string; faceIndex: number}[] }`(缺的、版本不对的要算;孤儿和旧版本要删);`assignGroupFaces(photoPersonId: string, faceBest: ({personId: string; score: number; second: number} | null)[]): (string | null)[]`(认定档的脸归对应的人;剩下恰好一张未归属且 `photoPersonId` 未被占用时归 `photoPersonId`;其余 null);单人照的唯一一张脸直接归 `photo.personId`。
- Produces(IO):`syncGallery(): Promise<void>`(按 `syncPlan` 对每张照片在整图上 `embedFacesInPhoto`,单人照取第一张脸,群照逐张并 `assignGroupFaces`);`getGallery(): GalleryFace[]`(内存缓存);`deleteEmbeddingsForPhoto(photoId)`。

- [ ] 测试:`syncPlan` 新照片要算、版本变了全部重算并删除旧的、删掉的照片其特征进 toDelete;`assignGroupFaces` 我+别人 → `['me', 'p1']`、两张都不认识 → `[null, null]`、只剩一张未归属但 `photoPersonId` 已被占 → 那张 null。
- [ ] FAIL → 实现 → PASS。
- [ ] IO 层 + 列迁移;`PeopleStore.reload` 后由 hook(Task 9)触发 `syncGallery`。tsc、jest 通过。提交。

### Task 4: 打分与分档

**Files:**
- Create: `recognition/classify.ts`、`classify.test.ts`

**Interfaces:**
- Consumes: `GalleryFace`、`cosine`。
- Produces:`scorePeople(embedding: Float32Array, gallery: GalleryFace[]): {personId: string; score: number}[]`(每人取最大,`personId` 为 null 的跳过,降序);`classifyScores(scores): Verdict`,`Verdict = { kind: 'sure' | 'maybe' | 'stranger'; personId: string | null; score: number }`;`assignFaces(faces: {embedding: Float32Array; clear: boolean}[], gallery: GalleryFace[], position: 'front' | 'back'): FaceVerdict[]`,`FaceVerdict = Verdict & { index: number; isMe: boolean }`(不清楚的脸不返回)。

- [ ] 测试:0.5 vs 0.2 → sure;0.5 vs 0.45 → maybe(差值不够);0.35 → maybe;全 < 0.30 → stranger(personId null);图库为空 → stranger。`assignFaces` 前置两张脸都没被认定为 me 时,me 分最高的那张 `isMe: true`;后置不做这个假设;认定为 me 的脸 `isMe: true`;不清楚的脸被丢掉。
- [ ] FAIL → 实现 → PASS。提交。

### Task 5: 脸数触发

**Files:**
- Create: `recognition/faceCountTrigger.ts`、`faceCountTrigger.test.ts`
- Modify: `src/capabilities/vision/faceDetection/useFaceDetection.ts`(新增 `onFaceCountChange?: (count: number) => void`,每帧脸数变化时回调,和 presence 一样不节流)、`src/types/emotion.ts`、`src/components/vision/EmotionDetector.tsx`(透传)

**Interfaces:**
- Produces:`TriggerState = { baseline: number; pendingCount: number; pendingSince: number | null; lastFiredAt: number | null }`;`initialTriggerState: TriggerState`(baseline 1);`onFaceCount(state: TriggerState, count: number, now: number): { state: TriggerState; fire: boolean }`。

- [ ] 测试:1 张不触发;2 张持续 < 1s 不触发,≥ 1s 的下一次回调触发且 baseline 变 2;触发后保持 2 张不再触发;回落到 1 后 baseline 回 1,再变 2 张又可触发;两次触发间隔 < 60s 时不触发(baseline 不变,之后满 60s 且仍 2 张则触发);3 张在 baseline 2 时触发。
- [ ] FAIL → 实现 → PASS。
- [ ] 回调透传;tsc 通过。提交。

### Task 6: 会话状态

**Files:**
- Create: `recognition/sessionFaces.ts`、`sessionFaces.test.ts`

**Interfaces:**
- Produces:
  - `SessionFace = { label: string; kind: 'sure' | 'maybe' | 'stranger'; personId: string | null; score: number; embedding: Float32Array; cropUri: string; seenAt: number }`
  - `SessionState = { sessionId: string; nextLabel: number; faces: SessionFace[]; mentioned: string[] /* labels */; mentionedPeople: string[]; greeted: string[]; autoSaved: string[] /* personIds */; autoPhotoByLabel: Record<string, string> }`
  - `newSession(sessionId: string): SessionState`
  - `mergeRecognition(state, sessionId: string, verdicts: (FaceVerdict & {embedding; cropUri})[], now: number): SessionState`(sessionId 不同就忽略;`isMe` 的脸丢掉;同一 personId 的认定/试探脸复用已有 label 并更新;陌生脸和已有陌生脸 `cosine ≥ STRANGER_MATCH` 时复用 label;新脸分配 `f${n}`)
  - `promptFaces(state, now): SessionFace[]`(去掉已 mentioned 的 label 和 mentionedPeople 里的人)
  - `markSeen(state, labels: string[]): SessionState`(未知 label 忽略;同时把对应 personId 记入 mentionedPeople)
  - `shouldAutoSave(face: SessionFace, state, personPhotos: {singleFace: boolean; embedding?: Float32Array}[]): boolean`(sure、这次聊天没给这人存过、单人头像 < 5、和已有头像最大相似度 < `AUTO_AVATAR_MAX_SIMILARITY`)
  - `recordAutoSave(state, label: string, personId: string, photoId: string): SessionState`
  - `pickGreeting(state, now: number, lastActivityAt: number, busy: boolean): SessionFace | null`(sure、未 mentioned、未 greeted、`now - max(seenAt, lastActivityAt) ≥ GREET_SILENCE_MS`、不 busy)
  - `greetingText(name: string, index: number): string`(模板 `['${name}来啦!', '嗨,${name}~', '哎,${name}也在呀']`,按 index 取模)
- [ ] 测试覆盖以上每条规则(陌生人去重、session 切换忽略旧结果、markSeen 后 promptFaces 不再出现、同一人第二张脸复用 label、shouldAutoSave 四个条件各一反例、pickGreeting 时间与 busy)。
- [ ] FAIL → 实现 → PASS。提交。

### Task 7: 提示段落与 `<seen>` 标签

**Files:**
- Create: `recognition/recognitionPrompt.ts`、`recognitionPrompt.test.ts`
- Modify: `src/utils/parseVRMAction.ts`(`HIDDEN_TAGS` 和正则加 `seen`;`HiddenTags.seenLabels: string[]`,解析同 `<mentioned>`)、`parseVRMAction.test.ts`、`src/hooks/useChatAI.ts`(`SendMessageResult.seenLabels`)

**Interfaces:**
- Produces:`formatRecognitionBlock(faces: SessionFace[], describe: (personId: string) => string /* "小雨(妹妹)" */): string | undefined`(空则 undefined)。文案:

```
# 镜头里现在的人
- [f1] 小雨(妹妹):认出来了。可以自然地叫她、接着聊她的事。
- [f2] 一个人看着像老王(同事),但不确定:可以试探地问一句"是老王吗?",不确定就别叫名字。
- [f3] 一个你不认识的人:可以自然地问一句这是谁、和用户什么关系。
每个人这次聊天只提一次。提到或问了谁,在回复最后写 <seen>编号</seen>,这一行不会被读出来。
用户告诉你某个编号的人是谁时(确认、纠正或介绍),在 <profile> 里给那个人加 .face=编号,例如 [p3].face=f2 或 new.face=f3。
```
- [ ] 测试:三档各一行格式;空数组 → undefined;`parseHiddenTags('<seen>f1, f2</seen>')` → `['f1','f2']`;`<seen>` 在流式中被剥掉(`findPartialTagStart('…<se')`)。
- [ ] FAIL → 实现 → PASS。提交。

### Task 8: `face=` 解析与建档 id 回传

**Files:**
- Modify: `src/capabilities/people/applyMemoryOps.ts`(`AppliedChanges.createdIds: Record<string, string>`,tempId → 真实 id)、`applyMemoryOps.test.ts`、`src/store/peopleStore.ts`(`applyAiOps` 返回 `{ photos, createdIds }`,改唯一调用点)
- Create: `recognition/faceTag.ts`、`faceTag.test.ts`

**Interfaces:**
- Produces:`resolveFaceTags(entries: string[], createdIds: Record<string, string>, knownLabels: string[], strangerLabels: string[], photoMarked: string[] /* ids with .photo=1 */): { personId: string; label: string }[]`。规则:`X.face=fN` 中 X 为已有 id 或经 createdIds 映射的 new*;label 不在 knownLabels 忽略;`new*.photo=1` 而没写 face 且恰好一个陌生 label → 隐式指派该陌生 label。
- Produces:`photoOverridden(assignments, personId): boolean`(这个人已经由脸裁剪拿到头像,就不再挂这一回合的照片)。
- [ ] 测试:显式 `[p3].face=f2`;`new.face=f3` 经 createdIds;未知 label 忽略;`new.photo=1` + 单个陌生人 → 隐式;两个陌生人时不隐式;`applyMemoryOps` 返回 createdIds。
- [ ] FAIL → 实现 → PASS。提交。

### Task 9: 接线

**Files:**
- Create: `recognition/recognitionStore.ts`(zustand,非持久,`state: SessionState`)、`recognition/useFaceRecognition.ts`、`recognition/index.ts`
- Modify: `src/hooks/ai/useProactiveConversation.ts`(返回里加 `speak(content: string): Promise<void>`,即现有 `sendProactiveMessageInternal`)、`src/hooks/useChatAI.ts`(暴露 `sayProactively`)、`src/screens/HomeScreen.tsx`、`src/hooks/useAIConversationFlow.ts`、`src/components/people/PhotoStrip.tsx`("自动"角标)、`App.tsx`(启动时 `warmUpEmbedder()` + `syncGallery()`,失败只记日志)

**Interfaces:**
- `useFaceRecognition({ captureNowRef, getPosition, isBusy, sayProactively }): { onFaceCountChange(count: number): void; recognizePhoto(uri: string, position, waitMs: number): Promise<void>; contextBlock(): string | undefined; afterReply(args: { seenLabels: string[]; profileEntries: string[]; createdIds: Record<string,string> }): Promise<{ overriddenPersonIds: string[] }> }`
  - 脸数触发 → `captureNowRef.current()` 拍临时图 → `embedFacesInPhoto` → `assignFaces` → `mergeRecognition` → 对 sure 且 `shouldAutoSave` 的脸 `savePersonPhoto(personId, cropUri, null, { requireSingleFace: true, source: 'auto' })` 并 `recordAutoSave`;临时图用完删除。
  - 每秒检查 `pickGreeting`(busy = AI 生成/说话/思考),命中则 `sayProactively(greetingText(name, n))` 并记 greeted + markSeen。
  - session 用 `useObservationStore.session.sessionId`;变了就 `newSession`。
  - `afterReply`:`markSeen`;`resolveFaceTags` → 每条指派:若该 label 已自动存给别人(`autoPhotoByLabel`)则 `removePhoto` 那张;再把 label 的 cropUri 存给目标人(单人、`source` 不设);返回被覆盖的人以跳过这一回合照片挂载。
  - peopleStore `photos` 变化时调用 `syncGallery()`(防抖 1s)。
- `useAIConversationFlow`:有 moment 时用观察记录的 `photoUri` 调 `recognizePhoto(uri, position, RECOGNIZE_WAIT_MS)`(await,内部超时即返回);`visionContext` 末尾拼 `contextBlock()`;回复后先 `applyAiOps` 拿 `createdIds`,再 `afterReply`,`attachMomentPhoto` 跳过 `overriddenPersonIds`。
- [ ] 实现;`npx tsc --noEmit`、`npx jest` 全部通过;`npx expo export --platform ios` 成功。提交。

### Task 10: 文档与自查

- [ ] 更新 `docs/MEMORY_SYSTEM.md`(认人一节)、`docs/EMOTION_VISION.md`(脸数触发、认人照片不进观察记录)、`EmoMate/CLAUDE.md` Key systems 一行。
- [ ] 自查整条分支 diff(对照 spec 每节、Review Focus 五条);修掉发现的问题。提交。
- [ ] 给用户真机测试清单(spec "真机验证" 12 条)。
