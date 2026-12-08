# Debug 模式重新设计 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** debug 模式只加观察工具、不改变 App 行为:删掉手动按钮，用测试面板替换 FunctionMonitor,终端日志可按标签过滤。

**Architecture:** debug 与正常模式共用不间断监听。新的 `debugPanelStore`(Zustand)收集监听阶段和上一轮信息，只在 debug 下写入;`TestPanel` 读它和现有的 `perceptionDebugStore`。`utils/debug.ts` 增加标签过滤，标签列表经 `app.config.ts` 的 `extra.debugTags` 传入。

**Tech Stack:** Expo SDK 58 / RN 0.88 / TypeScript 6, Zustand, jest-expo + RNTL。

**Spec:** `EmoMate/docs/superpowers/specs/2026-12-08-debug-mode-redesign-design.md`

## Global Constraints

- 代码注释用英语;和用户交流用中文。
- debug 下不能出现正常模式没有的行为分支(只能加观察：日志、面板、叠加层)。
- 只有 debug(`isDebugMode()`)才写 `debugPanelStore`、才渲染 `TestPanel`。
- `DEBUG_TAGS` 未设置时输出全部标签，但默认静音标签 `FrameRec` 除外;设置后只输出列出的标签(列出 `FrameRec` 即输出它)。
- 每个任务结束时 `npx tsc --noEmit` 和 `npm test` 都要通过。
- 在分支 `feat/debug-panel` 上工作。

## Review Focus

1. 正常模式(非 debug)下行为不变：不渲染面板、不写 store、日志输出规则不变(`debugLog` 在非 debug 下仍然什么都不输出)。→ Task 3 测试 `recordCache` 等只在调用方 gate;Task 4 HomeScreen 用 `debug &&` 渲染。
2. `DEBUG_TAGS` 带空格或空项(`" FaceDiag, ,VisionTiming "`)仍按预期过滤。→ Task 1 测试。
3. look 轮有两次流式请求：面板的缓存数字显示最后一次请求的，不累加。→ Task 2 测试 `recordCache` 覆盖。
4. 新一轮开始时上一轮的 look / 耗时 / 缓存字段清空，不会把旧值显示成新一轮的。→ Task 2 测试。
5. 重置账户时清空 `debugPanelStore`(和 `perceptionDebugStore` 一样)。→ Task 4 更新 `resetAllData` 及其测试。

---

### Task 1: 日志标签过滤

**Files:**
- Modify: `EmoMate/src/utils/debug.ts`
- Modify: `EmoMate/app.config.ts:94`(在 `showTestComponents` 下加一行)
- Modify: `EmoMate/src/capabilities/listen/useContinuousListening.ts:103-108`
- Modify: `EmoMate/src/hooks/useAIConversationFlow.ts:245-254`
- Modify: `EmoMate/package.json` 无需改(`npm run debug` 会继承 shell 里的 `DEBUG_TAGS`)
- Test: `EmoMate/src/utils/debug.test.ts`

**Interfaces:**
- Produces:
  - `parseDebugTags(raw: string | undefined | null): string[] | null` — 逗号分隔、去空格、去空项;结果为空时返回 `null`。
  - `shouldLogTag(tag: string, tags: string[] | null): boolean` — `tags` 为 `null` 时除 `DEFAULT_MUTED_TAGS` 外都输出;否则只输出列出的。
  - `export const DEFAULT_MUTED_TAGS = ['FrameRec']`
  - `debugLog / debugWarn / debugError` 在 `isDebugMode()` 之后再检查 `shouldLogTag(component, configuredTags)`,`configuredTags = parseDebugTags(Constants.expoConfig?.extra?.debugTags)`(模块加载时算一次)。
  - `app.config.ts`:`debugTags: process.env.DEBUG_TAGS ?? null`

- [ ] **Step 1: 建分支** `git checkout -b feat/debug-panel`

- [ ] **Step 2: 写失败测试** `src/utils/debug.test.ts`(顶部 `jest.mock('expo-constants', () => ({ expoConfig: { extra: {} } }))`):

```ts
describe('parseDebugTags', () => {
  it('returns null when unset or empty', () => {
    expect(parseDebugTags(undefined)).toBeNull();
    expect(parseDebugTags('')).toBeNull();
    expect(parseDebugTags(' , ')).toBeNull();
  });
  it('trims and drops empty items', () => {
    expect(parseDebugTags(' FaceDiag, ,VisionTiming ')).toEqual(['FaceDiag', 'VisionTiming']);
  });
});
describe('shouldLogTag', () => {
  it('logs everything but muted tags when no filter', () => {
    expect(shouldLogTag('FaceDiag', null)).toBe(true);
    expect(shouldLogTag('FrameRec', null)).toBe(false);
  });
  it('logs only listed tags when filtered', () => {
    expect(shouldLogTag('FaceDiag', ['FaceDiag'])).toBe(true);
    expect(shouldLogTag('ChatAI', ['FaceDiag'])).toBe(false);
    expect(shouldLogTag('FrameRec', ['FrameRec'])).toBe(true);
  });
});
```

- [ ] **Step 3: 运行** `npx jest src/utils/debug.test.ts` → FAIL(函数不存在)

- [ ] **Step 4: 实现** 上面 Interfaces 里的函数、`DEFAULT_MUTED_TAGS`、`debugLog/Warn/Error` 的过滤，以及 `app.config.ts` 的 `debugTags`。顺手删掉 `debug.ts` 里没人用的 `DebugTimer`、`DebugOnly`、`getDebugConfig`(先 `grep -rn` 确认无引用;有引用就保留)。

- [ ] **Step 5: 改两处 `console.log`**:`useContinuousListening.ts` 的 `[Listening]` 改成 `debugLog('Listening', ...)`(去掉方括号前缀);`useAIConversationFlow.ts` 两处 `[VisionTiming]` 改成 `debugLog('VisionTiming', ...)`。

- [ ] **Step 6: 验证** `npx jest src/utils/debug.test.ts` PASS;`npx tsc --noEmit` 无输出;`npm test` 全过。

- [ ] **Step 7: 提交** `git commit -m "feat(EmoMate): filter debug logs by tag with DEBUG_TAGS"`

---

### Task 2: debugPanelStore

**Files:**
- Create: `EmoMate/src/store/debugPanelStore.ts`
- Test: `EmoMate/src/store/debugPanelStore.test.ts`

**Interfaces:**
- Produces:

```ts
export interface LastTurnInfo {
  at: number;               // turn start (Date.now())
  withPhoto: boolean;       // photo sent to Claude with this turn (sendImage)
  lookCalled: boolean;      // look_at_camera tool was used
  timing: string | null;    // the VisionTiming text of this turn, without tag
  cacheRead: number | null;     // cache_read_input_tokens of the latest request
  cacheCreation: number | null; // cache_creation_input_tokens of the latest request
}
interface DebugPanelState {
  listeningPhase: ListeningPhase | null;   // from capabilities/listen
  lastTurn: LastTurnInfo | null;
  setListeningPhase(phase: ListeningPhase): void;
  beginTurn(withPhoto: boolean): void;      // replaces lastTurn with fresh fields
  markLook(): void;                         // no-op when lastTurn is null
  setTiming(text: string): void;            // no-op when lastTurn is null
  recordCache(read: number, creation: number): void; // overwrites, creates lastTurn if null
  reset(): void;
}
export const useDebugPanelStore
```

- [ ] **Step 1: 写失败测试**:

```ts
beforeEach(() => useDebugPanelStore.getState().reset());
it('beginTurn clears the previous turn', () => {
  const s = useDebugPanelStore.getState();
  s.beginTurn(true); s.markLook(); s.setTiming('look 100ms'); s.recordCache(900, 10);
  s.beginTurn(false);
  expect(useDebugPanelStore.getState().lastTurn).toMatchObject({
    withPhoto: false, lookCalled: false, timing: null, cacheRead: null, cacheCreation: null,
  });
});
it('recordCache keeps only the latest request', () => {
  const s = useDebugPanelStore.getState();
  s.beginTurn(false); s.recordCache(0, 1200); s.recordCache(1200, 0);
  expect(useDebugPanelStore.getState().lastTurn).toMatchObject({ cacheRead: 1200, cacheCreation: 0 });
});
it('markLook and setTiming do nothing before a turn', () => {
  const s = useDebugPanelStore.getState();
  s.markLook(); s.setTiming('x');
  expect(useDebugPanelStore.getState().lastTurn).toBeNull();
});
it('reset clears everything', () => {
  const s = useDebugPanelStore.getState();
  s.setListeningPhase('listening'); s.beginTurn(true); s.reset();
  expect(useDebugPanelStore.getState()).toMatchObject({ listeningPhase: null, lastTurn: null });
});
```

(`'listening'` 换成 `ListeningPhase` 里实际存在的一个值。)

- [ ] **Step 2: 运行** → FAIL
- [ ] **Step 3: 实现** `debugPanelStore.ts`(普通 `create`,不用 immer、不持久化)。
- [ ] **Step 4: 运行** → PASS;`npx tsc --noEmit` 干净。
- [ ] **Step 5: 提交** `git commit -m "feat(EmoMate): debug panel store"`

---

### Task 3: 写入 debugPanelStore,删除手动按钮分支

**Files:**
- Modify: `EmoMate/src/screens/HomeScreen.tsx`
- Modify: `EmoMate/src/hooks/useAIConversationFlow.ts`(`sendImage` 算出后、`onLookStart`、两处 VisionTiming)
- Modify: `EmoMate/src/hooks/useChatAI.ts:400-403`
- Delete: `EmoMate/src/components/VoiceControl.tsx`、`EmoMate/src/components/ObjectRecognitionButton.tsx`、`EmoMate/src/hooks/useVoiceConversationManager.ts`,及 `components/index.ts:5,17`、`hooks/index.ts:6` 的导出
- Modify: `EmoMate/src/components/StopSpeakingOverlay.tsx:11`(注释不再提 VoiceControl)

**Interfaces:**
- Consumes: Task 1 的 `debugLog('VisionTiming', …)`;Task 2 的 `useDebugPanelStore`。

- [ ] **Step 1: HomeScreen**:
  - 删除 `isRecognizing`、`handleRecognizeObject`、`useVoiceConversationManager` 调用和 debug 按钮 JSX;`StopSpeakingOverlay` 和 `MicMutedIndicator` 无条件渲染。
  - `useContinuousListening({ enabled: isSupported, ... })`;接住返回值 `const { phase } = ...`,`useEffect(() => { if (debug) useDebugPanelStore.getState().setListeningPhase(phase); }, [debug, phase])`。
  - `speechError = lastSession?.fatalError || !isSupported ? error : null`(去掉 `debug ||`)。
  - `debug` 变量保留(Task 4 用来渲染面板)。
- [ ] **Step 2: useAIConversationFlow**(都包在 `if (isDebugMode())` 里):`sendImage` 算出后 `beginTurn(sendImage)`;`onLookStart` 里 `markLook()`;两处 VisionTiming 在 `debugLog` 旁边 `setTiming(<同一段文字>)`。
- [ ] **Step 3: useChatAI**:`trackCacheUsage(cacheUsage)` 之后，debug 下 `recordCache(cacheUsage.cache_read_input_tokens ?? 0, cacheUsage.cache_creation_input_tokens ?? 0)`。
- [ ] **Step 4: 删除** 三个文件和导出;`grep -rn "VoiceControl\|ObjectRecognitionButton\|useVoiceConversationManager" src` 只剩 0 条(StopSpeakingOverlay 注释也改掉)。
- [ ] **Step 5: 验证** `npx tsc --noEmit` 无输出;`npm test` 全过。
- [ ] **Step 6: 提交** `git commit -m "refactor(EmoMate): debug mode uses continuous listening; drop manual buttons"`

---

### Task 4: TestPanel 替换 FunctionMonitor,删除 monitorStore

**Files:**
- Create: `EmoMate/src/components/TestPanel.tsx`
- Test: `EmoMate/src/components/TestPanel.test.tsx`
- Delete: `EmoMate/src/components/FunctionMonitor.tsx`、`EmoMate/src/store/monitorStore.ts`、`EmoMate/src/types/monitor.ts`(若仅 monitorStore 使用)
- Modify: `components/index.ts`(导出 `TestPanel`,去掉 `FunctionMonitor`)、`store/index.ts:4`、`HomeScreen.tsx`、`CharacterWebView.tsx:67-83`、`CharacterAvatar.tsx:26-30`、`hooks/useBackgroundSceneManager.ts:21-69`
- Modify: `EmoMate/src/capabilities/account/resetAllData.ts:49` 与 `resetAllData.test.ts:11,31`('monitor' 换成 'debugPanel',mock `../../store/debugPanelStore` 的 `reset`)

**Interfaces:**
- Consumes: `useDebugPanelStore`(Task 2)、`usePerceptionDebugStore`、`faceBoxLabel` / `objectBoxLabel`(`capabilities/perception`)、`motionCoordinator.onAIMotion(name)`、`useListeningStore` 的 `isMicMuted`、`useSimpleDraggable`。
- Produces: `export const TestPanel: React.FC` — 自身不检查 debug;HomeScreen 用 `{debug && <TestPanel />}`。

面板内容(四个可折叠块，前三块默认展开，第四块默认折叠):
- **监听**:`阶段: <listeningPhase ?? '—'>`、`麦克风: 已静音/开`
- **画面**:`前置/后置`;每张脸一行 `faceBoxLabel(t)`(没脸显示 `没有人脸`);物体一行，用 `objectBoxLabel` 以 `、` 连接(没有显示 `无`)
- **上一轮**(`lastTurn` 为空显示 `还没有对话`):`照片: 是/否`、`look: 是/否`、`耗时: <timing ?? '—'>`、`缓存: 读 <cacheRead> / 写 <cacheCreation>`(null 显示 `—`)
- **动作**:8 个 VRMA 按钮，沿用 FunctionMonitor 的 `VRMA_MOTION_LABELS`

- [ ] **Step 1: 写失败测试** `TestPanel.test.tsx`(mock `../capabilities/motion` 的 `motionCoordinator.onAIMotion`;直接 `setState` 两个 store):

```tsx
it('shows faces, objects and the last turn', () => {
  usePerceptionDebugStore.getState().set({ position: 'front', at: 0,
    tracks: [{ trackingId: 3, box: {x:0,y:0,width:.2,height:.2}, isMe: true, faceLabel: 'f1', name: null, emotion: 'joy' }],
    objects: [] });
  const s = useDebugPanelStore.getState();
  s.beginTurn(true); s.markLook(); s.recordCache(1500, 0);
  const { getByText } = render(<TestPanel />);
  getByText(faceBoxLabel(usePerceptionDebugStore.getState().snapshot!.tracks[0]));
  getByText('look: 是');
  getByText('缓存: 读 1500 / 写 0');
});
it('says when there is no turn yet', () => {
  useDebugPanelStore.getState().reset();
  const { getByText } = render(<TestPanel />);
  getByText('还没有对话');
});
it('plays a VRMA clip from the motion section', () => {
  const { getByText } = render(<TestPanel />);
  fireEvent.press(getByText('动作'));
  fireEvent.press(getByText('问候'));
  expect(motionCoordinator.onAIMotion).toHaveBeenCalledWith('greeting');
});
```

(`NormBox`、`emotion` 的字段按实际类型调整。)

- [ ] **Step 2: 运行** `npx jest src/components/TestPanel.test.tsx` → FAIL
- [ ] **Step 3: 实现** `TestPanel.tsx`。样式沿用 FunctionMonitor 的深色半透明、可拖动(`useSimpleDraggable`)、宽 260 左右;两个 store 用 selector 订阅，避免 HomeScreen 重渲染。
- [ ] **Step 4: 运行** → PASS
- [ ] **Step 5: 替换和删除**:HomeScreen 把 `<FunctionMonitor />` 换成 `{debug && <TestPanel />}`;删 FunctionMonitor、monitorStore(及 types/monitor)和三个写入方里的调用;`resetAllData` 改为重置 `debugPanelStore`,同步改测试。`grep -rn "useMonitorStore\|FunctionMonitor" src` 为 0 条。
- [ ] **Step 6: 验证** `npx tsc --noEmit` 无输出;`npm test` 全过。
- [ ] **Step 7: 提交** `git commit -m "feat(EmoMate): test panel replaces FunctionMonitor"`

---

### Task 5: 文档 + 真机检查

**Files:**
- Modify: `CLAUDE.md`(仓库根:Continuous Listening 的 debug 一行、Perception 的 debug 一行、Debug Mode 命令段加 `DEBUG_TAGS` 例子)
- Modify: `EmoMate/CLAUDE.md`(Commands、Environment 里的 `SHOW_TEST_COMPONENTS` 说明、Perception 与 Continuous listening 两段里"keeps the manual buttons")
- Modify: `EmoMate/docs/OTHER_FEATURES.md`、`EmoMate/docs/EMOTION_VISION.md` 中 debug 模式的描述
- Modify: `EmoMate/docs/TODO.md`(若有相关项)

- [ ] **Step 1: 改文档**:debug = 正常流程 + 测试面板(监听 / 画面 / 上一轮 / 动作)+ 相机叠加层;`DEBUG_TAGS=FaceDiag,VisionTiming npm run debug`;`FrameRec` 默认不输出，写进 `DEBUG_TAGS` 才输出。`grep -rn "manual buttons\|手动按钮\|FunctionMonitor" CLAUDE.md EmoMate/CLAUDE.md EmoMate/docs` 中不再有过时描述(specs/plans 里的历史文档不改)。
- [ ] **Step 2: 提交** `git commit -m "docs(EmoMate): debug mode redesign"`
- [ ] **Step 3: 真机检查(用户做)**:`npm run debug` 下
  1. 不用按钮能直接说话对话，面板"监听"阶段随之变化;
  2. 对着镜头，"画面"显示自己那一行;
  3. 说"你看看这是什么",面板"上一轮"显示 照片: 是 和缓存数字;
  4. 展开"动作",点一个 VRMA,兰兰做动作;
  5. `DEBUG_TAGS=VisionTiming npm run debug` 时终端只有 VisionTiming 日志;
  6. `npm start`(非 debug)看不到面板，行为和之前一样。
  合并前通过。
