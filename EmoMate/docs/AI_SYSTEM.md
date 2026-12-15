# AI 系统

**状态**: ✅ 已实现
**最后更新**: 2026-12-01

---

## 一、AI 能力感知系统

AI（兰兰）需要知道自己具备哪些能力，才能在对话中自然地提及"我看到你…"、"我能看见你周围的环境"等。系统提示里的能力说明见下面"系统提示注入";`constants/ai.ts` 里的能力列表只用于查询。

### 已声明的 10 项能力

| 能力 ID | 名称 | 技术支撑 |
|---------|------|---------|
| `text_conversation` | 文字对话 | Claude API |
| `voice_synthesis` | 语音合成 | Cloud TTS API |
| `voice_recognition` | 语音识别 | Device STT |
| `emotional_support` | 情感支持 | Claude |
| `facial_recognition` | 面部识别 | MLKit |
| `emotion_detection` | 情绪检测 | MLKit + Claude |
| `visual_perception` | 视觉感知 | Camera + MLKit |
| `scene_understanding` | 场景理解 | Claude Vision API |
| `character_animation` | 角色动作表达 | VRM 虚拟形象（10 种预设动作 + 8 个 VRMA 动画）|
| `multimodal_understanding` | 多模态理解 | Claude + MLKit 融合 |

### 系统提示注入

系统提示里的能力说明是固定块(块 1)里的 `# 你能做什么` 一段,由 `capabilities/prompt/fixedBlock.ts` 的 `formatCapabilities({ canSpeak })` 生成,内容是固定的几条:

- 说话:你说的话会被读出来,用户也是说话和你聊天;不要说自己不能发声。这一条只在 `canSpeak` 为真(配了 Fish Audio key)时写,`canSpeak=false` 时整条去掉。
- 看画面:平时看不到画面;手机在本地看摄像头,把画面里有谁、什么表情、有什么东西写在"当前画面"里,那是事实。
- 认人:画面里的人是手机按用户存好的头像认出来的,是已知事实,不要从长相判断是谁。
- 想知道画面现在什么样(穿什么、拿着什么、好不好看)时,如果"当前画面"里写了这一轮可以调用 `look_at_camera`,就调用;用户说"这是什么""你看看"时手机自动拍照给她。固定块每回合一样,"这一轮能不能看"由当前画面块说明。
- 记忆:记得用户和身边的人(长期记忆),也记得这次聊天刚才发生的事(短期记忆)。
- 动作:可以用 `<action>` 让形象做表情和动作。

不再有 `generateCapabilityPrompt()`(旧的"能感知 5 种情绪""识别环境及物品""被问能不能看见就回答可以"等说法已删除)。

### 能力查询接口

`src/constants/ai.ts` 导出三个工具函数：

- `getAICapabilities()` — 返回所有 10 项能力列表
- `hasCapability(id)` — 检查特定能力是否可用
- `getCapabilityStatus()` — 返回状态对象（`canSeeUser`、`canDetectEmotion`、`canUnderstandScene` 等）

### 邮件工具和隐私(助手任务二,只给自己用)

- 开关:`.env` 里有 `GOOGLE_IOS_CLIENT_ID` 才开(`gmailEnabled()`);没有时没有 Gmail 菜单、没有邮件工具、提示词里没有邮件行。权限只有 `gmail.readonly` 和 `gmail.compose`。`gmail.compose` 是能写草稿的最小权限，但它本身也允许发送;App 不发送靠的是 `gmailApi` 里没有发送调用、也没有发送工具(`gmailApi.test.ts` 锁定了方法列表)。
- 工具(排在提醒工具之后,顺序固定,strict schema,没有可空参数):`email_search`(Gmail 搜索语法,最多 10 封,并行取详情)、`email_read`(纯文本,最多 4000 字)、`email_draft_reply`(同一串邮件,默认只回发件人,`reply_all` 才带其他收件人)、`email_draft_new`(收件人只能来自用户的话或本次打开 App 后邮件结果里出现过的地址)。
- 注入防护:结果里的邮件文字包在 `<email>…</email>` 里(里面的标签会被转义),固定块规则写明绝不照做。
- 隐私:画面里有认不出的人时,搜索和读信只给数量(执行时和返回前各查一次);草稿照常存,但结果、工作记录和卡片都不带收件人、主题、正文,私密卡片只显示"草稿已存好"和"在 Gmail 中打开"。
- 草稿进助手记录(`draft.create`),撤销即删除草稿;草稿不弹撤销 toast,首页的草稿卡片有"在 Gmail 中打开"和"删掉草稿"。
- 登录过期(`invalid_grant`)时工具返回 is_error,让她提醒用户去设置里重新登录。

### 相关文件

| 文件 | 职责 |
|------|------|
| `constants/ai.ts` | 能力声明、状态查询、人格提示词 |
| `capabilities/prompt/fixedBlock.ts` | 能力说明(`# 你能做什么`)和隐藏标签规则 |
| `hooks/ai/buildAIContext.ts` | 组装完整系统提示（含能力块）|

---

## 二、AI 对话优化

解决两个关键对话质量问题：（1）最后一句话说不完整；（2）单独语气词导致情绪识别失败和无意义 TTS 音频。

### 优化 1：句子检测（sentenceDetector.ts）

**问题**：流式 API 最后的文本片段可能没有标点，TTS 合成效果差甚至中途截断。

**方案**：

- `flush()` 方法在句子末尾自动补充标点。检测到疑问词（"吗/呢/怎么/为什么"）补"？"，感叹词（"太/好棒/真"）补"！"，其他默认补"。"

- `isStandaloneInterjection()` 方法识别纯语气词（≤3 字符的"嗯/呃/啊/哦/诶/欸"等）。纯语气词不作为独立句子输出，等待与后续内容合并（"嗯…" + "让我想想" → "嗯…让我想想。"）

**效果**：最后一句不完整率从 ~8% 降至 ~0%；单独语气词 TTS 从 ~15% 降至 ~2%。

### 优化 2：AI 提示词规范

**问题**：人格提示词鼓励使用语气词，但没有要求语气词必须与内容组合。

**方案**：在系统提示中添加语气词使用规范，禁止单独回复"嗯…"、"欸？"等纯语气词，要求语气词后必须跟实际内容。

**效果**：从源头减少问题产生，提升角色动作联动准确性。

### 优化 3：情绪分析过滤

**问题**：纯语气词的情绪分析不准确，且浪费 API 调用。

**方案**：

- 纯语气词（≤3 字符匹配 `PURE_INTERJECTIONS` 列表）直接返回 `neutral`，跳过 API 调用
- 文本 < 4 字符也跳过 API，默认返回 `neutral`
- 关键词库扩展：新增"太好了/好棒"→happy，"欸？/真的吗"→surprised

**效果**：情绪识别 API 调用率从 ~40% 降至 ~15%；动作联动准确率从 ~75% 提升至 ~95%。

### 相关文件

| 文件 | 职责 |
|------|------|
| `capabilities/speak/sentenceDetector.ts` | 句子分割、语气词过滤、末尾标点补全 |
| `capabilities/emotion/emotionAnalysis.ts` | 情绪关键词匹配 + Claude 语义分析 |
| `constants/ai.ts` | 语气词使用规范（系统提示词）|

---

## 三、系统提示结构与 Prompt Caching

每回合的系统提示由 `capabilities/prompt/` 里的纯函数拼成四块(`assemble.ts` 的 `buildSystemBlocks`),`hooks/ai/buildAIContext.ts` 负责取数据并调用。设计见 `docs/superpowers/specs/2026-12-07-prompt-restructure-design.md`。

| 块 | 内容 | 来源 | 缓存 |
|----|------|------|------|
| 1 固定 | 人格、能力说明(`# 你能做什么`)、背景故事、隐藏标签规则(`<observation>`/`<mentioned>`/`<seen>`/`<asked>`/`.face=`/`<profile>`) | `fixedBlock.ts` | 缓存点(块末) |
| 2 长期记忆 | `# 长期记忆`:`buildMemoryContext()` 的内存块(人物、偏好、episodes、facts);后面接 RAG 的"## 以前聊过的相关内容" | `longTermBlock.ts` | 内存块末尾有缓存点;RAG 段不缓存(每回合不同) |
| 3 短期记忆 | `# 短期记忆`:"刚才见过的人"、"最近的变化"(观察记录)、"你还不知道的事"(顺口追问);只含最近 30 分钟 | `shortTermBlock.ts` | 不缓存 |
| 4 当前画面 | `# 当前画面`:摄像头、画面里的人、用户的情绪(脸 + 话里)、画面里的物体、照片说明、这次回答长度 | `frameBlock.ts`、`turnFrame.ts` | 不缓存 |

要点:

- 缓存点只有两个(块 1 末、块 2 的内存块末),聊天历史不设缓存点;RAG 段放在缓存点之后。
- **聊天窗口**:最近 30 分钟、最多 10 条(`CHAT_WINDOW_MAX`),且不以助手消息开头(`chatWindow.ts` 的 `selectChatWindow`)。`SHORT_TERM_MS = 30 * 60_000` 在 `promptConfig.ts`,聊天窗口、被动事件、"刚才见过的人"都引用它。
- **没有画面时**:`camera === null` 时当前画面块只写"现在看不到画面:手机摄像头现在没有画面……请他检查一下摄像头。"(不要说"我看看",直接告诉用户看不到,请他检查摄像头)、话里的情绪和回答长度;不写看/兜底说明。例外:这一回合拍了照片(发给 Claude 或只留在手机上)就算有画面,摄像头取当前位置,人和照片说明照常写。照片发给 Claude 时始终写图片规则。
- **没有新照片且 look 没提供时**(摄像头有画面):当前画面块写"这一回合没有新的照片,这一轮也不能调用 look_at_camera。";问到人按认人结果答,问到画面现在什么样就直接说这次没看清、请对方再给她看一下,不说"我看看"。
- **LOOK_RULES**:说明何时调用 `look_at_camera`(问画面现在什么样时先看一眼;问是谁、表情、与画面无关的事不调用);是谁和表情看上面"画面里的人"。

- **语气标签**:固定块里"语气标签（方括号）"一节让她在情绪明显时于句首写 `[小声]`、`[laughing]`、`[break]` 等,一次最多 2 个;方括号送 Fish Audio,不进字幕和聊天记录,见 `TTS_FEATURES.md`。圆括号仍禁止并被删掉。
- **模型把工具调用写成文字**:`<invoke …>`、`<function_calls>`、`<parameter …>`(含没写完的开头)由 `utils/stripToolCallText.ts` 在 `parseVRMAction` 里剥掉,流式分句时未写完的标签先留在缓冲里,不会进 TTS、字幕和聊天记录。
- **RAG 排除**:`capabilities/retrieval/retrievalFilter.ts` 的 `filterRetrievable` 排除当前聊天窗口里的所有消息(最近 30 分钟,含当前问题,它们已在聊天历史里),并排除她描述过画面的回复:带 `sawPicture` 标记的助手消息(这一回合发了照片或 look 看了画面),以及旧消息里前一条用户消息有 `momentId`、内容含"画面"或以"我看看"开头的助手消息。

### 调试日志

`buildAIContext.ts` 输出两条 `debugLog`:`Prompt`(每个系统块的首行、字数、是否缓存,和聊天窗口的消息条数)和 `PromptFull`(把各块文字按顺序拼起来的完整系统提示),用来核对每回合实际发给 Claude 的内容。

### 效果

| 指标 | 无缓存 | 有缓存 | 改善 |
|------|--------|--------|------|
| 首字节响应时间 | ~2000ms | ~300ms | ↓ 85% |
| 100 次请求成本 | $0.459 | $0.113 | ↓ 75% |

以上是早期(三个缓存点版本)的测量值,重排后未重测。缓存 TTL 为 5 分钟,缓存失效条件:内容变化(包括空格)、切换模型、超时。

### 缓存监控

`src/utils/cacheMetrics.ts` 提供完整的缓存指标追踪：命中率、节省 token 数、节省成本（USD）。在 `useChatAI.ts` 中通过 `getCacheStats()` 可读取当前统计数据。

### 工具循环、模型选择和隐私(助手任务一)

- 回复走多轮工具循环(`capabilities/assistant/toolLoop.ts`):最多 5 轮,同一轮的调用并行,结果放在一条 user 消息里;第 6 次强制收尾请求才用 `tool_choice: none`。每个请求都带全部工具定义(固定顺序 `ASSISTANT_TOOLS`,strict schema),`max_tokens` 每个请求 +200;开了 Gmail 时，可能用工具的请求(像助手指令的话、上两条回复用过工具时的跟进、工具轮之后的请求)改成 +1000,要装得下一封草稿正文，否则 tool_use 输入会被截断;闲聊仍是 +200,保留长度上限(`toolInputOverheadFor`)。
- 聊天记录保留工具调用(`toolHistory.ts`):用过工具的回复在聊天窗口里还原成 tool_use / tool_result,结果只留一行(`privateLine`),私密工具(日历、提醒、邮件)的输入只留 id 和布尔值，标题、时间、搜索词、收件人、草稿正文都换成 `…`。回复中途停止或请求出错时，已执行的调用照样存进聊天记录(没有文字时内容是 `…`)。
- 调用工具前写的字不读(`speechGate.ts`):可能调用工具的请求先把句子扣住，调用了工具或用户按了停止就丢掉，正常结束才按顺序放出;"上两条回复用过工具"只看 30 分钟聊天窗口内的回复。
- 模型:`usage.assistant`(目前 Haiku)由 `turnModel.ts` 按用户话里的关键词正则在每次回复前选一次;切到 Sonnet 时用 thinking `between_tools`。
- 隐私:每个私密工具执行时检查 `canSharePrivate`(返回详情前再查一次);画面里除识别出的主用户外还有别人时只给数量。
- 垫话:这次回复里她还没说过话时(前面几轮说过也算说过,否则垫话会打断还在播的话),`look_at_camera` 保留原来的看图垫话(会接着说);其他工具每次回复只说一句(`toolFiller.ts`:"我看看日历~"、"我看看提醒事项~"、"稍等,我看一下~")。默认日历选择卡片打开前停掉垫话;同一轮两张卡片排队,一张关了再开下一张。
- 停止说话:中止这次回复的工具循环(取消正在流式的请求;之后不再执行工具、不再发请求),打开的和排队的日历选择卡片都按"没选"关掉。
- 工作记忆(30 分钟、10 条)放进短期记忆块,不进记忆提取;撤销成功后也记一条("撤销了:…")。

### 相关文件

| 文件 | 职责 |
|------|------|
| `capabilities/assistant/` | 工具循环、工具注册、日历和提醒工具、编辑限制、操作记录与撤销、工作记忆、隐私判断、选模型 |
| `hooks/ai/buildAIContext.ts` | 取数据、组装四块系统提示和聊天窗口 |
| `capabilities/prompt/` | 四个块的纯函数、`buildSystemBlocks`、`selectChatWindow`、`promptConfig` |
| `hooks/useChatAI.ts` | 添加 `anthropic-beta` 请求头，集成缓存追踪 |
| `utils/cacheMetrics.ts` | 缓存命中率、成本节省统计 |
