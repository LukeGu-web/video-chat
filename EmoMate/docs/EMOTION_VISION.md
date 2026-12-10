# 情绪与视觉系统

**状态**: ✅ 已实现
**最后更新**: 2026-12-05

---

## 一、情绪检测架构

情绪检测系统采用双通道设计：**面部情绪**来自感知模块对摄像头帧跑的表情模型(只取用户自己的脸驱动角色)，**文本情绪**来自关键词匹配或 Claude 语义分析。两路结果在 `emotionStore` 中融合，最终优先级为：文本情绪 > 面部情绪 > neutral。

### 面部情绪检测(capabilities/perception/)

面部情绪是感知模块(见第二节)的一部分,设计和真机试验数据见 `docs/superpowers/specs/2026-12-06-facial-emotion-model-design.md`:

- **表情模型**:设备上的 HSEmotion `mobilenet_7`(`assets/models/face_emotion.tflite`,Apache-2.0,来源和重新生成方法见同目录 `FACE_EMOTION_MODEL.md`)。每次人脸检测(约 200 ms)后,从 MLKit 人脸框裁出正方形人脸(224×224)跑一次,多张脸时按跟踪编号轮流,单张脸约每秒 5 次、每次约 35 ms。输出 7 类分数,挂在那张脸的 `FaceSample.emotionScores` 上。模型出错只影响情绪,人脸结果照常。
- **判定**(`faceEmotion.ts`):只用开心、难过、惊讶三类,够门槛(开心 ≥ 0.6、惊讶 ≥ 0.6、难过 ≥ 0.4)取分数最高的,否则平静;生气、害怕、厌恶不从脸上判。偏头超过 25° 的帧不采信;MLKit 睁眼概率 < 0.35(闭眼)时难过要 ≥ 0.6 才算,否则按平静算:皱眉的难过脸在 MLKit 看来就是闭眼,模型给难过 0.6–0.9;眯眼、半闭眼只到 0.34 左右,低头看手机约 0.05,按平静算能让这些帧投票反对难过。
- **稳定器**(`emotionStabilizer.ts`):每张脸看最近 1 秒的判定,至少 3 个且同一结果占 ≥ 75% 就确认;样本不够(多张脸分摊)时最多看 2 秒。回到平静同样约 1 秒。门槛和窗口都在 `perceptionConfig.ts`。

**只有用户自己的脸驱动角色**:`usePerception` 只把"我"这张脸的稳定情绪通过 `onUserEmotion` 交给 `emotionStore`;其他人的情绪只写进事件(`emotion-changed`)。用户离开画面时清掉面部情绪,角色回到平静。

**措辞**:事件、"当前画面"和认人提示里,难过写成"好像有点难过"(模型对难过最没把握),其他情绪照常;调试标签仍显示"难过"。

**角色动作**:兰兰空闲时,确认开心或惊讶会当场做对应动作,同一种情绪做过一次后 60 秒内不再做(因为她在忙而被忽略的那次不算);确认难过只记录、不做动作(`MotionCoordinator.onCameraEmotion`)。

### 文本情绪分析（capabilities/emotion/）

双层分析策略：

- **层 1 — 关键词匹配**（快速）：维护分情绪的中文关键词词典，匹配"开心/难过/生气/惊讶"等高频情绪词。
- **层 2 — Claude 语义分析**（深度）：关键词匹配失败时调用 Claude API，理解"感觉还好，就是有点累"这类隐性情绪。

### 情绪类型

当前使用 Plutchik 8 种基础情绪（`src/types/emotion.ts`）：`joy | sadness | anger | fear | surprise | disgust | trust | anticipation`。

面部只判其中 3 种（joy/sadness/surprise），其余为 neutral；其他情绪来自文本分析。

### 情绪 → VRM 动作映射

情绪检测结果最终驱动 VRM 角色的表情和动作。`motionMapper.ts` 把情绪转成 VRM 命令，`MotionCoordinator.ts` 根据 TTS、思考和摄像头状态决定播放哪个预设或 VRMA 动画，详见 `VRMA_ANIMATION_GUIDE.md` 和 `../../character/CLAUDE.md`。

### 相关文件

| 文件 | 职责 |
|------|------|
| `capabilities/perception/faceEmotion.ts` | 表情模型分数 → 情绪(含门控) |
| `capabilities/perception/emotionStabilizer.ts` | 每张脸 1 秒投票确认情绪 |
| `assets/models/face_emotion.tflite` | 表情模型(`scripts/convert_face_emotion_model.py` 生成) |
| `capabilities/emotion/emotionAnalysis.ts` | 文本情绪分析 |
| `capabilities/emotion/useEmotionState.ts` | 情绪状态 hook |
| `store/emotionStore.ts` | 全局情绪状态（facialEmotion / textEmotion / combinedEmotion）|
| `utils/emotionDetection.ts` | 情绪融合工具函数 |
| `types/emotion.ts` | 情绪类型定义 |

---

## 二、感知模块(capabilities/perception/)

设计和真机试验结果见 `docs/superpowers/specs/2026-12-05-perception-fusion-design.md`。摄像头一直开着,手机在本地持续"看":人脸、表情、认人、画面里的东西都在手机上算,不发给 Claude。Claude 只在用户让她看(见第三节)时才收到照片;认人直接在相机帧上做,不再为认人静音拍照;只有需要裁脸(存头像)时才静音拍照,不发给 Claude,并且让位给用户要求的照片(`captureGate.ts`)。

### 帧输出

`usePerceptionFrames` 在一个 VisionCamera 5 的 `useFrameOutput` 里同时跑三路,每帧只产出一个 `FrameSnapshot` 交给 JS 线程:

- **MLKit 人脸跟踪**:约每 200 ms(`FACE_INTERVAL_MS`,约 5 Hz),`performanceMode: 'fast'`,开启跟踪(`trackingEnabled`,此时不能同时开轮廓)、分类,`minFaceSize` 0.15;不开 landmarks。
- **表情模型**:每次人脸检测后对一张脸跑一次(见第一节),和物体检测共用同一份像素。
- **物体检测**:设备上的 EfficientDet-Lite0(`assets/models/object_detector.tflite`,react-native-fast-tflite,COCO 80 类),每 2 秒一次(`OBJECT_INTERVAL_MS`),分数 ≥ 0.5(`OBJECT_MIN_SCORE`)才算。输入在 worklet 里用 `frame.getPixelBuffer()` 手动转正、缩放、BGRA→RGB。

框的坐标统一转成"转正照片坐标"(`frameMath.ts`)。真机试验里前置跑一段时间后耗时翻倍(像是升温降频);退路是把 `OBJECT_INTERVAL_MS` 调到 2500。

### 纯 reducer

状态变化都在无副作用的纯函数里,方便测试(`perceptionConfig.ts` 放全部常量):

- **人(`trackReducer.ts`)**:按 MLKit 跟踪编号跟踪每张脸。认人在帧上进行(`usePerceptionFrames.ts` 对每张脸出特征,`frameRecognition.ts` 按跟踪编号累积、判定、复核、改绑,见 `docs/MEMORY_SYSTEM.md`"认人");认出后得到会话里的脸编号(f1、f2…),只有被认成主用户的跟踪才是"我"(同一时刻最多一条),前置单张脸不再默认是用户。转头会让跟踪编号变化,同一个人换编号不记离开/出现;脸消失超过 10 秒(`PERSON_LEFT_CONFIRM_MS`)才记一次"离开"。每张脸有自己的表情去抖。
- **物体(`objectReducer.ts`)**:4 秒窗口里被检测到 2 次以上才算"出现",连续 10 秒没检测到才算"不见了"(去抖,避免误检刷屏)。
- **事件**:`person-appeared`、`person-left`、`emotion-changed`、`object-appeared`、`object-gone`、`camera-flipped`。

认人用 MobileFaceNet 在帧上直接算(转正、侧脸门限、多帧平均),细节见 `docs/MEMORY_SYSTEM.md`"认人"一节;`frameRecDebug.ts` 在调试模式下输出 `[FrameRec]` 日志(默认不输出，用 `DEBUG_TAGS=FrameRec` 打开)。

### 被动事件

事件由 `observationLog.ts` 悄悄记进观察记录(MMKV `observation-storage`,和照片共用 `e1`、`e2`… 编号,`kind: 'event'`),每个会话最多 60 条(`MAX_EVENTS_PER_SESSION`),不会让她开口。它们去三个地方:

- **每回合的系统提示**(不缓存,结构见 `docs/AI_SYSTEM.md`):`# 当前画面`(块 4,`capabilities/prompt/frameBlock.ts`:当前摄像头、画面里的人、用户的表情(脸 + 话里)、画面里的东西、照片说明,以这里为准;没有画面时只写"现在看不到画面:手机摄像头现在没有画面……请他检查一下摄像头。"(让她直接告诉用户看不到)、话里的情绪和回答长度,但这一回合拍了照片就算有画面)和短期记忆里的"最近的变化"(块 3,`visionPrompt.ts`:本会话最近 30 分钟的事件和观察,最多 10 条,带"已提过/还没提过",她可以在相关时提一次,用 `<mentioned>` 标出)。认人结果是当前画面里的"画面里的人"。
- **观察记录时间线**:设置菜单"观察记录"按会话分组显示事件和照片,可单条或全部删除;删掉后她下一次回复不再看到。页头说明:照片只保存在手机上、只有用户让她看的照片发给 Claude,但事件文字(人名、表情、物体)会随每回合发给 Claude 并用于记忆整理。
- **记忆提取**:事件作为"这段时间兰兰在镜头里看到的"搭便车进入下一次提取调用(`useMemoryExtraction`),用 `analyzedObservationsAt` 游标记录分析到哪、成功后才前移;只有事件没有新消息时不单独发起调用。

**级别**:照片 5 > 人(出现/离开)4 > 物体 3 > 表情 2 > 切换摄像头 1(`observationLog.ts` 的 `levelOf`)。

- **过期**:被动事件在被提取进记忆之后 30 分钟删除(`SHORT_TERM_MS`,还没被提取的不删),`observationStore` 每 60 秒清理一次;照片保留 7 天(`RETENTION_MS`),但只有最近 30 分钟的进提示词。
- **会话上限**:一个会话最多 60 条;满了以后,新事件的级别比已有的"已分析过"的最低级别条目高时,顶掉那一条(同级别顶最早的),否则丢弃新事件(`addEventDecision`)。
- **进提示词**:本会话 30 分钟内的条目按级别、再按时间从新到旧取前 10 条(`MAX_PROMPT_OBSERVATIONS`)。

### 调试叠加层

`SHOW_TEST_COMPONENTS=true`(调试模式)下,`PerceptionCamera` 的相机小窗上叠加 `PerceptionOverlay`:画人脸框(跟踪编号、脸编号、表情)和物体框,点一下小窗放大或缩小(拖动仍然移动窗口)。正常模式什么都不画。

### 相关文件

| 文件 | 职责 |
|------|------|
| `capabilities/perception/usePerceptionFrames.ts` | 帧输出:人脸跟踪 + 物体检测 |
| `capabilities/perception/usePerception.ts` | 把帧交给 reducer、接收帧上认人结果、派发事件和用户情绪 |
| `capabilities/perception/trackReducer.ts` | 人的纯 reducer(跟踪、认人绑定、出现/离开、每人表情) |
| `capabilities/perception/objectReducer.ts` | 物体的纯 reducer(去抖出现/不见) |
| `capabilities/perception/emotionStabilizer.ts` | 表情去抖 |
| `capabilities/perception/frameMath.ts` | 帧坐标转换、检测结果解析 |
| `capabilities/prompt/frameBlock.ts`、`turnFrame.ts` | `# 当前画面` 提示块(取代旧的 `sceneBlock.ts`) |
| `capabilities/perception/eventText.ts` | 事件的文字描述 |
| `capabilities/perception/overlayMath.ts` | 调试叠加层的坐标计算 |
| `components/vision/PerceptionCamera.tsx` | 相机窗口(帧输出、拍照输出、点击放大) |
| `components/vision/PerceptionOverlay.tsx` | 调试叠加层 |

### 重要:必须使用 Development Build

人脸检测(MLKit)和 tflite 都是自定义原生模块,**无法在 Expo Go 中运行**:

- **云端构建(推荐)**:`eas build --profile development --platform ios`
- **本地构建**:`npx expo prebuild && npx expo run:ios`

构建完成后使用 `npx expo start --clear --dev-client` 启动。vision-camera 5 没有 Expo config 插件,相机和麦克风权限说明直接写在 `app.config.ts` 的 `ios.infoPlist` 中。

关键依赖:react-native-vision-camera ^5、react-native-vision-camera-face-detector ^2、react-native-fast-tflite、react-native-nitro-modules / react-native-nitro-image(版本见 package.json)。

### 实现注意点

1. **不手写 Frame Processor**:人脸检测用 face-detector 的 `useFaceDetector`,和物体检测放在同一个 `useFrameOutput` 回调里。
2. **拍照**:照片在用户让她看、介绍人物、或需要为头像裁脸时,用 `usePhotoOutput()` 的 `capturePhoto` 拍。裁脸的照片只在手机上用,不发给 Claude;认人本身不再拍照;用户要求的照片保留系统快门声。用户要求的照片和静音裁脸照片经同一个闸门(`captureGate.ts`):用户的照片在等或在拍时,还没开始的静音照片放弃;静音照片已在拍时,用户的照片等它拍完再拍。超时放弃后才到的临时照片文件会删掉。`saveToTemporaryFileAsync()` 得到路径,用完必须 `photo.dispose()`。静态人脸检测前必须先把照片转正(重新编码),否则检测不到脸。
3. **权限**:`VisionCamera.requestCameraPermission()` 返回 boolean,已授权值是 `'authorized'`。

### 常见问题

**"Requiring unknown module 1338"**:未在 Development Build 中运行,或 Metro 没有使用 `--dev-client`。

**检测不到情绪**:光线不足、人脸偏小、偏头超过 25°,或闭着眼(难过不采信)。调试模式日志每秒打一行 `emotion #id ...`,有 7 类分数、判定结果和 MLKit 的笑/睁眼/偏头,可以据此调门槛。

**性能掉帧、发热**:调高 `OBJECT_INTERVAL_MS`(2500),必要时调高 `FACE_INTERVAL_MS` 或 `minFaceSize`。

---

## 三、视觉时刻:Claude 什么时候看到照片

设计见 `docs/superpowers/specs/2026-12-02-visual-moments-design.md` 和 `2026-12-05-perception-fusion-design.md`。**Claude 只在用户让她看的时候才看到照片**;平时看到的一切(人、表情、物体)都是手机本地算出来、以文字进入提示词的。

### 什么时候拍照

| 触发 | 条件 |
|------|------|
| 你让我看 (`keyword`) | 用户问"这是什么""我手里拿的是啥""你看得到吗"等(`objectPhrases.ts`:固定短语 + 句式匹配),前后置摄像头都可以 |
| 她想看看 (`asked`) | 她判断回答需要看画面,自己调用 `look_at_camera` 工具(见下文) |
| 介绍人物 (`introduce`) | 用户介绍一个人时拍的照片,**只用来存头像**,不发给 Claude |
| 裁脸(存头像) | 需要存头像的脸(主用户自动补拍、初次见面)在帧上裁不出清楚的脸时才拍一张,先按方向转正(相机文件是横的加方向标记,找脸的检测器不看这个标记)再找脸,**只在手机上用,不发给 Claude**,不进观察记录。认人本身不拍照 |

`flip`、`occlusion`、`back-camera-utterance` 三种触发已移除(翻转摄像头现在只记一条 `camera-flipped` 事件);这些值只留在类型里,为了读旧版本存下的记录。后台的"一句话观察"也已移除。

镜头里有用户以外的人时,是人的照片(且用户没明确让她看东西)只把认人结果的文字发给 Claude、不发照片(`photoRoute.ts`),详见 `docs/MEMORY_SYSTEM.md`。常量在 `capabilities/vision/moments/momentsConfig.ts`。

### 照片怎样进入对话

用户说完话后,`takeForUtterance` 为这句话取一张照片,附在这一回合的最后一条用户消息里(Claude 图片内容块)。只有这一回合带图,历史消息只保留文字。等第一句回复时播放简短的"小对话"填空。

### look 工具(她自己决定要不要看)

设计见 `docs/superpowers/specs/2026-12-03-look-tool-design.md`。`look_at_camera` 现在是助手工具之一(`capabilities/assistant/lookAssistantTool.ts`),每个请求都带全部工具定义,不再用 `tool_choice` 关掉 look。这一轮能不能看由"当前画面"那段告诉她;不能看时她还是调用了,工具返回 `is_error`"现在看不了画面",不拍照。能看的条件(`shouldOfferLookTool`):相机在运行、这一回合没带照片、感知画面是新的(有最近一帧)、且画面里的人不挡住它:画面里只有一张脸(不管认没认出)时提供;两张以上且有不是用户的人时不提供。前后置摄像头都提供。工具定义每轮一样是为了不打掉提示词缓存。画面里有两张以上的脸时,问"镜头里有谁"靠本地认人回答,不需要照片;"刚才见过"但现在不在画面里的人不影响提供;画面里有确定认出的人时,look 拍到的照片旁边会加一句"画面里的人手机已经认出来了:Tracy(妻子)……直接用称呼"(`lookPeopleNote`),免得她把认出的人当成照片里的陌生人去描述长相;画面过期时不知道现在有谁,所以也不提供。

什么时候看(`LOOK_RULES`):问画面里的人或东西现在什么样(穿什么、拿着什么、发型、好不好看、"这个怎么样")时一定先看,之前看到的、聊过的都不算数,刚看过也重新看;问是谁、表情或心情、和画面无关的事、普通聊天时不看(是谁和表情由认人块回答);说了"我看看"就必须调用。工具说明是"只在回答需要知道画面现在什么样时使用"。

她调用工具时,一次回答跨多次流式请求(助手工具循环,最多 5 轮工具,最后一轮 `tool_choice: none`):调用前的话(如"我看看~")先进 TTS;App 以 `asked` 拍照(超时 3 秒),照片放进 `tool_result` 发下一次请求。拍照失败时 `tool_result` 标 `is_error`,她会说没看清。聊天记录只存说出来的文字。

回复里可以带隐藏标签 `<observation>`(她看到了什么)和 `<mentioned>o1,o3</mentioned>`(提到了哪些过去的记录),和 `<action>` 一样从字幕和语音里剥掉(`utils/parseVRMAction.ts`)。

### 观察记录

- 会话的事件和照片观察放进系统提示的 `# 最近的变化`:只取 30 分钟内的,按级别(照片 5 > 人 4 > 物体 3 > 表情 2 > 切换摄像头 1)再按新旧取 10 条,按时间从早到晚排,带"已提过/还没提过"。
- 被动事件在被提取进记忆之后 30 分钟自动删除(`SHORT_TERM_MS`,每分钟检查一次;还没提取的不删);会话事件满 60 条时,新事件可以顶掉已分析过的、级别更低的最早一条,否则丢弃新事件。
- 会话在 App 进后台或 30 分钟无活动后结束。
- 记录存在 MMKV(`observation-storage`),照片存在 `Documents/observations/`(高 768px,JPEG 0.7),7 天后自动删除(只有照片;事件在提取进记忆后 30 分钟)。
- 设置菜单"观察记录"是时间线页面,按会话分组显示事件、照片、观察和当时的对话,可以单条或全部删除。

旧的场景理解和物体识别数据(MMKV `scene-understanding-storage`、`object-recognition-storage`)在启动时清除。

### 相关文件

| 文件 | 职责 |
|------|------|
| `capabilities/vision/moments/useVisualMoments.ts` | 执行副作用:拍照、存储、事件记录、为话语选照片 |
| `capabilities/vision/moments/pickMoment.ts` | 话语与照片的匹配、补拍判断 |
| `capabilities/vision/moments/observationLog.ts` | 会话、编号、事件记录、提示词格式、过期判断 |
| `capabilities/vision/moments/visionPrompt.ts` | 带图回合和 `# 最近的变化` 的系统提示文案 |
| `capabilities/vision/moments/lookTool.ts` | look 何时能用、照片旁的认人说明 |
| `capabilities/assistant/lookAssistantTool.ts` | look 工具定义和执行(拍照、失败返回) |
| `capabilities/vision/moments/photoStorage.ts` | 照片缩放、保存、读取、删除 |
| `store/observationStore.ts` | 观察记录持久化 |
| `hooks/useAIConversationFlow.ts` | 一个对话回合:选照片 → 发送 → 记录 |
| `screens/ObservationTimelineScreen.tsx` | 观察记录时间线 |
