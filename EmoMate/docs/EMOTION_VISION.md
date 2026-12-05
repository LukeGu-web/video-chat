# 情绪与视觉系统

**状态**: ✅ 已实现
**最后更新**: 2026-02-19

---

## 一、情绪检测架构

情绪检测系统采用双通道设计：**面部情绪**来自 MLKit 实时检测摄像头帧，**文本情绪**来自关键词匹配或 Claude 语义分析。两路结果在 `emotionStore` 中融合，最终优先级为：文本情绪 > 面部情绪 > neutral。

### 面部情绪检测（capabilities/vision/faceDetection/）

MLKit 通过 react-native-vision-camera v5 的相机输出（Camera Output）处理相机帧：`useFaceDetection` 创建 face detector 输出并通过 `<Camera outputs={[...]}>` 挂到相机上，检测在原生侧运行，结果回调到 JS 线程。

**检测配置**：性能模式 accurate，开启分类（情绪概率）、关键点和轮廓，最小面部尺寸 0.15（见 `useFaceDetection.ts` 的 `DEFAULT_DETECTION_OPTIONS`）。

**情绪推断算法**：

| 条件 | 情绪 |
|------|------|
| smilingProbability > 0.6 | joy |
| eyeOpen > 0.8 && smile < 0.3 | surprise |
| eyeOpen < 0.4 && smile < 0.2 | sadness |
| smile < 0.1 && eyeOpen > 0.5 | anger |
| 其他 | neutral |

**UI 组件**：`EmotionDetector.tsx` 为可拖拽浮动检测窗口，`DraggableCameraView.tsx` 为基础拖拽相机视图。

### 文本情绪分析（capabilities/emotion/）

双层分析策略：

- **层 1 — 关键词匹配**（快速）：维护分情绪的中文关键词词典，匹配"开心/难过/生气/惊讶"等高频情绪词。
- **层 2 — Claude 语义分析**（深度）：关键词匹配失败时调用 Claude API，理解"感觉还好，就是有点累"这类隐性情绪。

### 情绪类型

当前使用 Plutchik 8 种基础情绪（`src/types/emotion.ts`）：`joy | sadness | anger | fear | surprise | disgust | trust | anticipation`。

MLKit 面部检测目前能区分其中 4 种（joy/sadness/anger/surprise），其余主要来自文本分析。

### 情绪 → VRM 动作映射

情绪检测结果最终驱动 VRM 角色的表情和动作。`motionMapper.ts` 把情绪转成 VRM 命令，`MotionCoordinator.ts` 根据 TTS、思考和摄像头状态决定播放哪个预设或 VRMA 动画，详见 `VRMA_ANIMATION_GUIDE.md` 和 `../../character/CLAUDE.md`。

### 相关文件

| 文件 | 职责 |
|------|------|
| `capabilities/vision/faceDetection/` | MLKit 面部检测模块 |
| `capabilities/emotion/emotionAnalysis.ts` | 文本情绪分析 |
| `capabilities/emotion/useEmotionState.ts` | 情绪状态 hook |
| `store/emotionStore.ts` | 全局情绪状态（facialEmotion / textEmotion / combinedEmotion）|
| `utils/emotionDetection.ts` | 情绪融合工具函数 |
| `types/emotion.ts` | 情绪类型定义 |
| `components/vision/EmotionDetector.tsx` | 检测 UI 组件 |

---

## 二、面部检测集成指南

### 重要：必须使用 Development Build

面部检测使用自定义原生模块（MLKit），**无法在 Expo Go 中运行**。必须构建 Development Build：

- **云端构建（推荐）**：`eas build --profile development --platform ios`
- **本地构建**：`npx expo prebuild && npx expo run:ios`

构建完成后使用 `npx expo start --clear --dev-client` 启动，在 Development Build 应用中扫码。

### 关键依赖

| 库 | 版本 | 用途 |
|----|------|------|
| react-native-vision-camera | ^5 | 相机与输出管线（Nitro Modules） |
| react-native-vision-camera-face-detector | ^2 | MLKit 面部检测输出 |
| react-native-nitro-modules / react-native-nitro-image | 见 package.json | vision-camera 5 的依赖 |

vision-camera 5 没有 Expo config 插件，相机和麦克风权限说明直接写在 `app.config.ts` 的 `ios.infoPlist` 中。

### 实现关键点

1. **使用相机输出而不是 Frame Processor**：v4 的 `useFrameProcessor` 在 v5 中已变成 `useFrameOutput`；本项目不手写帧处理，而是用 face-detector 提供的 `createFaceDetectorOutput`，传给 `Camera` 的 `outputs` 属性。
2. **不使用库自带的 `useFaceDetectorOutput` hook**：它内部的 `useMemo` 依赖每次渲染新建的对象，会导致输出被反复重建；`useFaceDetection` 自己用 `useMemo` 缓存输出，回调通过 ref 读取最新值。
3. **拍照**：视觉时刻用 `usePhotoOutput()` 的 `capturePhoto`，再 `saveToTemporaryFileAsync()` 得到路径，用完必须调用 `photo.dispose()`。只在需要时拍，不定时拍。
6. **人脸出现/消失**：`useFaceDetection` 的 `onFacePresenceChange` 每帧检查，不受情绪节流影响，用于判断“东西挡住了脸”。
4. **检测间隔节流**：用 `lastMLKitDetection` 记录时间戳，达到配置间隔且置信度超过阈值才更新情绪；另有稳定性门槛（连续 N 次相同情绪才上报）。
5. **权限**：`VisionCamera.requestCameraPermission()` 返回 boolean，`VisionCamera.cameraPermissionStatus` 的已授权值是 `'authorized'`。

### 配置参数

| 参数 | 默认值 | 说明 |
|------|--------|------|
| performanceMode | fast | 快速模式（推荐）|
| classificationMode | all | 启用情绪概率分类 |
| minFaceSize | 0.15 | 最小人脸占画面比例 |
| trackingEnabled | false | 不启用追踪（节省资源）|
| detectionInterval | 3000ms | 情绪更新最小间隔 |

性能问题时可调高 `minFaceSize`（0.2–0.3）或 `detectionInterval`（5000ms）。

### 常见问题

**"Requiring unknown module 1338"**：未在 Development Build 中运行，或 Metro 没有使用 `--dev-client` 参数。

**Frame Processor 错误 "cannot be shared"**：JS 函数没有通过 `Worklets.createRunOnJS` 包装就在 worklet 中调用了。

**检测不到情绪**：光线不足、人脸偏小（尝试降低 `minFaceSize`）、或人脸角度过大（需正面朝向摄像头）。

**性能掉帧**：改用 `performanceMode: 'fast'`，增大检测间隔，增大 `minFaceSize`。

### 相关文件

| 文件 | 职责 |
|------|------|
| `capabilities/vision/faceDetection/useFaceDetection.ts` | 主 hook，集成 VisionCamera + MLKit |
| `capabilities/vision/faceDetection/emotionAlgorithm.ts` | 从 MLKit 概率值推断情绪 |
| `capabilities/vision/faceDetection/faceFeatures.ts` | 提取面部特征 |
| `capabilities/vision/faceDetection/worklets.ts` | Reanimated worklet 实现 |
| `components/vision/EmotionDetector.tsx` | 可拖拽浮动检测窗口 |

---

## 三、视觉时刻

设计见 `docs/superpowers/specs/2026-12-02-visual-moments-design.md`。摄像头一直开着做面部检测，但只在用户“给兰兰看东西”的时刻拍照，不再定时拍照分析场景。

### 什么时候拍照

| 触发 | 条件 |
|------|------|
| 翻转摄像头 (`flip`) | 切换前后摄像头，画面稳定 1 秒后拍 |
| 举到镜头前 (`occlusion`) | 人脸连续出现 3 秒以上后消失超过 1 秒（前置摄像头） |
| 后置画面 (`back-camera-utterance`) | 正在用后置摄像头时用户说话，说完立刻拍 |
| 你让我看 (`keyword`) | 前置摄像头时用户问“这是什么”“我手里拿的是啥”“你看得到吗”等（`objectPhrases.ts`：固定短语 + 句式匹配） |
| 她想看看 (`asked`) | 前置摄像头、这一回合没带照片时，她判断回答需要看画面，自己调用 `look_at_camera` 工具（见下文） |

两次视觉时刻之间至少间隔 5 秒。

另外,前置画面里脸数变多(有人凑过来)时会拍一张**认人照片**,只用于在手机上认人,不是视觉时刻:不进观察记录,也不发给 Claude。见 `docs/MEMORY_SYSTEM.md`"认人"一节。视觉时刻的照片里如果有用户以外的人,同样先在手机上认:是人的照片(且用户没明确让她看东西、不是东西挡住了脸)就只发认人结果的文字、不发照片,也不做后台观察;镜头里有人时不提供 `look_at_camera`。面部检测通过 `onFaceCountChange` 报告脸数。常量都在 `capabilities/vision/moments/momentsConfig.ts`。

### 照片怎样进入对话

视觉时刻本身不会让兰兰开口。用户说完话后，`takeForUtterance` 找说话开始前 3 秒到说完之间最新的、还没用过的照片，附在这一回合的最后一条用户消息里（Claude 图片内容块）。只有这一回合带图，历史消息只保留文字。等第一句回复时播放简短的“小对话”填空。

### look 工具（她自己决定要不要看）

设计见 `docs/superpowers/specs/2026-12-03-look-tool-design.md`。用户说话触发的每个请求都带同一份 `look_at_camera` 工具定义，只切换 `tool_choice`：前置摄像头、相机在运行、这一回合没带照片时为 `auto`，否则为 `none`。工具定义保持不变是为了不打掉提示词缓存（增删工具会让整个缓存失效，改 `tool_choice` 不影响系统提示的缓存）。

她调用工具时，一次回答跨两次流式请求：调用前的话（如“我看看~”，没有句末标点也会念出来）先进 TTS；App 以 `asked` 拍照（超时 3 秒），照片放进 `tool_result` 发第二次请求（`tool_choice: none`，一回合最多看一次）。调用前没说话时播放填空小对话。拍照失败时 `tool_result` 标 `is_error`，她会说没看清。聊天记录只存说出来的文字。Metro 日志里工具回合打印 `[VisionTiming] look …ms, photo ready …ms, first answer …ms`。

回复里可以带隐藏标签：`<observation>` 写下她看到了什么，`<mentioned>o1,o3</mentioned>` 标出提到了哪些过去的观察。标签和 `<action>` 一样从字幕和语音里剥掉（`utils/parseVRMAction.ts`）。

### 观察记录

- 拍了但 8 秒内没人提的照片，会在后台用一次简短的 Claude Vision 调用写一句观察（每个会话最多 20 次）。
- 当前会话的观察（最多 10 条，带“已提过/还没提过”）放进系统提示，她可以在相关时提一次。
- 会话在 App 进后台或 30 分钟无活动后结束。
- 记录存在 MMKV（`observation-storage`），照片存在 `Documents/observations/`（高 768px，JPEG 0.7），7 天后自动删除。
- 设置菜单“观察记录”是时间线页面，按会话分组显示照片、观察、当时的对话，可以单条或全部删除。

旧的场景理解和物体识别数据（MMKV `scene-understanding-storage`、`object-recognition-storage`）在启动时清除。

### 相关文件

| 文件 | 职责 |
|------|------|
| `capabilities/vision/moments/visualMomentMachine.ts` | 视觉时刻纯状态机（翻转、遮挡、计时、冷却） |
| `capabilities/vision/moments/useVisualMoments.ts` | 执行副作用：拍照、存储、后台观察、为话语选照片 |
| `capabilities/vision/moments/pickMoment.ts` | 话语与照片的匹配、补拍判断 |
| `capabilities/vision/moments/observationLog.ts` | 会话、编号、提示词格式、过期判断 |
| `capabilities/vision/moments/visionPrompt.ts` | 带图回合和观察记录的系统提示文案 |
| `capabilities/vision/moments/lookTool.ts` | look 工具定义、何时允许调用、第二次请求的消息 |
| `capabilities/vision/moments/streamOutcome.ts` | 从整段 SSE 响应解析停止原因和工具调用 |
| `capabilities/vision/moments/photoStorage.ts` | 照片缩放、保存、读取、删除 |
| `capabilities/vision/moments/backgroundObservation.ts` | 后台一句话观察 |
| `store/observationStore.ts` | 观察记录持久化 |
| `hooks/useAIConversationFlow.ts` | 一个对话回合：选照片 → 发送 → 记录 |
| `screens/ObservationTimelineScreen.tsx` | 观察记录时间线 |
