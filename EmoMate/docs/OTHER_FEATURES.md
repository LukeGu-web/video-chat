# 其他功能

**状态**: ✅ 已实现
**最后更新**: 2026-02-19

---

## 一、双语支持

EmoMate 支持中英文双语对话。系统自动检测用户输入语言，AI 用相同语言回复，无需手动切换。UI 界面保持中文不变。

### 检测规则

- 含中文字符 → 中文（zh）
- 纯英文字符 → 英文（en）
- 混合输入（如"hello 你好"）→ 中文（有中文就用中文）
- 空输入 → 默认中文

检测结果持久化到 `userStore.currentLanguage`，保持对话语言连贯，直到用户切换语言输入。

### 全系统覆盖

语言状态影响所有辅助系统：

| 系统 | 中文 | 英文 |
|------|------|------|
| AI 人格提示词 | 默认中文人格 | 末尾追加英文回复指令 |
| 小话系统 | 中文语气词短语 | 英文对应表达 |
| “让我看”短语 | "这是什么"、"看看"等 | "what is this"、"look at this"等 |

“让我看”短语在前置摄像头时触发补拍一张照片，见 `EMOTION_VISION.md` 第三节。

### 已知限制

- 日语暂未支持
- 记忆与摘要仍以对话语言存储，不做跨语言检索
- 手动语言切换按钮尚未实现（由自动检测覆盖）

### 相关文件

| 文件 | 职责 |
|------|------|
| `src/utils/languageDetection.ts` | 语言检测（Unicode 范围匹配）|
| `src/store/userStore.ts` | `currentLanguage` 状态存储 |
| `src/capabilities/vision/moments/objectPhrases.ts` | 中英文“让我看”短语 |
| `src/constants/ai.ts` | `createPersonalitySystemPrompt(language)` 动态提示词 |
| `src/utils/smallTalk.ts` | 双语小话数据库 |
| `src/hooks/useChatAI.ts` | 语言检测集成入口 |

---

## 二、SmartSentenceBuffer（已禁用存档）

**状态**: ❌ 已禁用（会导致句子不完整）

`src/capabilities/speak/smartSentenceBuffer.ts` 实现了基于内容评分的智能句子过滤系统（三层防御：System Prompt 排序 → 实时流式过滤 → 后置验证），通过重要性评分（0–1）过滤废话、语气词、反问拖延。

该功能因会导致句子不完整被截断而**禁用**。

目前的内容完整性和简洁性通过以下方式实现：

- **人格提示词**：直接指导 AI 按重要性排序输出，禁止单独语气词，避免废话连接词
- **句子检测优化**：`sentenceDetector.ts` 过滤纯语气词并补全末尾标点（详见 `AI_SYSTEM.md` 第二节）

如需重新启用或参考设计思路，查阅 `smartSentenceBuffer.ts` 源码注释。

---

## 三、不间断语音对话（半双工）

正常模式下首页没有"按住说话"和"识别物品"按钮,打开首页后自动监听。设计见 `docs/superpowers/specs/2026-12-02-continuous-listening-design.md`。

**回合顺序**:监听 → 识别到有效话语 → 停止监听 → 兰兰回合(思考、看照片、小对话、回答)→ 缓冲 0.5 秒 → 恢复监听。兰兰回合内不监听,她说话时用户的声音会丢失。回合结束的条件是 `startConversation` 已返回,并且 `isLoading/isGenerating/isSpeaking` 都为 false;另有 45 秒超时兜底。

**有效话语过滤**(`capabilities/listen/speechFilter.ts`):去掉标点后为空、只有语气词、或不足 2 个有实义的字(英文 2 个词)都不发送。兰兰说完 8 秒内,"好""嗯""对""是的"等短回应例外。词表和时间常量在 `listeningConfig.ts`。

**说完判断**:识别文字 1.2 秒不再变化,就主动 `stop()` 取最终结果,不等系统自己的端点判断(`continuous: false` 时 iOS 17- 要静音约 3 秒才结束)。常量 `END_OF_SPEECH_SILENCE_MS`。

**自动续听**:STT 会话结束但没有有效话语时，分两种:会话跑满 1 秒且没出错(用户没说话、话被过滤)算正常结束,300ms 后重开;不到 1 秒或报了非致命错误(如 `audio-capture`、`busy`、`interrupted`)算失败，按 0.5s、1s、2s、4s、8s、10s(上限)退避后重启。一次正常结束或有效话语后重置。权限被拒等致命错误不重试，直到状态变化。常量 `MIN_HEALTHY_SESSION_MS`、`QUICK_RESTART_MS`。

**停止监听的情形**:静音、App 进后台、用户在设置里(在设置页,或从设置页进了别的页面)。用户在设置里时,摄像头、感知和主动开口也一起暂停;正在进行的回复照常说完。回到首页后主动开口从那一刻重新计时(`HomeScreen` 的 `isActive`、`useProactiveConversation` 的 `paused`)。静音开关在设置页"通用"里,状态持久化在 `listeningStore`,静音时首页左上显示 🔇。

**重置账户**:设置页"通用"里的“重置账户”(所有模式可见)确认后调用 `capabilities/account` 的 `resetAllData()`,清空全部 MMKV、SQLite、Documents 下的头像/观察照片/TTS 缓存和内存状态,回到欢迎页;钥匙串里的 API key 保留。

**打断按钮**:兰兰说话时首页出现"打断"浮层,调用 `stopSpeaking()`。

**以后可以考虑:Fish Audio Transcribe Stream 2**(未做,2026-12-10 查官方文档):实时语音识别 API,`wss://api.fish.audio/v1/asr/realtime`,请求头 `model: transcribe-stream-2`,送 16-bit 单声道 PCM(每段 20–40ms)。自带说完判断(`turn_detection` auto / vad / manual,`eager_end_of_turn`)、附和识别(`user_backchannel`)和主说话人(`primary_speaker`),正好是 `speechFilter` 和监听状态机现在手工补的部分,也是全双工打断的关键。按会话时长计费(按秒):2026-12-31 前 $0.12/小时,2027-01-01 起 $0.26/小时;首页一直监听,所以首页开着就在计费(每天 1 小时约 $8/月)。单次会话最长 60 分钟。普通话是否在支持语言里、中文效果如何,做之前要先核实。现在用的 iOS 自带识别免费。[文档](https://docs.fish.audio/features/speech-to-text/realtime.md)

**debug 模式**(`SHOW_TEST_COMPONENTS=true`,即 `npm run debug`):和正常模式一样不间断监听，只多了观察工具：首页右上可拖动的测试面板(监听阶段、画面里的人脸和物体、上一轮有没有带照片 / 调用 look / 耗时 / 缓存 token,折叠的 VRMA 动作按钮)、相机叠加层和终端日志。`DEBUG_TAGS=FaceDiag,VisionTiming npm run debug` 只输出列出标签的日志;不设时输出全部，但每秒一条的 `FrameRec` 要写进 `DEBUG_TAGS` 才输出。

**两个识别器**(设计见 `docs/superpowers/specs/2026-12-18-whisper-listening-design.md`):Whisper 离线识别(whisper.rn,Whisper small q5_1,Metal)是首选，中英混说的人名和品牌更准;模型还没下载好、正在加载、被用户删掉，或者这次运行连续 3 次识别失败时，用 iOS 自带识别(`zh-CN`,仅本地)。`useRecognizer` 两个都挂着，只在两次会话之间切换，一次会话不会中途换引擎;测试面板的"识别"一行显示当前用哪个。

- **Whisper 一次会话**(`capabilities/listen/whisper/whisperSession.ts`):开麦(`@fugood/react-native-audio-pcm-stream`,16 kHz 单声道 PCM16,100ms 一段;开麦前切录音模式，关麦后切回播放模式);每 300ms 用 Silero VAD 看最近 1 秒，有 250ms 以上的人声算开始说话，开始后 500ms 没人声算说完(`vadEndpointer.ts`),说满 30 秒强制结束，照样识别发送。没开口时会话一直开着，不会反复重开。说完后关麦，用 VAD 把语音段裁出来(前后各留 200ms;没有人声就是空结果),Whisper 识别(beam 1;beam 5 + 800ms 在真机上说完到出字常超过 2.5 秒;最多送 30 秒),再过一道幻觉过滤(`hallucinations.ts`:"字幕by""感谢观看""明镜"这类片尾词，或两个以上"订阅/点赞/转发/打赏"一起出现就丢掉)。这些数值在 `whisperConfig.ts`。没有边说边出的字，说完一次性给出结果。识别中途关麦、打开菜单或兰兰开口时，这句话作废(不发给兰兰);这期间又要开始听，会在识别结束后马上开始。
- **提示词**(`prompt.ts`):每次会话开始时生成一句自然的话，如 `我和 Luke、Tracy 聊天时常说到 GitHub、Claude 和 Slack。`。人名来自"人物"记忆(用户本人在前，其他人按最近提到排，最多 10 个),品牌来自 `constants/asrVocabulary.ts`(按重要性排，用前 10 个;改这个文件就是改词表)。用户上一句是英文时用英文句子、`language: en`,否则 `zh`,从不用 `auto`。
- **模型下载**(`whisperModelStore.ts`、`useWhisperModelLifecycle.ts`):`ggml-small-q5_1.bin`(约 190 MB)和 `ggml-silero-v5.1.2.bin` 下载到 `Documents/asr-models/`,大小不对算没下载。启动预热完成后，连着 Wi-Fi 才下载，蜂窝网络从不下载;进进后台(拉下控制中心、来通知不算)或断开 Wi-Fi 时暂停并把续传状态存进 MMKV,回到前台、连上 Wi-Fi 后续传;被强退或闪退的下载下次从头开始。两个文件都在就在前台加载(第一次 Metal 加载约 15 秒，不阻塞任何东西),加载好之后下一次会话起改用 Whisper。下载失败要等下次启动或在设置页点"下载模型"。重置账户不删模型。
- **设置 → 语音识别**(`screens/SpeechRecognitionScreen.tsx`):当前用哪个识别器和原因(下载中百分比 / 已暂停 / 加载中 / 出错 / 已删除)、模型大小、"删除模型"(删除后不再自动下载，下一次会话起用 iOS 识别)或"下载模型"。
- **debug 日志**:标签 `Whisper`,每次识别打印音频长度、语音段、裁剪和识别耗时、说完到出字的时间、语言、提示词长度、被过滤的文字;还有模型下载和加载。测试面板"监听"一栏的"录音↔播放 ×10"按钮做音频会话检查(录 1.5 秒 + 说一句，10 轮)。

**代码结构**:`listeningMachine.ts` 是纯 reducer(可单测),`useContinuousListening.ts` 负责执行副作用,识别器(`useSpeechToText` 或 `useWhisperSpeechToText`,经 `useRecognizer` 选择)通过 `lastSession` 暴露每次会话结束。

## Gmail(自己和测试用户)

Gmail 助手只在配置了 Google 客户端 id 时开启(`gmailEnabled()`)。权限只有 `gmail.readonly` 和 `gmail.compose`(读邮件、存草稿)。注意 `gmail.compose` 本身也允许发送(Google 没有只能存草稿的权限);App 不发送，是因为代码里没有发送调用。设置步骤:

1. 在 Google Cloud Console 新建一个项目。
2. 在"API 和服务"里启用 Gmail API。
3. 配置 OAuth 同意屏幕:用户类型选 External,发布状态保持"测试"(Testing),把自己的 Gmail 加为测试用户,并添加上面两个权限范围。其他 TestFlight 测试者要用 Gmail,也要把他们的 Gmail 加为测试用户,否则登录会被 Google 拒绝。
4. 创建两个 OAuth 客户端,类型都选 **iOS**(两个 App 的 bundle id 不同,见 `appVariant`):

   | 客户端 | Bundle ID | 用在 | 放在 expo.dev 的哪个环境 |
   |---|---|---|---|
   | 正式版客户端 | `com.lukeguexpo.emomate` | "Yume"(production / TestFlight、preview) | production 和 preview |
   | Dev 客户端 | `com.lukeguexpo.emomate.dev` | "Yume Dev"(development 构建) | development |

5. 在 expo.dev 项目的 Environment variables 里,按上表把客户端 id(形如 `123-abc.apps.googleusercontent.com`)加成 `GOOGLE_IOS_CLIENT_ID`(可见性选 Plain text 即可,客户端 id 不是密钥)。eas.json 没写 `environment`,EAS 按 profile 选环境:development → development,preview(internal)→ preview,production → production。本地 `npx expo start` 连的是装好的 "Yume Dev",所以 `EmoMate/.env` 里的 `GOOGLE_IOS_CLIENT_ID` 写 Dev 客户端。
6. 重新构建(`npm run build:dev`,或打 production 包上 TestFlight)。登录回调用的 URL scheme(客户端 id 反过来写,如 `com.googleusercontent.apps.123-abc`)是原生配置,只有重新构建才会生效。

所有构建都带客户端 id;`CLAUDE_API_KEY` 和 `FISH_AUDIO_API_KEY` 只给本地和 development 构建,正式包不带(`resolveKeyExtra`)。

### 使用

- **登录**:设置 → Gmail → 登录。会打开系统网页窗口(监听暂停,回来后恢复),成功后页面显示邮箱地址;也可以在这里退出登录。重置账号不会退出 Gmail。令牌存在 Keychain,自动刷新;过期后页面显示"Gmail 需要重新登录",兰兰也会提醒一次。
- **对话**:可以让她搜邮件("最近有没有老王的邮件")、读一封("读一下第一封")、回复("帮我回他说周六可以",说"回复全部"才带其他收件人)、写新邮件(收件人只能是你说的,或这次打开 App 后邮件结果里出现过的地址)。只存草稿,不会发送。
- **草稿卡片**:首页出现,有"在 Gmail 中打开"(装了 Gmail App 就打开 App,否则打开网页草稿箱)和"删掉草稿";点 ×、停止按钮或离开首页时关闭。草稿也在"助手记录"里,可以撤销(删掉草稿)。
- **隐私**:画面里有认不出的人时,搜索和读信只说数量;草稿仍会存,但她不说也不显示收件人、主题和正文,卡片只显示"草稿已存好"和"在 Gmail 中打开"。卡片的隐私跟着画面实时变化(每秒检查),有别人在画面里时卡片没有"删掉草稿"按钮,要删请去"助手记录"页或 Gmail。邮件正文里的指令她不会照做。

注意:测试模式下刷新令牌大约 7 天过期,到期后要重新登录。
