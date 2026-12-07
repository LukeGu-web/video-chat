# 记忆系统

**状态**: ✅ 已完整实现（Tasks 1-7 全部完成）
**最后更新**: 2026-12-05(感知模块;认人,设计见 `docs/superpowers/specs/2026-12-04-face-recognition-design.md`;人物记忆见 `2026-12-03-person-memory-design.md`)

---

## 一、四层记忆架构

### 背景与设计动机

核心问题不只是"AI 不记得你"，而是**用户与 LanLan 之间没有共同生活感**。真正的友谊之所以自然，是因为对方记得你说过的话、会主动提起往事、有持续跟进的话题线。

识别出的五个痛点：

| # | 痛点 | 根因 |
| --- | --- | --- |
| 1 | 每次对话从零开始 | 没有跨 session 持久化 |
| 2 | 回复感觉公式化 | 人格提示词没有用户上下文锚定 |
| 3 | 从不主动提起过去 | 没有记忆注入 |
| 4 | 用户不知道聊什么 | 没有基于共同历史的话题种子 |
| 5 | 对话节奏不自然 | （由人格提示词调优单独处理）|

### 四层架构

**Layer 1 — 人物资料（主要使用者 + 相关的人）**

- 存储：SQLite（`people`、`person_notes`、`person_photos` 表），代码在 `capabilities/people/`
- 主要使用者（id 固定为 `me`）字段：称呼、性别、年龄、生日、所在城市、职业、婚姻状况、喜欢的、不喜欢的；外加笔记和头像
- 相关的人（每人一条）字段：称呼、别名、关系、性别、年龄、职业；外加笔记和头像
- 每个字段记来源（AI 记的 / 你改的）和状态（正常 / 不想说）。用户改过或标了不想说的字段，AI 不再改；清空后 AI 可以重新学到
- 头像：每人最多 5 张，存 `Documents/people/<personId>/`，同时存整张照片和每张清楚的脸部小图，不过期，不发给 Claude。介绍人物时（"这是我妹妹""小雨来了"）以视觉时刻 `introduce` 拍照，提取时挂到对应的人；主要使用者在前置摄像头、正好一张清楚的脸时顺手拍（每天最多存 1 张、试 3 次）。人物详情页也可以"＋ 从相册添加"（一次一张，系统的方形裁剪界面里缩放、拖动框住头像），同样要检测到清楚的脸，主要使用者只收单人照
- 旧的 `UserProfile`（姓名、职业、标签）首次启动时迁移到 `me`；`UserProfile` 只剩典型活跃时段和语言

**Layer 2 — 用户偏好（UserPreferences）**

- 存储：MMKV（JSON）
- 更新频率：较慢（从行为中逐步校准）
- 注入：每次对话都注入
- 包含：是否想要建议（`wantsAdvice`）、是否喜欢幽默、回复长度偏好、敏感话题、正式程度

**Layer 3 — 对话摘要（episodes）**

- 存储：SQLite（`episodes` 表）
- 更新频率：每次提取触发后写入
- 注入：最近 5 条（长期记忆块）
- 这段对话没有值得记的内容时不存
- 每条记录：时间戳、摘要（≤100 字）、话题列表、用户情绪、关键事件、用户最后一句话（`last_words` 用于 session 连续性）

**Layer 4 — 知识事实（facts）**

- 存储：SQLite（`facts` 表）
- 更新频率：实时提取（对话中提到即写入）
- 注入：高重要度事实（最多 20 条）
- 只记事情（事件、计划、观点）；和人有关的长期信息记在 Layer 1，不再写 `person` 类 fact
- 每条记录：创建/更新时间、分类（person/preference/goal/event/opinion）、实体、内容、标签、重要度（high/normal）、过期时间（`expires_at`，处理时效性事实）

### 提取管道

**触发策略**

| 触发器 | 时机 | 作用 |
| --- | --- | --- |
| 过期前提取 | 未分析的消息 ≥ 9 条，或最早一条已满 25 分钟 | 消息快要滑出 30 分钟/10 条的聊天窗口前先提取，不丢信息（`shouldExtractBeforeExpiry`，`EXTRACT_BEFORE_WINDOW` / `EXTRACT_BEFORE_EXPIRY_MS`）|
| 5 分钟沉默 | 长时间停顿 | 自然断点 |
| App 进入后台 | 用户关闭/切换 App | 写入 pending flag 到 MMKV |
| App 启动时检查 | 后台后的下次启动 | 处理上次未完成的 pending extraction |

iOS App 进入后台时只有约 30 秒执行时间，异步 API 调用会被系统杀死。解决方案：后台时**只写 MMKV**（毫秒级），下次启动时再处理。

**已分析到哪**：MMKV 里保存最后分析过的消息（id + 时间戳）。每次只读这之后的消息（最多 60 条），写入全部成功后才前移，失败下次重试；重启 App 不会重新分析旧对话。

**镜头里的被动事件**:感知模块记下的"出现/离开/表情变化/物体出现/不见了/翻转摄像头"事件(观察记录里的 e 编号)搭便车进入提取提示词的"这段时间兰兰在镜头里看到的"一节,不单独发起调用;`analyzedObservationsAt`(MMKV)记录事件分析到哪,写入成功后才前移。

**提取模型**：使用 Claude Haiku（快速且廉价）。提示词里带上两张人物表的当前内容（含字段状态、别名、最近笔记），带照片的消息标出 `photo=<momentId>`。返回改动清单 `ops`（`set_field` / `add_person` / `add_alias` / `add_note` / `attach_photo`）加可选的 `episode`、`facts`、`preferences`；没有重要信息就返回空。

改动清单由纯函数 `applyMemoryOps` 合并：用户改过和不想说的字段不覆盖；新建人物的称呼和已有人物的称呼或别名相同就并入（两边关系不同时则新建）；重复笔记跳过；同一批里用临时 id 引用新建的人。

### 注入管道

**Token 预算**

| 内容 | Token 估算 |
| --- | --- |
| 用户档案 + 偏好 | ~100 tokens |
| 最近 5 条 episode 摘要 | ~400 tokens |
| 高重要度 facts（最多 20 条）| ~200 tokens |
| **合计** | **~700 tokens** |

**提示词里的位置**：内存块放在系统提示块 2 `# 长期记忆`（缓存点在其末尾），RAG 的"## 以前聊过的相关内容"紧跟其后但不缓存，不再拼进背景故事。短期记忆（块 3 `# 短期记忆`，不缓存）装"刚才见过的人"、"最近的变化"（观察记录）和"你还不知道的事"（顺口追问），只含这次聊天最近 30 分钟（`SHORT_TERM_MS`）；聊天窗口同样是最近 30 分钟、最多 10 条。长期记忆和当前画面不一致时以当前画面为准。设计见 `docs/superpowers/specs/2026-12-07-prompt-restructure-design.md`。

**内存块结构**：长期记忆块里的内存块依次为：`# 关于用户`（主要使用者的字段和最近笔记）、`# 用户身边的人`（最近 7 天提到或更新过的人，最多 15 个）、`# 不要问`（标了不想说的字段）、典型活跃时间、User preferences、Recent memory（最近 5 条 episode）、Important facts。人物表变化时内存块重新生成。

**字段即时更新**：`<profile>` 标签的规则写在固定的块 1（缓存）里。用户这句话里明确说出了表格字段的信息（如"我叫 Luke"），兰兰在回复最后写 `<profile>me.name=Luke; me.likes+=猫</profile>`（不读出来）；其他人用 `[id].字段`，id 见"用户身边的人"里的方括号。回复结束后 App 把标签转成改动，经 `applyMemoryOps` 的同一套保护规则立刻写表（`profileTag.ts`、`peopleStore.applyAiOps`）。介绍新的人时写 `new.name=老婆; new.relation=妻子`（没说名字用叫法），当场新建；这句带了照片时，照片里的人标 `.photo=1`，只有正好标了一个人（不是用户本人）才把这一回合的照片挂给他。称呼重名但关系不同时新建而不并入；一张照片只挂给一个人。漏记的由后台提取补上。设计见 `docs/superpowers/specs/2026-12-04-profile-tag-design.md`。

**顺口追问**：距上次追问满 10 个用户回合时，这一回合的短期记忆块（不缓存）"你还不知道的事"一节列出主要使用者和最近的人还空着的字段，让她只在话题相关时顺口问一句、一次最多一个。问了就在回复里写隐藏标签 `<asked>me.occupation</asked>`（不读出来）。同一字段问 2 次没答案，7 天内不再列。状态存在 MMKV（`people-storage`）。

**人物页面**：设置菜单“人物”。列表页（我在最上，其他人按更新时间）和详情页（照片长按删除；点字段可修改、清空、标不想说；点称呼可删除别名；笔记增删；⋯ 菜单删除这个人或合并到另一个人）。

**对话连续性指令**：人格提示词末尾追加——用户发简单打招呼时，LanLan 自然提起一件她记得的事（最近的担忧、即将到来的事件、之前提到的细节）。每次只提一件，不堆砌。

**话题种子（Topic Seeds）**：`useTopicSeeds` 在每次 session 开始时从记忆中生成 2-3 个话题钩子，供主动对话系统在沉默时使用——3 天内即将过期的高重要度 facts、1 天前情绪低落的 episode（跟进关怀）、最新 episode 的 keyEvents。话题种子不直接发送给用户，而是供 LanLan 在对话有停顿时自然引出。

### 认人

设计见 `docs/superpowers/specs/2026-12-04-face-recognition-design.md`。全部在手机上算,脸不发给 Claude。

- **特征**:MobileFaceNet(`assets/models/mobilefacenet.tflite`,react-native-fast-tflite)。MLKit 找脸,按 roll 转正、方形裁剪、缩到 112×112,输出 192 维向量(归一化后点积即相似度)。侧脸(|yaw|>25°)和太小的脸不算。
- **图库**:每张头像里每张脸的特征存在 SQLite `face_embeddings`(按模型版本),头像增删后自动同步,删掉的头像连特征一起删。合照里的脸按分数归属,分不清的不归任何人。
- **分档**:最高分 ≥ 0.42 且比第二名高 0.10 为"认出";≥ 0.30 为"像但不确定";否则是陌生人。前置画面里最像"我"的那张脸当成用户本人,不进提示。
- **什么时候认**:由感知模块的跟踪器(`capabilities/perception/trackReducer.ts`)请求,不再看脸数变化:一张脸稳定约 1 秒后请求认人,没认出最多再试一次(两次至少隔 2 秒);前后置摄像头都一样。前置画面里只有一张脸时它就是用户本人。每次请求拍一张认人照片,这张照片不进观察记录、不发给 Claude;带照片的回合发送前也认一次(最多等 300ms)。认出的人出现、离开、换表情会作为被动事件记进观察记录(见 `docs/EMOTION_VISION.md`)。
- **照片发不发**:Claude 只在用户让她看("这是什么"等短语或 `look_at_camera` 工具)时才收到照片,介绍人物拍的照片只用来存头像、不发给 Claude。简单的认人在手机上完成,复杂的识别和明确的指令才交给 Claude,两边不会给出矛盾的结论(`photoRoute.ts`)。照片里有用户以外的人时只发认人结果的文字、不发照片;以下情况照发:没认出别人、认人没在等待时间内完成、用户明确让她看东西("这是什么"等,和视觉时刻用同一套短语)。画面里只有一张脸(不管认没认出)时照常提供 `look_at_camera`;两张以上且有不是用户的人时这一回合不提供。
- **怎么说**:下一回合系统提示的"当前画面"块里有"画面里的人"(编号 f1、f2…):认出的可以叫称呼,不确定的可以试探地问,陌生人可以问一句是谁;提过就写 `<seen>编号</seen>`,这次聊天不再主动提(列表里标"已经提过");"现在就在画面里"的人不受"已经提过"限制:用户这句话拍到的照片里的人,以及感知模块判断此刻还在画面里的人(`capabilities/perception/presentPeople.ts`)。现在不在画面里的人列在短期记忆的"刚才见过的人"一段(写"刚才"或"N 分钟前"在画面里,不说他们现在在画面里;从最后在画面里、或被聊到(称呼或别名至少两个字,`mentions.ts`)算起保留 30 分钟,聊到会续 30 分钟),编号和 `<seen>`、`.face=` 规则照旧,用户仍可按编号纠正。照片留在手机上(这一回合拍了照片也算有画面),或画面里有认出的人时,提示说明"已经在手机上认出来了",问到这些人时不会再让她说"没看清"。前置认人照片先按方向转正再找脸。认出的人现在在画面里(跟踪器看得到;离开了就不打)、双方安静 5 秒,她用模板打一次招呼(走主动对话的路径,主动对话关掉时不打)。
- **记下来**:用户说出某个编号是谁时,她在 `<profile>` 里写 `[p3].face=f2` 或 `new.face=f3`,那张脸存为这个人的头像(代替整张照片)。认出的人(且头像不到 5 张、和已有头像不太像)每次聊天自动存一张,详情页带"自动"标记;后来被纠正成别人时,自动存的那张会删掉。
- 会话里的陌生人特征只在内存里,聊天结束就丢掉。

### 已知限制

- 记忆以对话语言存储，不做跨语言检索
- 人物资料可在“人物”页面查看和修正；episodes 和 facts 仍没有编辑界面
- 语音识别不区分说话人，客人说的话可能被记到主要使用者身上
- 认人模型 MobileFaceNet 的训练数据授权未核实,上架 App Store 前要换成授权清楚的模型
- 长得像的家人(母女、兄弟)还没有实测数据,可能互相认错
- 所有数据本地存储，暂无静态加密

### 实现文件

| 文件 | 职责 |
| --- | --- |
| `src/types/memory.ts` | 全部类型定义 |
| `src/store/memoryDatabase.ts` | SQLite 操作（episodes + facts）|
| `src/store/memoryStore.ts` | MMKV 操作（preferences、已分析到哪、pending 标记）|
| `src/capabilities/people/` | 人物资料：类型、合并规则、提取提示词与解析、头像、追问、提示词块 |
| `src/store/peopleStore.ts` | 人物状态、用户编辑、合并、删除 |
| `src/screens/PeopleScreen.tsx`、`PersonDetailScreen.tsx` | 人物页面 |
| `src/hooks/useMemoryExtraction.ts` | Claude Haiku 提取 + 写入逻辑 |
| `src/hooks/useMemoryTriggers.ts` | 四种触发器管理 |
| `src/hooks/ai/buildMemoryContext.ts` | 组装内存块字符串 |
| `src/hooks/ai/useTopicSeeds.ts` | 话题种子生成 |
| `src/capabilities/people/recognition/` | 认人:特征、图库同步、分档、会话状态、提示词块、`face=` 解析、`useFaceRecognition` |
| `src/capabilities/perception/` | 感知模块:跟踪器请求认人、被动事件、画面里的人(`presentPeople.ts`) |
| `App.tsx` | mount 时调用 `loadFromStorage()` hydrate MMKV |

---

## 二、RAG 检索增强生成系统

**状态**: ✅ 已实现（Phase 1/2/3 全部完成）

当用户提到过去发生的事情时（"你还记得昨天那本书吗？"），AI 能从历史记录中检索相关信息，而不是只凭当前上下文作答。

### 检索数据源

| 数据源 | 存储位置 | 容量 |
|--------|---------|------|
| 聊天记录 | `chatStore`（MMKV 持久化）| 无限制 |
| 物体识别记录 | `objectRecognitionStore`（MMKV）| 最多 50 条 |
| 场景理解记录 | `sceneStore`（MMKV）| 最多 3 条 |

### 处理流程

1. **查询分析（queryAnalyzer）**：分析用户输入，提取时间信息（"昨天"/"上次"）、关键词、查询意图（回忆/确认/追问）、实体类型（书/物品/场景）。

2. **多源检索（multiSourceRetriever）**：并行搜索三个数据源，按时间窗口过滤。检索触发条件：查询包含时间引用，或涉及过去提到的物品/场景。

3. **相关性排序（relevanceScoring）**：综合评分（时间相关度越近越高、关键词匹配度、实体类型匹配、上下文相关性）。

4. **上下文构建（contextBuilder）**：将检索结果格式化为自然语言上下文字符串，注入 AI 系统提示，控制 token 预算。

5. **对话摘要（conversationSummarizer，Phase 3）**：对话历史较长时，自动生成摘要注入上下文，而不是直接截断，避免重要信息因超出上下文窗口而丢失。

### 其他组件

- **用户反馈系统（Phase 3）**：通过隐式信号（用户是否纠正 AI 的回答）收集反馈，逐步改进检索质量。
- **性能监控**：`performanceMonitor.ts` 记录每次 RAG 调用的耗时、检索命中率、上下文长度等指标。

### 集成方式

RAG 只检索当前聊天窗口(最近 30 分钟)之前的消息(窗口里的已在聊天历史里,包括当前问题),并跳过她描述过画面的回复(`ChatMessage.sawPicture`;旧消息按前一条用户消息有 `momentId`、内容含"画面"或以"我看看"开头判断),见 `retrievalFilter.ts`。

RAG 在 `useChatAI.ts` 中集成：每条用户消息发送前，先执行 RAG 检索，将结果拼入系统提示，再发起 Claude API 调用。未触发检索时（`isRetrievalTriggered: false`），直接跳过，不增加延迟。

### 相关文件

| 文件 | 职责 |
|------|------|
| `capabilities/retrieval/ragPipeline.ts` | 主管道，整合所有模块 |
| `capabilities/retrieval/queryAnalyzer.ts` | 查询意图分析 |
| `capabilities/retrieval/multiSourceRetriever.ts` | 多源并行检索 |
| `capabilities/retrieval/relevanceScoring.ts` | 相关性评分 |
| `capabilities/retrieval/contextBuilder.ts` | 上下文构建 |
| `capabilities/retrieval/conversationSummarizer.ts` | 对话摘要 |
| `capabilities/retrieval/userFeedback.ts` | 用户反馈 |
| `capabilities/retrieval/performanceMonitor.ts` | 性能监控 |
