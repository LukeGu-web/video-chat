# AI 系统

**状态**: ✅ 已实现
**最后更新**: 2026-12-01

---

## 一、AI 能力感知系统

AI（兰兰）需要知道自己具备哪些能力，才能在对话中自然地提及"我看到你…"、"我能看见你周围的环境"等。本系统通过在系统提示中声明能力，让 AI 完全了解自身的视觉、情绪检测、动作表达等功能。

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

`generateCapabilityPrompt()` 在系统提示中添加两段说明：

**视觉能力说明**：

- 通过摄像头和面部识别实时观察用户表情
- 能感知 5 种情绪（开心/悲伤/惊讶/生气/中性）
- 通过场景理解识别用户所处环境及物品
- 被问"你能看见我吗"时应自信回答"可以"
- 可主动提及观察到的情绪变化和环境细节

**动作能力说明**：

- 拥有 VRM 3D 虚拟形象，可播放预设动作和 VRMA 动画
- 情绪变化时自动触发对应动作
- 让交流更生动而不只是文字

### 能力查询接口

`src/constants/ai.ts` 导出三个工具函数：

- `getAICapabilities()` — 返回所有 10 项能力列表
- `hasCapability(id)` — 检查特定能力是否可用
- `getCapabilityStatus()` — 返回状态对象（`canSeeUser`、`canDetectEmotion`、`canUnderstandScene` 等）

### 相关文件

| 文件 | 职责 |
|------|------|
| `constants/ai.ts` | 能力声明、提示词生成、状态查询 |
| `hooks/useChatAI.ts` | 将能力提示词注入系统消息 |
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
- **没有画面时**:`camera === null` 时当前画面块只写"现在看不到画面。"、话里的情绪和回答长度;不写看/兜底说明。例外:这一回合拍了照片(发给 Claude 或只留在手机上)就算有画面,摄像头取当前位置,人和照片说明照常写。照片发给 Claude 时始终写图片规则。
- **LOOK_RULES**:说明何时调用 `look_at_camera`(问画面现在什么样时先看一眼;问是谁、表情、与画面无关的事不调用);是谁和表情看上面"画面里的人"。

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

### 相关文件

| 文件 | 职责 |
|------|------|
| `hooks/ai/buildAIContext.ts` | 取数据、组装四块系统提示和聊天窗口 |
| `capabilities/prompt/` | 四个块的纯函数、`buildSystemBlocks`、`selectChatWindow`、`promptConfig` |
| `hooks/useChatAI.ts` | 添加 `anthropic-beta` 请求头，集成缓存追踪 |
| `utils/cacheMetrics.ts` | 缓存命中率、成本节省统计 |
