# 视觉时刻设计(第一期:展示给她看)

**状态**: 设计待批准(尚未写计划,不可实现)
**日期**: 2026-12-02
**分支**: `feat/visual-moments`(从 `feat/continuous-listening` 385a023 开出,因为依赖"说完她接话"的半双工语音)

## 背景与动机

目标只有一个:和兰兰聊天更像和真人视频。

现状的视觉系统一直在拍(每 30 秒一张)、用 JPEG 文件大小判断画面是否变化、场景缓存不断累积,每轮把同样的场景和固定的"对话建议"塞进提示词。结果是:不知道哪一刻有用、性能负担、内容混乱;关键词太宽(含"这个""那个")导致很多句子先同步等一次图片识别再回答;关键词触发的场景分析结果因为闭包读到旧值,要到下一轮才生效;物体识别给模型的是一份说明书式 JSON(价格、ISBN、置信度)。

用户描述的真实使用方式:平时画面里主要是自己的脸或一个固定场景。想给她看东西时,会把东西拿到镜头前,或翻转摄像头,而且一般**边做动作边说话**(时差在 1 秒内)。真人会发现这个变化,**等用户说完再接话**,把话题接到这个东西或景象上。之前看到过但没聊的东西,后面聊到相关的或出现类似的,真人也会主动提起。

本设计分两期。第一期(本文)解决"展示给她看";第二期(表情察觉与关心)另写设计,见文末。

## 目标

1. 取消定时拍照。只在"视觉时刻"拍照:翻转到后置摄像头、前置画面里脸突然消失(东西挡在镜头前)、后置摄像头开着时每次说话、关键词后备。
2. 视觉时刻本身不让她开口。用户说完一句话,如果这句话和一个视觉时刻在时间上挨着,就把那张照片**直接放进这一轮对话**,由聊天模型自己看图、自己接话。普通聊天不调用任何图片识别。
3. 看过的东西记成一句话"观察",进入本次聊天的观察记录。用户没提的视觉时刻也在后台记一句观察。观察记录每轮给她,她可以在相关时自然提起,同一观察最多主动提一次。
4. 提供面向普通用户的"观察时间线"页面,替换现在的"视觉记录"页面,可以对照照片、她的观察和她的回答,判断她说得对不对。用户可以删除单条或全部。
5. 删除旧的场景识别与物体识别流水线(定时拍照、每秒刷新的场景计时器、文件大小比较、场景缓存、过宽的场景关键词、物体识别 JSON)。

## 非目标

- 表情察觉、低落时关心、去掉头像模仿表情、去掉文字情绪关键词:第二期。
- 回复速度优化(缩图之外的进一步优化,如先播一句再等图):后续单独做,但本期不能让带图的回合明显变慢于现在的物体识别。
- 观察进入长期记忆(四层记忆系统):本期观察只在一次聊天内有效。
- 主动聊天(沉默 1/2/3 分钟)使用观察记录:现在主动聊天用的是预设话题(`selectProactiveTopic`),不经过模型,留到第二期一起处理。
- 手机上的通用物体检测或像素级画面比对。

## 反目标(技术上能跑但算失败)

- 平时聊天每句都带图或都调用图片识别,让回复变慢。
- 同一个观察她反复提,或者每轮都说"你在学习呀"。
- 她回答时用的是旧画面,和用户正在展示的东西对不上。
- 她念参数(价格、型号、置信度),而不是像朋友那样接话。
- 用户在时间线里看不到某句回答对应的照片,无法判断对错。
- 照片无限累积占满存储。

## 现状(代码事实)

- `EmotionDetector`:VisionCamera v5,输出为人脸检测(MLKit)和拍照(`usePhotoOutput`),`frameCaptureInterval` 定时拍照,`captureNowRef` 可即时拍一张。翻转摄像头由 `useCamera().switchCamera` 完成,应用内可直接知道当前是前置还是后置。
- `useFaceDetection`:每帧回调 `faces`,目前只取第一张脸算情绪。
- `useSceneUnderstanding`(816 行)、`sceneTimer`、`sceneCache`、`imageComparison`、`sceneAnalysis`、`useInitialSceneDetection`、`useAppStateSceneTimer`、`useSceneUnderstandingMonitor`、`sceneStore`、`buildScenePrompt`:旧场景流水线。
- `useObjectRecognition` + `objectRecognitionStore`(MMKV,最多 50 条,存整张 base64)+ `claudeVision.recognizeObjectWithClaude`:旧物体识别。
- `useAIConversationFlow.startConversation`:先做物体/场景关键词处理,再 `sendMessage`;识别期间用 `createRecognitionSmallTalkManager` 说过渡语。
- `useChatAI.sendMessage`:用户消息内容是字符串,`buildAIContext` 把最近 10 条消息作为字符串内容发给 Claude。聊天模型是 `claude-haiku-5-5`(`ai-model-config.json`),支持图片输入。
- `useContinuousListening`:半双工监听,`TRANSCRIPT_UPDATED` 可得到用户开口的时间,`SESSION_ENDED` 是说完的时间。debug 模式用手动按钮。
- 设置菜单(`Header`)有"视觉记录"入口,进入 `SceneHistoryScreen`(场景 / 物体识别两个标签)。
- 依赖里已有 `expo-file-system`、`expo-image-manipulator`。

## 选定方案

考虑过三种:
- **方案 1(选定):** 新建"视觉时刻"模块,替换旧场景/物体流水线。唯一能真正解决"拍太多、内容混乱"的做法,代价是改动大、要删旧代码。
- 方案 2:在旧系统上打补丁(加事件触发、修 bug)。改动小,但定时拍照和缓存的复杂度都还在,只能缓解。
- 方案 3:新旧并存,旧系统只给 debug 用。风险低,但两套代码一起维护,迟早还要清理。

照片怎么交给模型也考虑过两种,选定**照片直接放进这一轮对话**(一次请求,语气自然),而不是保留"先识别成文字再给聊天模型"的两步。

## 设计

### 1. 视觉时刻(`capabilities/vision/moments/`)

纯逻辑状态机 `visualMomentReducer(state, event) → { state, effects }`,和 `listeningMachine` 同样的写法,可单测。

输入事件:
- `CAMERA_FLIPPED { position, now }`
- `FACES_UPDATED { faceCount, now }`(只在"有脸/无脸"切换时由 hook 派发,不是每帧)
- `PHOTO_TAKEN { momentId, uri, now }`
- `TIMER_FIRED { timer, now }`

产生的视觉时刻类型(`trigger`):
- `flip`:翻转到后置。画面稳定约 1 秒后拍一张。
- `occlusion`:前置时,脸持续出现至少 3 秒后突然消失,且消失持续约 1 秒,拍一张。脸再次出现不产生时刻。是东西挡着还是人走开了,手机不判断:照片只有在用户说话时才发出去,由模型自己看(看到空墙就不提),误判代价很小。
- `back-camera-utterance`:后置开着时,每次用户说完都现拍一张(后置模式本身就表示"在给你看")。
- `keyword`:后备。用户说了明确的识别短语(收窄后的 `detectObjectKeywords` 列表,去掉 `this is`、`that is` 这类过宽项)而附近没有视觉时刻,就现拍一张。

冷却:同一类型的时刻 5 秒内只产生一次。

### 2. 附图决策

纯函数 `pickMomentForUtterance(moments, utteranceStartAt, utteranceEndAt) → moment | null`:
- 取时间落在 `[开口前 3 秒, 说完]` 内、最新的那个已拍好照片的时刻。
- 后置模式与关键词的情况在说完时现拍。
- 一个时刻只能附给一句话。

开口时间来自 `useContinuousListening`(第一个非空 transcript 的时间);debug 手动模式用按下按钮的时间。

### 3. 带图的对话回合

- `sendMessage` 接受可选的 `image { uri, momentId }`。这一轮请求里,用户消息的内容变成"图片 + 文字"两块;历史中的旧消息仍是纯文字,不重复发旧图。
- 发送前把照片缩到长边 768px 左右、JPEG 质量 0.7(`expo-image-manipulator`)。
- 系统提示词加一段看图规则(替换旧的"视觉能力使用指南"与物体识别 JSON 段):像朋友瞄一眼那样接话,挑一个具体细节或问一句,不念参数,看不清就直说,和话题无关的画面可以不提。
- 回复结束后,让模型在回复末尾附一个隐藏标签 `<observation>一句话观察</observation>`,由现有的标签解析流程剥离(不进 TTS 和字幕),写入观察记录。这样不用为观察多发一次请求。
- 带图的回合沿用现有的过渡语(`createRecognitionSmallTalkManager`,"让我看看~"),避免冷场。

### 4. 无人提及的时刻:后台观察

一个视觉时刻拍好照片后,如果 8 秒内没有被任何一句话用掉,就在后台用 `vision` 模型(Haiku)生成一句观察写入记录,不影响对话。每次聊天最多 20 次后台观察,防止误触发刷接口。

### 5. 观察记录(本次聊天)

- 存储:`observationStore`(zustand,不用 immer,和 `listeningStore` 一样),字段 `id, sessionId, momentId, trigger, text, createdAt, mentioned`。
- 一次聊天的边界:应用切到后台,或 30 分钟没有对话,就开新的 `sessionId`。旧 session 的观察不再进提示词,但保留在时间线里。
- 每轮把本次聊天的观察(最多最近 10 条)作为一个不缓存的系统提示块给她,格式如"14:02 你给我看了一个蓝色马克杯,上面有猫的图案(还没提过)"。规则:和当前话题相关、或看到类似东西时可以自然提起;已提过的不再主动提;不相关就不提。
- "是否提过":她回复里的 `<observation-mentioned id="..."/>` 标签,或该观察来自用户主动展示的回合(当轮已经聊过),都标记为已提。

### 6. 观察时间线页面(正常功能)

- 替换"视觉记录"页面,菜单名改为"观察记录"。
- 按时间倒序,按聊天分组。每条:时间、触发原因(翻转 / 挡镜头 / 后置说话 / 关键词)、照片缩略图(点开看大图)、她的观察;如果这张照片随对话发出,附上用户那句话和她的回答。
- 可删除单条、删除全部。页面顶部说明:照片只存在这台手机上;发给兰兰看的照片会发送到 Claude。
- 保存期限 7 天,启动时清理过期条目和照片文件。
- 照片以文件形式存在 `FileSystem.documentDirectory/observations/`(缩图后的版本),记录里只存路径,不再把 base64 存进 MMKV。

### 7. 删除与迁移

- 删除:`useSceneUnderstanding` 及其 `sceneTimer`、`sceneCache`、`sceneAnalysis`、`imageComparison`、`sceneKeywords`(`detectObjectKeywords` 收窄后移入新模块)、`buildScenePrompt`、`useInitialSceneDetection`、`useAppStateSceneTimer`、`useSceneUnderstandingMonitor`、`sceneStore`、`useObjectRecognition`、`objectRecognitionStore`、`claudeVision` 的物体/场景识别函数、`buildConversationContext` 里的物体/场景部分、`SceneHistoryScreen` 与相关卡片组件、`EmotionDetector` 的定时拍照。
- 旧数据:启动时删除旧场景缓存与物体识别记录的 MMKV 数据,不迁移。
- 背景场景(`useBackgroundSceneManager`)不依赖旧场景识别,保留不动。
- RAG(`multiSourceRetriever`)目前从场景缓存和物体识别记录检索。本期去掉这两个来源,只保留对话来源;本次聊天的观察已经直接在提示词里,跨聊天检索观察属于"进入长期记忆",不在本期。
- debug 模式的"识别物品"按钮保留,改为:现拍一张,以 `keyword` 时刻、问题"这是什么?"走新的带图回合。"对话"按钮不变。

### 8. 测试

纯逻辑写单测(jest-expo):`visualMomentReducer`(各类时刻、冷却、遮挡与走开的计时)、`pickMomentForUtterance`(窗口边界、一个时刻只用一次)、观察记录的 session 切分与提示词格式、`<observation>` 标签解析、保留期清理的选择逻辑、收窄后的关键词。UI 不写测试。

### 9. 真机验证(合并前必须)

- 边举东西边说话,她接的是这个东西;不说话举东西,时间线里出现后台观察。
- 翻转到后置说话,她接的是后置画面;一直后置连续说几句,每句都是当前画面。
- 普通聊天(画面只有脸)不带图,回复速度不比现在慢。
- 之前看过没聊的东西,后面聊到相关话题,她提了一次且只提一次。
- 时间线能对照照片、观察、回答;删除单条/全部有效;7 天清理有效。
- 遮挡判定的 3 秒/1 秒阈值在真机上调。
- 原来"说两句就闪退"的问题是否还在(相机输出变少后可能消失,需要确认)。

## 留给实现者的决定

- 稳定 1 秒、遮挡 3 秒/1 秒、窗口 3 秒、后台等待 8 秒、冷却 5 秒、缩图尺寸:都是初值,放在一个 `momentsConfig.ts` 里,真机调。
- `<observation>` 标签的具体格式与解析位置,沿用 `parseVRMAction` 的剥离方式。
- 时间线页面的视觉样式。

## 第二期预告(另写设计)

- 头像不再模仿用户表情,表情和动作只由她自己的回复决定。
- 手机上做低落初筛(持续不笑、低头、半闭眼),命中后后台拍一张脸让模型判断,结果写进同一份观察记录(触发原因"表情")。冷却 10 分钟,一次聊天同样的关心最多一次。
- 她在用户下次开口时顺带关心;用户一直不说话时,由主动聊天用这条观察开口。
- 去掉文字情绪关键词与三套对不上的情绪标签。
