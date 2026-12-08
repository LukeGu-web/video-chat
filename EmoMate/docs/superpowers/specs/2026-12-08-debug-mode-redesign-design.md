# Debug 模式重新设计

日期:2026-12-08

## 为什么

debug 模式(`npm run debug`,即 `SHOW_TEST_COMPONENTS=true`)是为了真机测试。现在它有两个问题:

1. 它把不间断监听换成了手动按钮，测到的流程和用户实际用的不一样;TODO.md 里的真机测试欠账几乎都依赖不间断监听。
2. FunctionMonitor 面板显示的是 VRM 早期的状态(WebView、Avatar、背景场景),和现在要测的认人、look、提示词缓存无关。

测试时人在电脑旁，日志在终端 Metro 里看，不需要手机上的日志查看器。

## 目标

- debug 只加观察工具，不改变 App 行为:debug 和正常模式走同一套流程(不间断监听)。
- 手机上一眼能看到当前测试最关心的状态。
- 终端日志可以按标签过滤，测哪项只看哪项。

## 非目标 / 反目标

- 不做手机上的日志查看器。
- 不做 App 内的 debug 开关(仍然由启动命令决定)。
- 反目标：debug 下出现正常模式没有的行为分支。

## 做法(已选 A)

考虑过的做法:
- **A(选定):debug 只观察，不改行为。** 删手动按钮，面板换成测试面板，日志加标签过滤。
- B:只删没用的东西。改动小，但状态还要翻日志。
- C:App 内开关。人本来就在终端，收益小，还要防止进正式版。

曾考虑保留手动麦克风和"识别物体"按钮，但它们和不间断监听抢同一个语音识别器;用户决定直接删除。

## 改动

### 1. 删除手动按钮分支

- `HomeScreen`:debug 和正常模式一样启用 `useContinuousListening`、`StopSpeakingOverlay`、`MicMutedIndicator`;删掉 `handleRecognizeObject`、`isRecognizing`、`useVoiceConversationManager` 调用。
- 删除 `VoiceControl`、`ObjectRecognitionButton`、`useVoiceConversationManager` 及其导出(确认没有其他引用后)。
- 语音错误 toast:debug 下也只显示不可重试的错误(和正常模式一致);其余错误照常打日志。

### 2. 测试面板(替换 FunctionMonitor)

可拖动、可折叠，默认展开前三块，只在 debug 下渲染。内容:

- **监听**:当前状态机阶段(`useContinuousListening` 里的 phase)、麦克风是否静音。
- **画面**:前置/后置;每张脸一行 `#trackingId me/名字/陌生人/未认出 情绪`;物体名列表。数据来自现有的 `perceptionDebugStore`。
- **上一轮**:有没有带照片、有没有调用 look、`[VisionTiming]` 的耗时、`cache_read_input_tokens` / `cache_creation_input_tokens`。由 `useAIConversationFlow` 和 `useChatAI` 在 debug 下写入一个小的 debug store。
- **动作**(默认折叠):8 个 VRMA 按钮，给 MotionCoordinator 冒烟测试用。

删掉 Avatar、Emotion、背景场景三块。`monitorStore` 只剩这些写入方时一并删除，并去掉 `CharacterWebView`、`CharacterAvatar`、`useBackgroundSceneManager`、`resetAllData` 里对它的调用。

### 3. 相机叠加层

保持不变(人脸框、物体框，点一下放大)。

### 4. 终端日志过滤

- 新增环境变量 `DEBUG_TAGS`(逗号分隔，经 `app.config.ts` 的 `extra` 传入)。设了就只输出这些标签的 `debugLog`;不设就全部输出(和现在一样)。
- 例:`DEBUG_TAGS=FaceDiag,VisionTiming npm run debug`。
- `[VisionTiming]` 和 `[Listening]` 现在是直接 `console.log`,改成 `debugLog` 走同一套标签。
- `FrameRec`(每秒一条)保留，但只在 `DEBUG_TAGS` 包含它时输出，默认不刷屏。

### 5. 文档

更新 CLAUDE.md(根目录和 EmoMate,含"debug 保留手动按钮"的说法)、`docs/OTHER_FEATURES.md`、`docs/EMOTION_VISION.md` 里 debug 模式的描述，写上 `DEBUG_TAGS` 用法。

## 留给实现者

- 测试面板的具体样式、尺寸。
- 新 debug store 的命名和字段。
- `FrameRec` 默认是否关闭的实现方式(例如一个"默认静音标签"列表)。
