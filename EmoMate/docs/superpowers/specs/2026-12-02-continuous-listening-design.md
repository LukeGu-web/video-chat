# 不间断语音对话设计

**状态**: 设计待批准(尚未写计划,不可实现)
**日期**: 2026-12-02
**分支**: `feat/continuous-listening`(从 `origin/main` 3ee199a 开出)

## 背景与动机

现在和兰兰说话必须按住首页的"按住说话"按钮,物品识别要点另一个按钮。目标是让正常使用像打电话:打开 App 就能一直说,不用碰按钮。两个按钮留给调试。

## 目标

1. 正常模式下首页不显示"对话"(`VoiceControl`)和"识别物品"(`ObjectRecognitionButton`)按钮。
2. 打开首页后自动监听,用户说完一句话、兰兰回答完之后自动继续监听。
3. 物品识别在正常模式只靠语音关键词触发(`detectObjectKeywords`,走 `useAIConversationFlow` 现有路径)。
4. 只有"有意义的话"才触发对话,咳嗽、语气词、噪声不触发。
5. 用户可以静音麦克风,静音时首页有明显标识。
6. debug 模式(`isDebugMode()`)保持原有按钮和行为不变。

## 非目标

- 全双工(兰兰说话时继续听、用户直接开口打断)。本版不做,但状态机要为它留好扩展点。
- 区分用户本人与旁人/电视的声音(说话人识别、唤醒词)。
- 后台持续监听(不开 `UIBackgroundModes`)。
- 改 STT 引擎或语言(仍是 `expo-speech-recognition`、`zh-CN`、`requiresOnDeviceRecognition: true`)。

## 反目标(技术上能跑但算失败)

- 兰兰的声音被麦克风收进去,触发自己对自己说话。
- 没人说话时麦克风空转、反复重启,耗电或刷屏。
- 为了能监听,让兰兰播放音量变小(现有 `audioModeManager` 的 `allowsRecording` 问题)。
- 用户想停下兰兰说话,屏幕上找不到入口。

## 现状(代码事实)

- `useSpeechToText`:`continuous: false`,`end` 事件把 `isListening` 置 false。`stopListening` 会切回播放模式。
- `useVoiceConversationManager`:`!isListening && transcript` 即触发 `startConversation`。这是"会话结束 = 说完"的假设,需要拆开。
- `useChatAI` 提供 `isLoading`、`isGenerating`、`isSpeaking`、`stopSpeaking()`。
- `useAIStatus` 的 `isListening/isThinking/isSpeaking` 已驱动 MotionCoordinator,无需改。
- `audioModeManager`:`allowsRecording: true` 会压低播放音量,所以监听时切录音模式、兰兰说话前必须切回播放模式。
- 物品识别小对话(`smallTalkTTS`)也会出声,同样属于兰兰回合。
- 设置菜单是 `Header` 里的弹窗列表(`menuOptions`)。`userStore` 目前不持久化。
- 没有 `UIBackgroundModes`,进后台音频会话会被系统收走。

## 方案比较

| 方案 | 说明 | 取舍 |
|---|---|---|
| **1. 纯逻辑状态机 + hook(选定)** | 新增 `listeningMachine`(reducer)、`speechFilter`(纯函数)、`useContinuousListening`(薄 hook) | 回合、退避、过滤可完整单测;以后做全双工只改状态机;新增文件较多 |
| 2. 给 `useSpeechToText` 加 `autoRestart` | 改动最小 | 逻辑混在权限/音频模式 hook 里,无法单测,做全双工要重写 |
| 3. `continuous: true` 长会话 | 一个会话不停 | iOS 本地识别仍有时长限制,分句自己判断,出错路径更多,收益小 |

用户选择方案 1。

## 设计

### 半双工回合

```
muted / background / debug ──► OFF(不监听)

LISTENING ──有效话语──► PROCESSING ──兰兰开始生成/说话──► SPEAKING
    ▲                                                          │
    │                         COOLDOWN(约 0.5s) ◄──说完────────┘
    └──────────────────────────────┘
LISTENING ──会话结束但无有效话语──► BACKOFF(等待后重启)──► LISTENING
```

- 兰兰回合 = PROCESSING + SPEAKING,包含物品识别的拍照、小对话和正式回答。此期间不监听。
- 进入 SPEAKING 前,音频模式要是播放模式;进入 LISTENING 前切录音模式(沿用 `audioModeManager`)。
- PROCESSING 可能没有后续 SPEAKING(请求失败、回复为空、识别超时)。状态机以 `isLoading/isGenerating/isSpeaking` 全部为 false 作为兰兰回合结束的信号,并设一个总超时(如 30 秒)兜底,避免卡在 PROCESSING 不再监听。(我的决定)
- 兰兰回合内用户说的话会丢失,这是半双工的已知代价。
- COOLDOWN 约 0.5 秒,避开扬声器尾音;具体值真机调,放在常量里。
- 用户点"停止"(见下)等价于兰兰回合提前结束:调用 `stopSpeaking()`,跳过 COOLDOWN 的剩余时间直接 LISTENING(或保留一个很短的缓冲,由实现者在真机上定)。

### 自动续听与退避

- STT 会话因静音超时、系统限时或出错结束,且状态应为 LISTENING 时,自动重开。
- 连续的"空会话"(无文字、被过滤、出错)按 0.5s → 1s → 2s → 4s → 8s → 10s(上限)退避;一次有效话语后重置。
- 权限被拒或 `isSupported` 为 false:不重试,走现有错误提示。
- 同一错误短时间内重复出现不重复弹 toast。

### 有效话语过滤(`speechFilter`,纯函数)

输入:transcript、距兰兰上一次说完的毫秒数。输出:接受/拒绝(带原因,便于日志和测试)。

1. 去掉标点和空白后为空 → 拒绝。
2. 全是语气词(如"嗯""啊""呃""哦")→ 拒绝。
3. 兰兰说完后 **8 秒内**:短回应("好""嗯""对""是的""不"等白名单)→ 接受。
4. 其他情况:去掉语气词后至少 **2 个有实义的字** → 接受,否则拒绝。

英文用同样思路,词表按 `languageDetection` 的结果选。具体词表和阈值放在常量里,首版由实现者给出,用户后续可调。

### 静音

- 新增 MMKV 持久化的小 store(例如 `listeningStore`),字段 `isMicMuted`,重启后保持。
- 设置菜单(`Header.menuOptions`)加一项"麦克风静音"开关。
- 静音时首页显示静音图标(位置和样式由实现者定,不得遮挡角色和提示)。
- 静音 → 状态机进入 OFF,并停止当前 STT 会话;取消静音 → 回到 LISTENING。

### 停止按钮

兰兰说话(SPEAKING)时,首页出现一个小的"停止"浮层,点击调用 `stopSpeaking()`;不说话时不显示。debug 模式仍有原来的 `VoiceControl`。

### 后台与权限

- `AppState` 非 active → OFF;回到 active 且未静音 → LISTENING。
- 首页失去焦点(`useIsFocused` 为 false,例如进入聊天记录页)时同样 OFF。
- 权限沿用现有 WelcomeScreen 流程,不新增请求。

### 与现有流程的接口

- `useVoiceConversationManager` 的触发条件改为:会话结束、transcript 通过 `speechFilter`,才调用 `startConversation`。debug 模式沿用旧条件(松手即发送)。
- `useAIConversationFlow`、`useChatAI` 不改接口,只被动提供 `isLoading/isGenerating/isSpeaking`。
- 主动搭话(`useProactiveConversation`)的计时规则不变;它说话时同样属于兰兰回合,需要让状态机知道(通过 `isSpeaking`/`isGenerating` 即可,实现者确认)。
- 正常模式 `HomeScreen` 不渲染两个按钮;`isDebugMode()` 为真时渲染原样。

### 测试

- `listeningMachine`:每个状态转移、退避序列与重置、静音/后台/失焦、权限错误不重试。
- `speechFilter`:空、标点、语气词、白名单短回应在窗口内外、中英文。
- 界面和真机行为不写自动化测试。

## 已定的调整(我的决定,用户可改)

- 兰兰说完后的"短回应窗口"8 秒。
- COOLDOWN 约 0.5 秒。
- 退避上限 10 秒。
- 首页失焦也停止监听。
- debug 模式下不启用自动续听。

## 留给实现者

- 语气词和短回应的具体词表、英文版本。
- 静音图标和停止浮层的位置、样式。
- 点"停止"后是否保留短缓冲。
- `useContinuousListening` 与 `useSpeechToText` 的拆分细节(例如把"会话结束"事件暴露出来)。
- 真机验证(**必须做,不推迟到 TestFlight**):实现完成、合并前在真机上跑一遍。检查项:COOLDOWN 是否够、扬声器声音是否仍会漏入、播放音量是否保持、空会话退避是否生效、静音/后台/失焦切换、停止浮层、物品识别关键词流程。计划里要包含这一步和检查清单。(注:"等发布 TestFlight 前再测"只适用于 API key 功能,不适用于本功能。)

## 未验证的风险

- 本地识别在 iOS 上的长静音行为、系统是否限制连续重启频率,需要真机观察。
- 用户外放且音量很大时,半双工的缓冲可能仍不够;此时全双工也解决不了,需要耳机或降低音量。
