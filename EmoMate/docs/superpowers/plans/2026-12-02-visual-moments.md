# 视觉时刻(第一期)实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 取消定时拍照,只在"视觉时刻"拍照;用户说完一句话时把挨着的照片直接放进这一轮对话;看过的东西记成本次聊天的观察;提供观察时间线页面;删除旧的场景/物体识别流水线。

**Architecture:** 纯状态机 `visualMomentReducer` 决定何时拍照、何时后台观察,纯函数 `pickMomentForUtterance` / `freshCaptureTrigger` 决定一句话带哪张图;薄 hook `useVisualMoments` 执行副作用。观察记录由 `observationStore`(zustand + MMKV,照片存文件)保存,纯函数 `observationLog` 负责 session、提示词格式、过期。`useChatAI.sendMessage` 支持一张图片和一段视觉上下文,模型用隐藏标签 `<observation>` / `<mentioned>` 回传观察。

**Tech Stack:** Expo SDK 58, React Native 0.88, TypeScript 6, zustand, react-native-mmkv v4 (`createMMKV`), expo-file-system(新 API: `File`/`Directory`/`Paths`), expo-image-manipulator(`manipulateAsync`,和现有代码一致), react-native-vision-camera v5, jest-expo。

**Spec:** `EmoMate/docs/superpowers/specs/2026-12-02-visual-moments-design.md`

**Branch / BASE:** `feat/visual-moments`,从 `feat/continuous-listening` 开出,设计文档提交为 0cf1189。

## Global Constraints

- 回复用户用中文;代码注释用英文。
- 纯逻辑必须有单测(`npx jest <path>`);UI 不写测试。每个任务结束 `npx tsc --noEmit` 干净。
- 新领域代码放 `src/capabilities/vision/moments/`,有 `index.ts` 桶导出。
- 新 store 用不带 immer 的 `create`(immer ESM 在 jest 里加载不了),MMKV 用 `createMMKV`。
- 初值全部放 `momentsConfig.ts`:稳定 1000ms、遮挡需脸已出现 3000ms 且消失 1000ms、附图窗口开口前 3000ms、后台观察等待 8000ms、同类时刻冷却 5000ms、每次聊天后台观察上限 20、缩图长边 768px(应用锁定竖屏,所以按 `height: 768`)、JPEG 质量 0.7、session 无对话 30 分钟结束、保存期 7 天、提示词最多 10 条观察、即时拍照超时 3000ms、手动模式缺省开口时长 5000ms。
- 普通聊天(无视觉时刻)不调用任何图片接口。
- debug 模式(`isDebugMode()`)的"对话"按钮行为不变;"识别物品"按钮改走新流程。
- 合并前必须真机验证(Task 10)。

## Review Focus

1. **照片附错句子**:用户在她说话时举了东西、或一个很早拍的时刻一直没用。期望只附 `[开口前 3s, 说完]` 内最新、未用过的那张,超出窗口的不附。→ Task 1 测试。
2. **即时拍照失败或卡住**(后置模式、关键词,相机刚切换或不活跃):期望 3 秒内放弃,这句话照常不带图发送,不卡住监听状态机。→ Task 6 的 `withTimeout` 测试;Task 7 流程按此实现。
3. **隐藏标签被流式切开后漏进语音**(chunk 结束在 `<obser` 或 `<mentioned>o`):期望不进 TTS、不进字幕、不进聊天记录。→ Task 3 测试。
4. **刚用掉的时刻又被后台观察**(7.9 秒被句子用掉,8 秒计时器触发):期望不再后台观察,也不重复写观察。→ Task 2 测试。
5. **session 边界与删除**:切后台再回来,旧观察不进提示词但仍在时间线;删除/过期同时删照片文件。→ Task 4 测试。

---

### Task 1: 配置、收窄的识别短语、附图决策(纯函数)

**Files:**
- Create: `src/capabilities/vision/moments/momentsConfig.ts`
- Create: `src/capabilities/vision/moments/objectPhrases.ts`
- Create: `src/capabilities/vision/moments/pickMoment.ts`
- Create: `src/capabilities/vision/moments/types.ts`
- Create: `src/capabilities/vision/moments/index.ts`
- Test: `src/capabilities/vision/moments/objectPhrases.test.ts`, `src/capabilities/vision/moments/pickMoment.test.ts`

**Interfaces:**
- Produces (`types.ts`):
  ```ts
  export type CameraPosition = 'front' | 'back';
  export type MomentTrigger = 'flip' | 'occlusion' | 'back-camera-utterance' | 'keyword';
  export interface CapturedMoment { id: string; trigger: MomentTrigger; capturedAt: number; photoUri: string; used: boolean }
  ```
- Produces: `detectObjectPhrase(text: string): string | null`;`pickMomentForUtterance(moments: CapturedMoment[], startedAt: number, endedAt: number): CapturedMoment | null`;`freshCaptureTrigger(args: { position: CameraPosition; text: string; picked: CapturedMoment | null }): MomentTrigger | null`;`momentsConfig.ts` 里的全部常量(名字自定,值见 Global Constraints)。

- [ ] **Step 1: 写失败的测试**

`objectPhrases.test.ts`:
```ts
expect(detectObjectPhrase('你看这个杯子')).toBe('看这个');
expect(detectObjectPhrase('这是什么呀')).toBe('这是什么');
expect(detectObjectPhrase('what is this?')).toBe('what is this');
expect(detectObjectPhrase('这个周末去哪里玩')).toBeNull(); // old scene keywords no longer trigger
expect(detectObjectPhrase('this is great')).toBeNull();    // dropped over-broad English phrases
expect(detectObjectPhrase('that is fine')).toBeNull();
```
`pickMoment.test.ts`(`m(id, at, used=false)` 造 `CapturedMoment`,trigger 用 `'flip'`):
```ts
// window is [startedAt - 3000, endedAt]
expect(pickMomentForUtterance([m('a', 7000)], 10000, 12000)?.id).toBe('a');
expect(pickMomentForUtterance([m('a', 6999)], 10000, 12000)).toBeNull();
expect(pickMomentForUtterance([m('a', 12001)], 10000, 12000)).toBeNull();
expect(pickMomentForUtterance([m('a', 8000), m('b', 11000)], 10000, 12000)?.id).toBe('b');
expect(pickMomentForUtterance([m('a', 11000, true)], 10000, 12000)).toBeNull();
// fresh capture
expect(freshCaptureTrigger({ position: 'back', text: '天好蓝', picked: null })).toBe('back-camera-utterance');
expect(freshCaptureTrigger({ position: 'back', text: '天好蓝', picked: m('a', 1) })).toBeNull();
expect(freshCaptureTrigger({ position: 'front', text: '这是什么', picked: null })).toBe('keyword');
expect(freshCaptureTrigger({ position: 'front', text: '这是什么', picked: m('a', 1) })).toBeNull();
expect(freshCaptureTrigger({ position: 'front', text: '今天好累', picked: null })).toBeNull();
```

- [ ] **Step 2: 运行确认失败**

Run: `npx jest src/capabilities/vision/moments`
Expected: FAIL,模块不存在。

- [ ] **Step 3: 实现**

`detectObjectPhrase`:沿用 `sceneKeywords.ts` 中 `detectObjectKeywords` 的中文短语表(长的在前),英文表去掉 `this is`、`that is`。不打日志。`pickMomentForUtterance`:窗口内、`used === false`、`capturedAt` 最大的一个。`freshCaptureTrigger`:有 `picked` 返回 null;后置返回 `'back-camera-utterance'`;前置且 `detectObjectPhrase` 命中返回 `'keyword'`;否则 null。

- [ ] **Step 4: 运行确认通过**

Run: `npx jest src/capabilities/vision/moments`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add src/capabilities/vision/moments
git commit -m "feat(EmoMate): add visual moment config and utterance photo picking"
```

---

### Task 2: 视觉时刻状态机(纯)

**Files:**
- Create: `src/capabilities/vision/moments/visualMomentMachine.ts`
- Test: `src/capabilities/vision/moments/visualMomentMachine.test.ts`
- Modify: `src/capabilities/vision/moments/index.ts`

**Interfaces:**
- Consumes: Task 1 的 `CameraPosition`、`MomentTrigger`、`CapturedMoment`、配置常量。
- Produces:
  ```ts
  export type MomentTimer = 'settle' | `observe:${string}`;
  export interface VisualMomentState {
    position: CameraPosition;
    facePresentSince: number | null;
    pending: { trigger: 'flip' | 'occlusion'; since: number } | null;
    lastMomentAt: Partial<Record<MomentTrigger, number>>;
    moments: CapturedMoment[];          // newest last, keep at most 10
  }
  export type VisualMomentEvent =
    | { type: 'CAMERA_FLIPPED'; position: CameraPosition; now: number }
    | { type: 'FACE_PRESENCE'; present: boolean; now: number }
    | { type: 'PHOTO_CAPTURED'; momentId: string; trigger: MomentTrigger; photoUri: string; now: number }
    | { type: 'PHOTO_FAILED'; momentId: string }
    | { type: 'MOMENT_USED'; momentId: string }
    | { type: 'TIMER_FIRED'; timer: MomentTimer; now: number };
  export type VisualMomentEffect =
    | { type: 'capture'; momentId: string; trigger: MomentTrigger }
    | { type: 'scheduleTimer'; timer: MomentTimer; delayMs: number }
    | { type: 'clearTimer'; timer: MomentTimer }
    | { type: 'observeInBackground'; momentId: string };
  export const initialVisualMomentState: VisualMomentState; // position 'front'
  export function visualMomentReducer(s: VisualMomentState, e: VisualMomentEvent): { state: VisualMomentState; effects: VisualMomentEffect[] };
  ```
  `momentId` 由 reducer 生成为 `` `m${now}` ``。

- [ ] **Step 1: 写失败的测试**(仿 `listeningMachine.test.ts` 的 `run(events)` 辅助)

- `flips to back, waits to settle, then captures`:`CAMERA_FLIPPED back @0` → effects 含 `scheduleTimer settle 1000`;再 `TIMER_FIRED settle @1000` → effects 含 `{ type:'capture', trigger:'flip', momentId:'m1000' }`,`pending` 为 null。
- `flipping back to front produces no moment`:`CAMERA_FLIPPED front` → 无 `capture`,有 `clearTimer settle`。
- `occlusion needs a face for 3s first`:`FACE_PRESENCE true @0`,`false @2999` → 无 `scheduleTimer`;另一组 `true @0`,`false @3000` → `scheduleTimer settle 1000`,`TIMER_FIRED settle @4000` → `capture trigger 'occlusion'`。
- `face coming back cancels a pending occlusion`:`true @0`,`false @3000`,`true @3500` → effects 含 `clearTimer settle`;之后 `TIMER_FIRED settle @4000` → 无 `capture`。
- `face events are ignored on the back camera`:先 `CAMERA_FLIPPED back`,`TIMER_FIRED settle` 后,`FACE_PRESENCE true @0`,`false @5000` → 无 `scheduleTimer`。
- `same trigger within 5s cooldown is dropped`:flip 抓拍于 1000,翻回前置再翻后置于 3000,`TIMER_FIRED settle @4000` → 无 `capture`;同样序列到 `@6001` 有 `capture`。
- `captured photo schedules a background observation`:`PHOTO_CAPTURED { momentId:'m1000', trigger:'flip', photoUri:'u', now:1500 }` → `moments` 末项 `used:false`;effects 含 `scheduleTimer 'observe:m1000' 8000`。
- `unused moment is observed in background once`:接上,`TIMER_FIRED 'observe:m1000'` → effects 为 `[{ type:'observeInBackground', momentId:'m1000' }]`,该 moment `used:true`;再触发一次 → effects `[]`。
- **Review Focus 4** `a moment used before the observe timer is not observed`:`PHOTO_CAPTURED`,`MOMENT_USED m1000`(effects 含 `clearTimer 'observe:m1000'`),`TIMER_FIRED 'observe:m1000'` → effects `[]`。
- `keeps at most 10 moments`:连续 12 次 `PHOTO_CAPTURED` → `moments.length === 10`,最早两条被丢弃。
- `PHOTO_FAILED clears nothing and adds no moment`:effects `[]`,`moments` 不变。

- [ ] **Step 2: 运行确认失败**

Run: `npx jest src/capabilities/vision/moments/visualMomentMachine.test.ts`
Expected: FAIL。

- [ ] **Step 3: 实现 `visualMomentReducer`**

规则即上面的测试。冷却只作用于 `flip`、`occlusion`,在 `TIMER_FIRED settle` 时检查 `now - lastMomentAt[trigger] < 5000` 则丢弃,否则写入 `lastMomentAt` 并发 `capture`。`PHOTO_CAPTURED` 也接受 `back-camera-utterance`/`keyword`(由 hook 在即时拍照后派发),同样排 observe 计时器。

- [ ] **Step 4: 运行确认通过**

Run: `npx jest src/capabilities/vision/moments`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add src/capabilities/vision/moments
git commit -m "feat(EmoMate): add visual moment state machine"
```

---

### Task 3: 隐藏标签 `<observation>` / `<mentioned>`

**Files:**
- Modify: `src/utils/parseVRMAction.ts`
- Test: `src/utils/parseVRMAction.test.ts`

**Interfaces:**
- Produces: `parseVRMAction` 和 `findPartialTagStart` 同时剥离 `<action>`、`<observation>`、`<mentioned>` 三种成对标签(签名不变);新增 `export function parseHiddenTags(raw: string): { observation: string | null; mentionedLabels: string[] }`(`<mentioned>o1,o3</mentioned>` → `['o1','o3']`,去空格、去重;多个 observation 取最后一个;空内容为 null)。

- [ ] **Step 1: 写失败的测试**(追加到现有文件)

```ts
expect(parseVRMAction('好可爱!<observation>蓝色猫咪马克杯</observation>').cleanText).toBe('好可爱!');
expect(parseVRMAction('嗯<mentioned>o1</mentioned>').cleanText).toBe('嗯');
// Review Focus 3: partial tags across stream chunks never leak
expect(parseVRMAction('好可爱<obser')).toMatchObject({ cleanText: '好可爱', hasPartialTag: true });
expect(parseVRMAction('好可爱<observation>蓝色')).toMatchObject({ cleanText: '好可爱', hasPartialTag: true });
expect(parseVRMAction('嗯<mentioned>o')).toMatchObject({ cleanText: '嗯', hasPartialTag: true });
expect(findPartialTagStart('abc<menti')).toBe(3);
expect(parseHiddenTags('x<observation> 蓝色马克杯 </observation><mentioned>o1, o3,o1</mentioned>'))
  .toEqual({ observation: '蓝色马克杯', mentionedLabels: ['o1', 'o3'] });
expect(parseHiddenTags('没有标签')).toEqual({ observation: null, mentionedLabels: [] });
```
现有 action 测试全部保持通过。

- [ ] **Step 2: 运行确认失败**

Run: `npx jest src/utils/parseVRMAction.test.ts`
Expected: FAIL(新用例)。

- [ ] **Step 3: 实现**

把单个 `OPEN_TAG/CLOSE_TAG` 换成三个标签名的列表;`findPartialTagStart` 取所有标签中"未闭合开标签"或"结尾是某个开标签前缀"的最小起点;剥离用一个覆盖三种标签的正则。action 的意图解析逻辑不动。

- [ ] **Step 4: 运行确认通过**

Run: `npx jest src/utils/parseVRMAction.test.ts`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add src/utils/parseVRMAction.ts src/utils/parseVRMAction.test.ts
git commit -m "feat(EmoMate): strip observation and mentioned tags from replies"
```

---

### Task 4: 观察记录(纯逻辑 + store + 照片文件)

**Files:**
- Create: `src/capabilities/vision/moments/observationLog.ts`
- Create: `src/capabilities/vision/moments/visionPrompt.ts`
- Create: `src/capabilities/vision/moments/photoStorage.ts`
- Create: `src/store/observationStore.ts`
- Modify: `src/store/index.ts`, `src/capabilities/vision/moments/index.ts`
- Test: `src/capabilities/vision/moments/observationLog.test.ts`, `src/capabilities/vision/moments/visionPrompt.test.ts`, `src/store/observationStore.test.ts`

**Interfaces:**
- Consumes: Task 1 `MomentTrigger`、常量。
- Produces (`observationLog.ts`):
  ```ts
  export interface ObservationEntry {
    id: string;              // = momentId
    sessionId: string;
    label: string;           // 'o1', 'o2'... per session, used in prompts and <mentioned>
    trigger: MomentTrigger;
    photoUri: string;
    createdAt: number;
    observation: string | null;
    observedBy: 'reply' | 'background' | null;
    userText?: string;
    replyText?: string;
    mentioned: boolean;
  }
  export interface SessionState { sessionId: string; lastActivityAt: number }
  export function touchSession(s: SessionState, now: number): SessionState;      // >30min idle → new sessionId `s${now}`
  export function nextLabel(entries: ObservationEntry[], sessionId: string): string;
  export function formatObservationsForPrompt(entries: ObservationEntry[], sessionId: string): string; // '' when none
  export function selectExpired(entries: ObservationEntry[], now: number): ObservationEntry[];        // older than 7 days
  ```
- Produces (`visionPrompt.ts`): `buildVisionContext(args: { hasImage: boolean; observationsText: string }): string | undefined`(两者都空时返回 undefined)。
- Produces (`photoStorage.ts`,IO,不测):`savePhoto(tempUri: string, id: string): Promise<{ uri: string; base64: string }>`(`manipulateAsync(tempUri, [{ resize: { height: 768 } }], { compress: 0.7, format: JPEG, base64: true })`,结果写到 `new Directory(Paths.document, 'observations')` 下 `${id}.jpg`);`readPhotoBase64(uri: string): Promise<string>`;`deletePhoto(uri: string): void`(文件不存在不报错)。
- Produces (`observationStore.ts`):
  ```ts
  useObservationStore: {
    entries: ObservationEntry[]; session: SessionState;
    touch(now: number): void;
    endSession(): void;                                   // next touch starts a new session
    addEntry(input: { id: string; trigger: MomentTrigger; photoUri: string; createdAt: number }): ObservationEntry;
    setObservation(id: string, text: string | null, by: 'reply' | 'background'): void;
    recordReply(id: string, r: { userText: string; replyText: string; observation: string | null }): void; // sets mentioned true
    markMentioned(labels: string[]): void;                // labels in current session only
    deleteEntry(id: string): void;                        // also deletePhoto
    deleteAll(): void;                                    // also deletes photos
    pruneExpired(now: number): void;                      // selectExpired + deletePhoto
  }
  ```
  MMKV id `'observation-storage'`,key `'entries'`(JSON)。加载时调用 `pruneExpired(Date.now())`。

- [ ] **Step 1: 写失败的测试**

`observationLog.test.ts`:
- `touchSession({sessionId:'s0', lastActivityAt:0}, 30*60*1000)` 仍是 `'s0'`;`30*60*1000 + 1` 时变成 `'s1800001'`,`lastActivityAt` 更新。
- `nextLabel` 对当前 session 已有 `o1,o2` 返回 `'o3'`;别的 session 的条目不计入。
- `formatObservationsForPrompt`:只含当前 session、`observation !== null` 的条目,最多最近 10 条,行格式 `[o1] 14:02 你给我看了一个蓝色马克杯(还没提过)` / `(已提过)`;没有可用条目时返回 `''`。时间用本地 `HH:mm`(测试里用 `new Date(2026,11,2,14,2).getTime()` 造时间)。
- **Review Focus 5** `old session entries are not formatted`:条目 `sessionId:'s0'`,传 `'s1'` → `''`。
- `selectExpired`:`createdAt` 恰好 7 天前不过期,多 1ms 过期。

`visionPrompt.test.ts`:
- `hasImage:true` 时文本包含 `<observation>` 说明且包含"不要念参数";`hasImage:false` 不包含 `<observation>`。
- `observationsText` 非空时包含它和 `<mentioned>` 说明;为空时不包含 `<mentioned>`。
- 两者都空返回 `undefined`。

`observationStore.test.ts`(仿 `listeningStore.test.ts` mock `react-native-mmkv`,并 `jest.mock('../capabilities/vision/moments/photoStorage', () => ({ deletePhoto: jest.fn() }))`):
- `addEntry` 给出 `label 'o1'`、当前 `sessionId`,并持久化(`set` 被调用,重新加载后条目还在)。
- `endSession()` 后 `touch(now)` 产生新 session,新条目 `label 'o1'`;旧条目仍在 `entries`。
- `recordReply` 后该条 `mentioned:true`、`observedBy:'reply'`。
- `markMentioned(['o1'])` 只影响当前 session 的 `o1`。
- **Review Focus 5** `deleteEntry`/`deleteAll`/`pruneExpired` 调用 `deletePhoto` 且传对应 `photoUri`。

- [ ] **Step 2: 运行确认失败**

Run: `npx jest src/capabilities/vision/moments src/store/observationStore.test.ts`
Expected: FAIL。

- [ ] **Step 3: 实现**

`visionPrompt.ts` 的提示词原文(固定文案):

有图时:
```
# 你现在看到的画面
用户这句话附带了一张摄像头照片。像视频聊天时朋友瞄了一眼那样接话:挑一个具体的细节说,或者顺着问一句。不要念参数、价格、型号或置信度。看不清就直说。如果画面只是墙、天花板或和话题无关,可以不提。
回复的最后另起一行写 <observation>用第二人称一句话写下你看到了什么,20字以内</observation>,这一行不会被读出来。
```
有观察记录时:
```
# 这次聊天里你看到过的
{observationsText}
和当前话题相关、或者看到类似的东西时,可以自然地提起;标了(已提过)的不要再主动提;不相关就不提。
如果这次回复提到了某条还没提过的观察,在回复最后写 <mentioned>编号,用逗号分隔</mentioned>,这一行不会被读出来。
```

- [ ] **Step 4: 运行确认通过**

Run: `npx jest src/capabilities/vision/moments src/store/observationStore.test.ts`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add src/capabilities/vision/moments src/store/observationStore.ts src/store/observationStore.test.ts src/store/index.ts
git commit -m "feat(EmoMate): add session observation log, vision prompt and photo storage"
```

---

### Task 5: 监听状态机带上开口时间

**Files:**
- Modify: `src/capabilities/listen/listeningMachine.ts`, `src/capabilities/listen/useContinuousListening.ts`
- Test: `src/capabilities/listen/listeningMachine.test.ts`

**Interfaces:**
- Produces: `TRANSCRIPT_UPDATED` 事件增加 `now: number`;`ListeningState` 增加 `utteranceStartedAt: number | null`;`sendUtterance` effect 变为 `{ type: 'sendUtterance'; text: string; startedAt: number | null }`;`UseContinuousListeningParams.startConversation` 变为 `(text: string, meta?: { startedAt?: number }) => Promise<void>`。

- [ ] **Step 1: 写失败的测试**

更新 `transcriptUpdated(transcript, now = 0)` 辅助。新增:
- `records when the user started talking`:`open`,`transcriptUpdated('你', 100)`,`transcriptUpdated('你好', 400)`,`ended('你好吗', 900)` → effects 含 `{ type:'sendUtterance', text:'你好吗', startedAt:100 }`。
- `start time resets for the next utterance`:接上走完一轮回到 `listening` 后,`transcriptUpdated('好', 9000)`,`ended('好的呀', 9500)` → `startedAt: 9000`。
- `no transcript update means startedAt null`:`open`,`ended('这是什么')` → `startedAt: null`。
现有 20 个测试保持通过(断言 `sendUtterance` 的地方加上 `startedAt`)。

- [ ] **Step 2: 运行确认失败**

Run: `npx jest src/capabilities/listen`
Expected: FAIL。

- [ ] **Step 3: 实现**

listening 中第一个非空 transcript 写入 `utteranceStartedAt`;`startListening()` 辅助里清零。hook 派发 `TRANSCRIPT_UPDATED` 时带 `Date.now()`,执行 `sendUtterance` 时调用 `p.startConversation(effect.text, { startedAt: effect.startedAt ?? undefined })`。

- [ ] **Step 4: 运行确认通过**

Run: `npx jest src/capabilities/listen && npx tsc --noEmit`
Expected: PASS;tsc 可能报 `HomeScreen` 处 `startConversation` 类型不匹配,Task 7 修;若报错只在该处,记录后继续。

- [ ] **Step 5: Commit**

```bash
git add src/capabilities/listen
git commit -m "feat(EmoMate): pass utterance start time to the conversation"
```

---

### Task 6: 对话请求支持图片和视觉上下文

**Files:**
- Modify: `src/hooks/useChatAI.ts`, `src/hooks/ai/buildAIContext.ts`, `src/constants/ai.ts`
- Create: `src/hooks/ai/attachImage.ts`
- Create: `src/capabilities/vision/moments/withTimeout.ts`
- Test: `src/hooks/ai/attachImage.test.ts`, `src/capabilities/vision/moments/withTimeout.test.ts`, `src/constants/ai.test.ts`(如有受影响断言)

**Interfaces:**
- Produces:
  - `attachImageToLastUserMessage<T extends { role: string; content: unknown }>(messages: T[], base64: string): Array<...>`:最后一条若是 `user`,其内容变为 `[{ type:'image', source:{ type:'base64', media_type:'image/jpeg', data: base64 } }, { type:'text', text: <原内容字符串> }]`,保留该消息上其他字段(如 `cache_control`);其余消息不变;最后一条不是 user 时原样返回。
  - `withTimeout<T>(p: Promise<T>, ms: number): Promise<T | null>`:超时返回 null,不抛错;`p` 拒绝时也返回 null。
  - `ChatAIConfig` 新增 `image?: { base64: string }`、`visionContext?: string`、`onFirstSentence?: () => void`;删除 `sceneContext`、`objectRecognitionContext`。
  - `export interface SendMessageResult { replyText: string; observation: string | null; mentionedLabels: string[] }`;`sendMessage(content, config?) => Promise<SendMessageResult | undefined>`(出错时 undefined)。
  - `buildSystemPrompt(personality, userEmotion?, conversationType?, backgroundStory?, visionContext?)` 和 `buildCacheableSystemPrompt(personality, userEmotion, conversationType, backgroundStory?, visionContext?, model?, memoryBlock?)`:原 `environmentContext`、`objectRecognitionContext` 两参数合并为 `visionContext`,作为一个不缓存块放在原物体识别块的位置。
  - `buildAPIRequestConfig` / `buildCacheableAPIRequestConfig` 删除 `currentScene` 参数和 `buildSceneContext`。
  - `CLAUDE_API_CONFIG` 新增 `visionTagOverhead: 60`;有 `image` 或 `visionContext` 时 `max_tokens` 加上它。

- [ ] **Step 1: 写失败的测试**

`attachImage.test.ts`:
```ts
const out = attachImageToLastUserMessage(
  [{ role: 'assistant', content: 'a' }, { role: 'user', content: '(刚才) 你看' }], 'B64');
expect(out[0]).toEqual({ role: 'assistant', content: 'a' });
expect(out[1].content).toEqual([
  { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'B64' } },
  { type: 'text', text: '(刚才) 你看' },
]);
const kept = attachImageToLastUserMessage([{ role: 'user', content: 'x', cache_control: { type: 'ephemeral' } }], 'B');
expect(kept[0]).toHaveProperty('cache_control');
expect(attachImageToLastUserMessage([{ role: 'assistant', content: 'a' }], 'B')).toEqual([{ role: 'assistant', content: 'a' }]);
```
`withTimeout.test.ts`(jest fake timers):resolve 在 100ms → 得到值;永不 resolve 在 3000ms 后得到 `null`;reject → `null`。**(Review Focus 2)**

- [ ] **Step 2: 运行确认失败**

Run: `npx jest src/hooks/ai/attachImage.test.ts src/capabilities/vision/moments/withTimeout.test.ts`
Expected: FAIL。

- [ ] **Step 3: 实现并接入 `useChatAI`**

- `callClaudeAPIStreaming` 在 `onprogress` 里另外累积全部原始文本 `allRaw`,`onload` 时用 `parseHiddenTags(allRaw)`,resolve `{ text: optimizedResponse, hidden }`。第一次调用 `onSentence` 时调用一次 `config.onFirstSentence?.()`。
- 请求体:`config.image` 存在时 `messages: attachImageToLastUserMessage(apiConfig.contextMessages, config.image.base64)`。
- `sendMessage` 返回 `{ replyText, observation: hidden.observation, mentionedLabels: hidden.mentionedLabels }`;聊天记录里只存干净文本。
- `useChatAI` 删除 `useSceneStore` 的 `currentScene` 读取。
- `constants/ai.ts` 的 `visionGuidance` 替换为:"你可以通过摄像头看到用户给你看的东西;只有在对话里附带了照片、或下面列出了你看到过的东西时,才谈论画面,不要编造看到的内容。" 删除"可以主动提及观察到的情绪变化"那句。

- [ ] **Step 4: 运行确认通过**

Run: `npx jest && npx tsc --noEmit`
Expected: jest 全绿;tsc 只允许剩下 `useAIConversationFlow` / `HomeScreen` / RAG / 旧视觉文件处的错误(Task 7、9 处理),其余文件干净。

- [ ] **Step 5: Commit**

```bash
git add src/hooks src/constants src/capabilities/vision/moments
git commit -m "feat(EmoMate): send a photo and vision context with a chat turn"
```

---

### Task 7: `useVisualMoments` hook、相机接线、对话流程、HomeScreen

**Files:**
- Create: `src/capabilities/vision/moments/useVisualMoments.ts`
- Create: `src/capabilities/vision/moments/backgroundObservation.ts`
- Modify: `src/capabilities/vision/faceDetection/useFaceDetection.ts`, `src/components/vision/EmotionDetector.tsx`, `src/types/emotion.ts`, `src/capabilities/vision/camera/useCamera.ts`(如需回调), `src/hooks/useAIConversationFlow.ts`, `src/hooks/useVoiceConversationManager.ts`(签名适配), `src/screens/HomeScreen.tsx`

**Interfaces:**
- Consumes: Task 1–6 全部导出;`useObservationStore`;`createSmallTalkManager`(`src/utils/smallTalk.ts`)。
- Produces:
  - `describePhotoBriefly(base64: string, apiKey: string): Promise<string | null>`:`getClaudeModelFor('vision')`、`max_tokens: 60`、`thinking: getThinkingOff(model)`,401 时 `reportKeyRejected('claude')`。提示词原文:"这是用户摄像头里的一张照片。用第二人称一句话(20字以内)写下值得注意的东西,比如"你给我看了一个蓝色马克杯"。如果画面里只有人脸、墙或看不出什么,只回答"无"。" 回答为"无"或失败时返回 null。
  - `useVisualMoments(params: { apiKey: string | null; captureNowRef: { current: (() => Promise<string | null>) | null } }): { onCameraPositionChange(p: CameraPosition): void; onFacePresenceChange(present: boolean): void; takeForUtterance(a: { text: string; startedAt: number; endedAt: number }): Promise<{ momentId: string; base64: string } | null> }`
  - `EmotionDetectorProps`:删 `onFrameCaptured`、`frameCaptureInterval`;`captureNowRef` 改为解析成**临时文件路径**(不再转 base64);新增 `onCameraPositionChange?: (p: 'front' | 'back') => void`、`onFacePresenceChange?: (present: boolean) => void`。
  - `useFaceDetection` 新增 `onFacePresenceChange` 选项:在 `faces.length` 是否为 0 发生变化时调用,**在** `detectionInterval` 节流之前判断(节流只作用于情绪)。
  - `startConversation(inputText: string, meta?: { startedAt?: number }): Promise<void>`。

- [ ] **Step 1: 实现 `useVisualMoments`**

reducer 状态放 ref,effects 执行:`capture` → `withTimeout(captureNowRef.current(), 3000)` → `savePhoto` → `store.addEntry` → 派发 `PHOTO_CAPTURED`,任一步失败派发 `PHOTO_FAILED`;`scheduleTimer`/`clearTimer` 用 Map 管理;`observeInBackground` → 当前 session 后台观察次数 < 20 时 `readPhotoBase64` + `describePhotoBriefly` → `store.setObservation(id, text, 'background')`。`takeForUtterance`:`pickMomentForUtterance` → `freshCaptureTrigger`;需要即时拍照则按 capture 流程拍一张(派发 `PHOTO_CAPTURED`,trigger 为返回值),得到时刻后派发 `MOMENT_USED` 并 `readPhotoBase64`;拍照超时或失败返回 null。监听 `AppState` 进入后台时 `store.endSession()`;卸载时清计时器。

- [ ] **Step 2: 相机接线**

`EmotionDetector`:删定时拍照和 base64 转换;`captureNowRef.current` = 拍照 → `saveToTemporaryFileAsync` → 返回 `file://` 路径;`position` 变化时调用 `onCameraPositionChange`;把 `onFacePresenceChange` 传给 `useFaceDetection`。`usePhotoOutput` 始终挂在 outputs 上(不再依赖 `onFrameCaptured`)。

- [ ] **Step 3: 重写 `useAIConversationFlow`**

配置只保留 `sendMessage`、`backgroundContext`、`visualMoments`(`takeForUtterance`)、`smallTalkTTS`、`setLooking`、`setThinking`、`setToast`。流程:`endedAt = Date.now()`,`startedAt = meta?.startedAt ?? endedAt - 5000` → `useObservationStore.getState().touch(endedAt)` → `moment = await takeForUtterance(...)` → 有 moment 时 `setLooking(true)` 并启动小话管理器 → `visionContext = buildVisionContext({ hasImage: !!moment, observationsText: formatObservationsForPrompt(entries, sessionId) })` → `sendMessage(inputText, { enableTTS: true, isVoiceMessage: true, backgroundStory: backgroundContext ? formatStoryForAI(backgroundContext) : undefined, image: moment ? { base64: moment.base64 } : undefined, visionContext, onFirstSentence: stopSmallTalk })` → `finally` 停小话、`setLooking(false)` → 有 moment 时 `recordReply(moment.momentId, { userText, replyText, observation })`;`markMentioned(result.mentionedLabels)`。不再有物体/场景关键词处理、15 秒识别超时和识别 toast。

- [ ] **Step 4: HomeScreen**

删除 `useSceneUnderstanding`、`useObjectRecognition`、`useSceneUnderstandingMonitor`、`useAppStateSceneTimer`、`useInitialSceneDetection`、`setCurrentScene`、`lastCapturedFrameRef`、`handleManualSceneTest`、`EMOTION_DETECTOR_CONFIG.frameCaptureInterval`。加 `const visualMoments = useVisualMoments({ apiKey, captureNowRef })`,`EmotionDetector` 传 `onCameraPositionChange={visualMoments.onCameraPositionChange}`、`onFacePresenceChange={visualMoments.onFacePresenceChange}`。debug 的"识别物品"按钮:`handleRecognizeObject` 改为 `setIsRecognizing(true); try { await startConversation('帮我看看这是什么?') } finally { setIsRecognizing(false) }`(短语命中 `keyword` 后备,走新流程)。`FunctionMonitor` 去掉 `onTestSceneAnalysis`、`isAnalyzing` 两个 prop(Task 9 同步删组件里的 prop)。

- [ ] **Step 5: 验证**

Run: `npx jest && npx tsc --noEmit`
Expected: jest 全绿;tsc 只剩旧视觉文件、RAG、`FunctionMonitor`、`SceneHistoryScreen` 的错误(Task 9 删除)。

- [ ] **Step 6: Commit**

```bash
git add -A src
git commit -m "feat(EmoMate): wire visual moments into the camera and conversation flow"
```

---

### Task 8: 观察时间线页面

**Files:**
- Create: `src/screens/ObservationTimelineScreen.tsx`, `src/components/observations/ObservationCard.tsx`
- Modify: `src/screens/index.ts`, `App.tsx`, `src/types/navigation.ts`, `src/components/Header.tsx`

**Interfaces:**
- Consumes: `useObservationStore`、`ObservationEntry`。
- Produces: 路由 `ObservationTimeline: undefined` 与 `ObservationTimelineScreenNavigationProp`;菜单项 `{ id:'observations', label:'观察记录', icon:'📸' }` 替换 `sceneHistory`。

- [ ] **Step 1: 实现页面**

- 顶部说明文字:"照片只保存在这台手机上,7 天后自动删除。发给兰兰看的照片会发送到 Claude 进行识别。"
- `SectionList` 按 `sessionId` 分组(组标题为该组第一条的日期时间),组内按时间倒序。
- 卡片:时间;触发原因中文(`flip` 翻转摄像头 / `occlusion` 举到镜头前 / `back-camera-utterance` 后置画面 / `keyword` 你让我看);缩略图(点开全屏 `Modal` 看大图;文件不存在时显示灰色占位"照片已删除");观察文字(null 时显示"没看出什么"或"还在看…"按 `observedBy` 区分);有 `userText` 时显示"你:…"和"兰兰:…"。
- 单条删除(长按或删除按钮,`Alert` 确认)和右上角"全部删除"(`Alert` 确认)。

- [ ] **Step 2: 路由与菜单**

`App.tsx` 用 `ObservationTimeline` 替换 `SceneHistory`;`Header` 菜单项替换。

- [ ] **Step 3: 验证**

Run: `npx tsc --noEmit`
Expected: 新增文件无错误。

- [ ] **Step 4: Commit**

```bash
git add -A src App.tsx
git commit -m "feat(EmoMate): add observation timeline screen"
```

---

### Task 9: 删除旧流水线、清理旧数据、更新文档

**Files:**
- Delete: `src/capabilities/vision/environment/`(整个目录)、`src/capabilities/vision/object/`、`src/capabilities/vision/claudeVision.ts`、`imageComparison.ts`、`imageCompression.ts`、`src/hooks/useInitialSceneDetection.ts`、`useAppStateSceneTimer.ts`、`useSceneUnderstandingMonitor.ts`、`src/store/sceneStore.ts`、`objectRecognitionStore.ts`、`src/types/scene.ts`、`src/utils/ai/buildConversationContext.ts`、`src/utils/objectRecognitionHelper.ts`、`src/utils/objectRecognitionAnnouncer.ts`、`src/screens/SceneHistoryScreen.tsx`、`src/components/scene-history/`、`src/components/object-recognition/`
- Create: `src/capabilities/vision/moments/legacyCleanup.ts`
- Modify: `src/capabilities/vision/index.ts`、`src/hooks/index.ts`、`src/store/index.ts`、`src/screens/index.ts`、`src/components/index.ts`、`src/capabilities/retrieval/multiSourceRetriever.ts`(及其类型使用方)、`src/components/FunctionMonitor.tsx`、`src/store/monitorStore.ts`、`src/types/monitor.ts`、`App.tsx`、`docs/OTHER_FEATURES.md`、`docs/EMOTION_VISION.md`、`docs/README.md`、`EmoMate/CLAUDE.md`、根 `CLAUDE.md`

**Interfaces:**
- Produces: `clearLegacyVisionStorage(): void`,对 `createMMKV({ id: 'scene-understanding-storage' })` 和 `createMMKV({ id: 'object-recognition-storage' })` 调 `clearAll()`;在 `App.tsx` 启动时调用一次(可重复调用,无副作用)。

- [ ] **Step 1: 删除文件并修引用**

用 `npx tsc --noEmit` 逐个修到干净。RAG:`multiSourceRetriever` 删掉 `objects`、`scenes` 两个来源和对应类型,只保留对话来源,`sources` 改为 `['conversations']`;下游读取 `objects`/`scenes` 的地方一并删除。`FunctionMonitor` 删 Scene Understanding 状态与手动测试按钮,Background Scene 信息保留(区块标题改为 "Background Scene");`monitorStore`/`types/monitor` 删 `sceneUnderstanding` 与 `updateSceneUnderstanding`。`ObjectRecognitionButton` 保留(debug 用),删掉它对旧类型的引用。

- [ ] **Step 2: 确认没有残留引用**

Run: `grep -rnE "useSceneUnderstanding|useObjectRecognition|sceneStore|objectRecognitionStore|types/scene|claudeVision|SceneHistory|detectVisualKeywords|buildScenePrompt" src App.tsx`
Expected: 无输出。

- [ ] **Step 3: 更新文档**

`OTHER_FEATURES.md`、`EMOTION_VISION.md` 描述新的视觉时刻、带图回合、观察记录与时间线,删旧场景/物体识别说明;`docs/README.md` 索引;两份 `CLAUDE.md` 的 Vision 条目改写(Key Files 表中 Scene understanding 行换成 `capabilities/vision/moments/`)。不写完成度或"生产就绪"之类表述。

- [ ] **Step 4: 验证**

Run: `npx jest && npx tsc --noEmit`
Expected: 全绿,tsc 干净。

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "refactor(EmoMate): remove the old scene and object recognition pipeline"
```

---

### Task 10: 整体验证与真机

- [ ] **Step 1: 自动检查**

Run: `npx jest && npx tsc --noEmit`
Expected: 全部通过,tsc 干净。

- [ ] **Step 2: 真机验证(合并前必须,用户执行)**

Metro 重新加载后逐项确认(设计文档"真机验证"):
1. 前置:边把东西举到镜头前边说"你看这个",她接的是这个东西;时间线出现该条,带照片、你的话、她的回答和观察。
2. 举东西不说话,约 9 秒后时间线出现后台观察。
3. 翻到后置说话,她接的是后置画面;后置连续说三句,每句都对应当前画面。
4. 只有脸的普通聊天:时间线不新增条目,回复速度不比之前慢。
5. 先给她看一个东西但聊别的,之后聊到相关话题,她主动提一次,再聊不重复提。
6. 切后台再回来:旧观察不再被提起,时间线仍可见。
7. 单条删除、全部删除有效;照片文件随之删除。
8. debug 模式:"识别物品"按钮走新流程;"对话"按钮行为不变。
9. 遮挡阈值(3s/1s)和窗口(3s)按真机体验记录是否需要调。
10. 连续对话十轮以上,原"说两句就闪退"是否仍出现;如出现,保留 Metro 日志与崩溃报告。

- [ ] **Step 3: 结果记录**

把真机结果和需要调整的阈值写进设计文档末尾的"真机验证结果"一节并提交。
