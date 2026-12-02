# 不间断语音对话 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 正常模式下首页自动、不间断地监听用户说话(半双工),只有"有意义的话"才触发对话;两个按钮只在 debug 模式保留。

**Architecture:** 一个纯函数状态机 `listeningMachine`(reducer,输入事件,输出新状态和要执行的副作用)加一个纯函数 `speechFilter`,由薄 hook `useContinuousListening` 把它们接到 `useSpeechToText`、`useChatAI` 的忙闲状态、`AppState`、页面焦点和静音开关。`useSpeechToText` 新增"会话结束"信号,不再让"会话结束 = 说完"成为唯一约定。

**Tech Stack:** React Native 0.88 / Expo SDK 58、TypeScript strict、Zustand + react-native-mmkv、expo-speech-recognition、jest-expo。

**Spec:** `docs/superpowers/specs/2026-12-02-continuous-listening-design.md`(执行前先读,尤其"半双工回合"和"有效话语过滤")

## Global Constraints

- 回复用户用中文;代码注释用英文。
- 半双工:兰兰回合(PROCESSING + SPEAKING)内不监听。全双工不做,但状态机要独立于 hook,便于以后扩展。
- 短回应窗口 `SHORT_REPLY_WINDOW_MS = 8000`;缓冲 `COOLDOWN_MS = 500`;退避序列 `[500, 1000, 2000, 4000, 8000, 10000]` 毫秒(上限 10000);回合总超时 `TURN_TIMEOUT_MS = 45000`;实义字最少 `MIN_MEANINGFUL_CHARS = 2`。以上全部放在 `src/capabilities/listen/listeningConfig.ts`。
- STT 配置不变:`zh-CN`、`requiresOnDeviceRecognition: true`、`continuous: false`。
- `isDebugMode()`(`src/utils/debug.ts`)为真时:渲染原来的 `ObjectRecognitionButton` 和 `VoiceControl`,不启用自动续听,行为与现在一致。
- 不新增 `UIBackgroundModes`;App 进后台、首页失焦、静音,都停止监听。
- 音频模式只通过 `audioModeManager` 切换(监听前录音模式,兰兰说话前播放模式);不得让兰兰播放音量变小。
- 纯逻辑必须有 jest 测试;界面和真机行为不写自动化测试。测试文件放在被测文件旁边(`*.test.ts`),运行 `npx jest <path>`。
- 提交信息以 `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` 结尾。
- 本功能必须真机验证后才能合并(最后一个任务),不推迟到 TestFlight。

## Review Focus

测试之外最容易出问题的输入或情形(每条在对应任务里有测试):

1. 只有标点/空白/语气词的 transcript(包括"嗯,啊。"这种混合)不能触发对话。(Task 1)
2. 英文输入:窗口内 "yeah" 接受,窗口外 "uh" 拒绝。(Task 1)
3. 权限被拒等致命错误不能进入无限重启。(Task 2)
4. 兰兰回合中途静音/切后台,回合结束后不能自己恢复监听;取消静音时若兰兰仍在说话,要等她说完再听。(Task 2)
5. `isSpeaking/isGenerating` 在句间短暂变 false 再变 true,不能让监听和兰兰的声音重叠。(Task 2)

---

## File Structure

| 文件 | 职责 |
|---|---|
| `src/capabilities/listen/listeningConfig.ts`(新) | 全部时间常量、词表 |
| `src/capabilities/listen/speechFilter.ts`(新) | 纯函数:transcript 是否有效 |
| `src/capabilities/listen/listeningMachine.ts`(新) | 纯 reducer:阶段、退避、副作用描述 |
| `src/capabilities/listen/useContinuousListening.ts`(新) | 薄 hook:执行副作用、喂入事件 |
| `src/capabilities/listen/useSpeechToText.ts`(改) | 暴露 `lastSession` |
| `src/capabilities/listen/index.ts`(改) | 导出新模块 |
| `src/store/listeningStore.ts`(新) | MMKV 持久化 `isMicMuted` |
| `src/components/StopSpeakingOverlay.tsx`、`MicMutedIndicator.tsx`(新) | 停止浮层、静音图标 |
| `src/components/Header.tsx`(改) | 设置菜单加静音开关 |
| `src/hooks/useVoiceConversationManager.ts`(改) | 加 `enabled` 参数 |
| `src/screens/HomeScreen.tsx`(改) | 按模式切换 UI 与监听方式 |

---

### Task 1: 有效话语过滤 `speechFilter`

**Files:**
- Create: `src/capabilities/listen/listeningConfig.ts`
- Create: `src/capabilities/listen/speechFilter.ts`
- Test: `src/capabilities/listen/speechFilter.test.ts`

**Interfaces:**
- Produces:
  - `listeningConfig.ts` 导出常量 `SHORT_REPLY_WINDOW_MS`、`COOLDOWN_MS`、`BACKOFF_STEPS_MS: readonly number[]`、`TURN_TIMEOUT_MS`、`MIN_MEANINGFUL_CHARS`,以及词表 `FILLER_WORDS: Record<'zh' | 'en', readonly string[]>`、`SHORT_REPLIES: Record<'zh' | 'en', readonly string[]>`。
  - `type FilterReason = 'empty' | 'filler' | 'too-short'`
  - `filterUtterance(transcript: string, msSinceTurnEnd: number | null): { accepted: boolean; reason?: FilterReason }`。`msSinceTurnEnd` 为 `null` 表示兰兰还没说过话(视为窗口外)。语言用 `detectLanguage`(`src/utils/languageDetection.ts`)判断。

- [ ] **Step 1: Write the failing tests** in `speechFilter.test.ts`(中文用例,窗口 = 8000):
  - `'' / '   ' / '。。。' / '，！'` → `{accepted:false, reason:'empty'}`
  - `'嗯' / '啊' / '呃,嗯。'`,窗口外(`null` 和 `9000`)→ 拒绝,reason `'filler'`
  - `'嗯'`,窗口内(`3000`)→ 接受;`'好'`、`'对'`、`'是的'`、`'不'` 窗口内 → 接受;`'好'` 窗口外 → 拒绝 `'too-short'`
  - `'嗯,好的'` 窗口外 → 接受(去掉语气词后 "好的" 恰好 2 字)
  - `'你好'`、`'这是什么'` 窗口外 → 接受
  - 语气词在窗口内也不接受:`'嗯,啊。'` 窗口内 → 拒绝 `'filler'`(短回应白名单里没有纯语气词组合 —— 注意 `'嗯'` 单独在窗口内是接受的,因为 `'嗯'` 同时在 `SHORT_REPLIES.zh` 里)
  - 英文:`'yeah'` 窗口内 → 接受;`'uh'` 窗口外 → 拒绝 `'filler'`;`'what is this'` 窗口外 → 接受;`'ok'` 窗口外 → 拒绝 `'too-short'`

- [ ] **Step 2: Run to verify fail**: `npx jest src/capabilities/listen/speechFilter.test.ts` → FAIL(模块不存在)

- [ ] **Step 3: Implement** `listeningConfig.ts` 和 `filterUtterance`。顺序:去标点空白 → 空则 `'empty'` → 窗口内且(去标点后)整句在 `SHORT_REPLIES[lang]` 中 → 接受 → 去掉 `FILLER_WORDS[lang]` 后为空则 `'filler'` → 剩余字符数(英文按单词数,至少 2 个;中文按字符数,至少 `MIN_MEANINGFUL_CHARS`)不足则 `'too-short'` → 接受。中文语气词至少含 嗯啊呃哦哈唉额噢哎;短回应至少含 好 好的 对 是 是的 不 不是 嗯 行 可以 没有;英文语气词 uh um hmm ah oh er;短回应 yes yeah yep no nope ok okay sure。

- [ ] **Step 4: Run to verify pass**: 同上命令 → PASS

- [ ] **Step 5: Commit** `feat(EmoMate): add speech filter for meaningful utterances`

---

### Task 2: 监听状态机 `listeningMachine`

**Files:**
- Create: `src/capabilities/listen/listeningMachine.ts`
- Test: `src/capabilities/listen/listeningMachine.test.ts`

**Interfaces:**
- Consumes: `filterUtterance`、`BACKOFF_STEPS_MS`、`COOLDOWN_MS`、`TURN_TIMEOUT_MS`(Task 1)
- Produces:
  ```ts
  export type ListeningPhase = 'off' | 'listening' | 'backoff' | 'processing' | 'speaking' | 'cooldown';
  export type TimerId = 'restart' | 'cooldown' | 'turnTimeout';
  export interface ListeningState {
    phase: ListeningPhase;
    gatesOpen: boolean;          // enabled && !muted && foreground && focused
    fatal: boolean;              // permission/unsupported error; blocks restarts until gates change
    busy: boolean;               // AI is loading, generating or speaking
    conversationReturned: boolean; // startConversation promise has settled for the current turn
    emptyStreak: number;
    lastTurnEndedAt: number | null;
  }
  export type ListeningEvent =
    | { type: 'GATES_CHANGED'; open: boolean }
    | { type: 'SESSION_ENDED'; transcript: string; fatalError: boolean; now: number }
    | { type: 'BUSY_CHANGED'; busy: boolean; now: number }
    | { type: 'CONVERSATION_RETURNED'; now: number }
    | { type: 'TIMER_FIRED'; timer: TimerId; now: number };
  export type ListeningEffect =
    | { type: 'startStt' } | { type: 'stopStt' } | { type: 'clearTimers' }
    | { type: 'sendUtterance'; text: string }
    | { type: 'scheduleTimer'; timer: TimerId; delayMs: number };
  export const initialListeningState: ListeningState;  // phase 'off', gatesOpen false
  export function listeningReducer(state: ListeningState, event: ListeningEvent): { state: ListeningState; effects: ListeningEffect[] };
  ```

**转移规则(实现者按此写 reducer,测试逐条覆盖):**
- `GATES_CHANGED`:总是清除 `fatal`。关闭 → `off`,效果 `[clearTimers, stopStt]`。打开且当前 `off` → `busy` 为真则 `speaking`(不 start STT),否则 `listening` + `startStt`。
- `SESSION_ENDED`:仅在 `listening` 阶段处理,其他阶段忽略。`fatalError` → `fatal = true`、`off`,不重启。`filterUtterance` 接受(`msSinceTurnEnd = now - lastTurnEndedAt`,无则 `null`)→ `processing`,`conversationReturned = false`,`emptyStreak = 0`,效果 `[stopStt, sendUtterance, scheduleTimer turnTimeout]`。拒绝 → `emptyStreak + 1`,`backoff`,效果 `[scheduleTimer restart, delay = BACKOFF_STEPS_MS[min(emptyStreak, 最后一个下标)]]`(第一次为 500)。
- `BUSY_CHANGED`:`busy=true` 且阶段为 `listening/backoff/cooldown` → `speaking`,`conversationReturned = true`,效果 `[clearTimers, stopStt, scheduleTimer turnTimeout]`(兰兰主动说话,例如主动搭话);`processing` 且 `busy=true` → `speaking`。`busy=false` 时若阶段为 `processing/speaking` 且 `conversationReturned` → 进入 cooldown。
- `CONVERSATION_RETURNED`:设 `conversationReturned = true`;若 `!busy` 且阶段 `processing/speaking` → 进入 cooldown。
- 进入 cooldown:`lastTurnEndedAt = now`,效果 `[clearTimers, scheduleTimer cooldown COOLDOWN_MS]`。
- `TIMER_FIRED`:`restart` 仅在 `backoff`、`cooldown` 仅在 `cooldown` 时 → `listening` + `startStt`(若 `gatesOpen` 且 `!busy`,否则保持不动);`turnTimeout` 仅在 `processing/speaking` 时 → 强制进入 cooldown;其他情况忽略(过期定时器)。
- 兰兰回合中 `gatesOpen` 变 false:进入 `off`;之后 gate 重开时按 `GATES_CHANGED` 规则恢复(`busy` 仍为真则 `speaking`,否则 `listening`)。

- [ ] **Step 1: Write the failing tests**(用辅助函数 `run(events)` 依次喂事件,断言最终 `state.phase` 和最后一步的 `effects`)。必须包含:
  - 初始 `off`;`GATES_CHANGED open:true` → `listening`,effects 含 `startStt`
  - 有效话语 `'这是什么'` → `processing`,effects 含 `{type:'sendUtterance', text:'这是什么'}` 和 `stopStt`
  - 无效话语 `''` → `backoff`,effects 含 `scheduleTimer restart 500`;连续 7 次空会话(每次 `TIMER_FIRED restart` 后再 `SESSION_ENDED ''`)的延迟依次为 500、1000、2000、4000、8000、10000、10000;一次有效话语后 `emptyStreak` 归零
  - **(Review Focus 3)** `SESSION_ENDED` 带 `fatalError:true` → `off`,`fatal` 为真,无 `startStt`/`scheduleTimer restart`;`GATES_CHANGED open:true` 后恢复 `listening`
  - 完整回合:`processing` → `BUSY_CHANGED true` → `speaking` → `CONVERSATION_RETURNED` 后 `BUSY_CHANGED false` → `cooldown`(`lastTurnEndedAt` 等于该事件 `now`)→ `TIMER_FIRED cooldown` → `listening` + `startStt`
  - `processing` 中 `BUSY_CHANGED false` 但 `conversationReturned` 为假 → 仍是 `processing`(识别物品期间的小对话)
  - **(Review Focus 5)** `speaking` 中 `BUSY_CHANGED false` 后 `cooldown`,在 cooldown 内 `BUSY_CHANGED true` → 回到 `speaking`,effects 含 `stopStt`,且之后过期的 `TIMER_FIRED cooldown` 被忽略(阶段仍是 `speaking`)
  - 主动搭话:`listening` 中 `BUSY_CHANGED true` → `speaking` + `stopStt`
  - 短回应窗口:回合结束于 `t=1000`,`t=5000` 的 `SESSION_ENDED '好'` → `processing`;`t=20000` 的 `'好'` → `backoff`
  - **(Review Focus 4)** `speaking` 中 `GATES_CHANGED open:false` → `off`;回合结束事件到来后仍是 `off`(无 `startStt`);`off` 且 `busy` 仍为真时 `GATES_CHANGED open:true` → `speaking`(无 `startStt`)
  - `TIMER_FIRED turnTimeout` 在 `processing` → `cooldown`;在 `listening` 中被忽略
  - `off` 阶段收到 `SESSION_ENDED`(例如由 `stopStt` 触发)被忽略

- [ ] **Step 2: Run to verify fail**: `npx jest src/capabilities/listen/listeningMachine.test.ts` → FAIL

- [ ] **Step 3: Implement** `listeningReducer` 和 `initialListeningState`(纯函数,不得有定时器、不得 import React/Expo)。

- [ ] **Step 4: Run to verify pass**: 同上 → PASS

- [ ] **Step 5: Commit** `feat(EmoMate): add listening state machine`

---

### Task 3: 静音状态持久化 `listeningStore`

**Files:**
- Create: `src/store/listeningStore.ts`
- Modify: `src/store/index.ts`(导出)
- Test: `src/store/listeningStore.test.ts`

**Interfaces:**
- Produces: `useListeningStore`(Zustand + immer,与 `memoryStore.ts` 的 MMKV 用法一致,`createMMKV({ id: 'listening-storage' })`),状态 `{ isMicMuted: boolean }`,动作 `setMicMuted(muted: boolean): void`、`toggleMicMuted(): void`。初始值读 MMKV,默认 `false`。

- [ ] **Step 1: Write the failing test**:`jest.mock('react-native-mmkv')`,用内存 `Map` 实现 `createMMKV` 返回的 `getBoolean/set`。断言:默认 `isMicMuted === false`;`setMicMuted(true)` 后状态为真且 `set` 被以键 `'is_mic_muted'` 调用;`toggleMicMuted()` 两次回到 `false`;重新 `jest.isolateModules` 加载模块时读到已存的 `true`。

- [ ] **Step 2: Run to verify fail**: `npx jest src/store/listeningStore.test.ts` → FAIL

- [ ] **Step 3: Implement** store 并在 `src/store/index.ts` 加一行 `export { useListeningStore } from './listeningStore';`

- [ ] **Step 4: Run to verify pass** → PASS

- [ ] **Step 5: Commit** `feat(EmoMate): persist mic mute preference`

---

### Task 4: `useSpeechToText` 暴露会话结束信号

**Files:**
- Modify: `src/capabilities/listen/useSpeechToText.ts`
- Modify: `src/capabilities/listen/index.ts`(导出 `listeningMachine`、`speechFilter`、`listeningConfig`、`useContinuousListening`)

**Interfaces:**
- Produces:
  ```ts
  export interface SpeechSession { id: number; transcript: string; fatalError: boolean }
  // added to UseSpeechToTextReturn:
  lastSession: SpeechSession | null;
  ```
  `id` 每次 `end` 事件递增。`transcript` 取该会话最后一次 `result` 的文字(用 ref 记录,因为 `end` 回调里的 state 可能是旧值)。`fatalError` 为真当且仅当该会话期间收到的 `error` 事件的 `event.error` 属于权限/不支持类(先查 `node_modules/expo-speech-recognition` 的类型定义确认确切字符串,预期含 `not-allowed`、`service-not-allowed`、`language-not-supported`;`no-speech`、`aborted` 不是致命的)。
- 现有返回值和行为(含 `isListening`、`transcript`、`stopListening` 切回播放模式)不变,debug 模式依赖它们。

- [ ] **Step 1: Implement** 以上改动:`transcriptRef`、`fatalRef` 在 `start` 事件时重置;`end` 事件里 `setLastSession({ id: ++counter, transcript: transcriptRef.current, fatalError: fatalRef.current })`。
- [ ] **Step 2: Verify**: `npx tsc --noEmit` 无新错误;`npm test` 全部通过。
- [ ] **Step 3: Commit** `feat(EmoMate): expose speech session end from useSpeechToText`

---

### Task 5: `useContinuousListening` hook

**Files:**
- Create: `src/capabilities/listen/useContinuousListening.ts`

**Interfaces:**
- Consumes: `listeningReducer`、`initialListeningState`(Task 2),`SpeechSession`(Task 4),`audioModeManager`(`src/utils/audioModeManager.ts`)
- Produces:
  ```ts
  export interface UseContinuousListeningParams {
    enabled: boolean;                 // false in debug mode
    isMuted: boolean;
    isFocused: boolean;
    busy: boolean;                    // isLoading || isGenerating || isSpeaking from useChatAI
    lastSession: SpeechSession | null;
    startListening: () => void;
    stopListening: () => void;
    clearTranscript: () => void;
    startConversation: (text: string) => Promise<void>;
  }
  export function useContinuousListening(p: UseContinuousListeningParams): { phase: ListeningPhase };
  ```

**行为(无法单测,靠状态机保证;实现者按此接线):**
- 用 `useReducer` 不合适(副作用要在 reducer 外执行);用 `useRef` 保存 `ListeningState`,`dispatch(event)` 调 `listeningReducer`,更新 ref 和一个 `useState` 的 `phase`,再按顺序执行 effects。
- effects:`startStt` → `startListening()`;`stopStt` → `stopListening()`(它会切回播放模式);`sendUtterance` → `clearTranscript()`,然后 `startConversation(text).finally(() => dispatch CONVERSATION_RETURNED)`;`scheduleTimer` → `setTimeout` 并在触发时 dispatch `TIMER_FIRED`,所有定时器保存在 ref 里,`clearTimers` 全部清除,卸载时也清除。
- 输入:`useEffect` 监听 `enabled && !isMuted && isFocused && appState === 'active'` → `GATES_CHANGED`;监听 `busy` → `BUSY_CHANGED`;监听 `lastSession?.id` → `SESSION_ENDED`(`now = Date.now()`)。`AppState` 用 `AppState.addEventListener('change', …)`(参考 `src/hooks/useAppStateSceneTimer.ts`)。
- 兰兰回合前确认已是播放模式:`speaking` 阶段进入时 `stopStt` 已经切回播放模式,不要再额外切换。

- [ ] **Step 1: Implement** 上述 hook,不加测试。
- [ ] **Step 2: Verify**: `npx tsc --noEmit` 无新错误。
- [ ] **Step 3: Commit** `feat(EmoMate): add useContinuousListening hook`

---

### Task 6: 界面与 HomeScreen 接线

**Files:**
- Create: `src/components/StopSpeakingOverlay.tsx`、`src/components/MicMutedIndicator.tsx`;在 `src/components/index.ts` 导出
- Modify: `src/components/Header.tsx`(设置菜单加"麦克风静音"开关项)
- Modify: `src/hooks/useVoiceConversationManager.ts`(新增参数 `enabled?: boolean`,默认 `true`;为假时 effect 直接返回。这与设计文档里"改触发条件"的写法不同:正常模式由 `useContinuousListening` 负责发送,manager 只在 debug 模式使用,逻辑更清晰)
- Modify: `src/screens/HomeScreen.tsx`

**Interfaces:**
- `StopSpeakingOverlay`: props `{ visible: boolean; onStop: () => void }`,小号圆角按钮,文案"停止",`visible` 为假时返回 `null`。
- `MicMutedIndicator`: props `{ visible: boolean }`,显示 🔇 图标,放在屏幕上方角落,不遮挡角色和提示;`pointerEvents='none'`。
- `Header`: `MenuOption` 增加可选 `value?: boolean`;有 `value` 的项右侧显示 `Switch` 而非 `›`,点击切换并**不关闭弹窗**。菜单项:`id: 'micMute'`、`label: '麦克风静音'`、`icon: '🔇'`,读写 `useListeningStore`。
- `HomeScreen`:`const debug = isDebugMode()`;`useVoiceConversationManager({ ..., enabled: debug })`;调用 `useContinuousListening({ enabled: !debug, isMuted, isFocused, busy: isAILoading || isGenerating || isSpeaking, lastSession, startListening, stopListening, clearTranscript, startConversation })`。底部按钮区:`debug` 为真时渲染原来的两个按钮;否则渲染 `StopSpeakingOverlay`(`visible={isSpeaking}`,`onStop={stopSpeaking}`)。`MicMutedIndicator visible={isMuted && !debug}`。

- [ ] **Step 1: Implement** 以上改动。
- [ ] **Step 2: Verify**: `npx tsc --noEmit` 无新错误;`npm test` 全通过;`grep -n "isDebugMode" src/screens/HomeScreen.tsx` 能看到按钮的条件渲染。
- [ ] **Step 3: Commit** `feat(EmoMate): hide voice buttons outside debug mode and add mute switch`

---

### Task 7: 文档与真机验证

**Files:**
- Modify: `docs/OTHER_FEATURES.md`(若不合适则选 `docs/AI_SYSTEM.md`,先看哪个讲语音交互)和 `docs/README.md` 索引(如需)
- Modify: 根目录 `CLAUDE.md` 与 `EmoMate/CLAUDE.md` 的相关一两行(不加"完成度"之类的说法)

- [ ] **Step 1: 更新文档**:描述半双工回合、过滤规则、静音开关、debug 模式差异;在 `CLAUDE.md` 的 "Key systems" 加一条 "Continuous listening"。
- [ ] **Step 2: 真机验证**(开发构建,`SHOW_TEST_COMPONENTS` 关闭)。逐项记录结果,有问题回到对应任务修:
  - [ ] 打开首页后自动监听,说一句话,兰兰回答,回答结束后自动继续听
  - [ ] 兰兰说话时扬声器声音不被误识别成用户输入;缓冲 0.5 秒是否够(不够则调 `COOLDOWN_MS`)
  - [ ] 播放音量没有变小
  - [ ] 沉默 1 分钟:麦克风没有刷屏式重启(看日志的退避间隔)
  - [ ] 咳嗽、轻拍桌面、单独说"嗯"不触发对话;兰兰问问题后说"好""吃了"能触发
  - [ ] 说"这是什么"触发物品识别:拍照、小对话、回答期间不监听,结束后恢复
  - [ ] 点"停止"浮层立刻停下兰兰并恢复监听
  - [ ] 设置里开静音:停止监听并显示 🔇;关闭后恢复;杀掉 App 重开仍保持
  - [ ] 切到后台再回来、进入聊天记录页再返回,监听停止并恢复
  - [ ] 主动搭话(静音 1 分钟后)期间不监听
  - [ ] `SHOW_TEST_COMPONENTS=true npm start` 时仍是原来的两个按钮和按住说话
- [ ] **Step 3: Commit** `docs(EmoMate): document continuous listening`
