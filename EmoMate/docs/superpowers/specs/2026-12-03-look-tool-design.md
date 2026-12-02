# 让兰兰自己决定要不要看摄像头(look 工具)设计

日期:2026-12-03
前置:`2026-12-02-visual-moments-design.md`(视觉时刻,已实现,分支 `feat/visual-moments`)

## 为什么

前置摄像头时,一句话带不带照片现在只看两件事:东西挡住了脸,或者话命中 `objectPhrases.ts` 的句式。句式表再扩也是猜,"好看吗""你觉得怎么样"这类要结合上下文才知道是不是在让她看的话,表永远覆盖不全。目标:由懂上下文的兰兰自己判断这句话要不要看画面,像真人一样"我看看"再回答。

## 目标 / 非目标 / 反目标

- 目标:句式表没命中、但回答需要看画面时,她能主动看一眼再回答。
- 目标:不需要看的回合,速度和现在一样。
- 非目标:不改后置摄像头(后置说话本来每句都带图),不改翻转、遮挡触发。
- 反目标:她频繁要看、每句都去看;为了看而让普通对话变慢;"我看看"之后长时间没声音。

## 方案对比

| 方案 | 做法 | 取舍 |
|------|------|------|
| **A 工具调用(选定)** | 对话请求带一个 `look_at_camera` 工具,她需要时调用,App 拍照交回,她接着回答 | 判断用完整上下文;只在需要看的回合多一次往返(约 0.5–1 秒);`useChatAI` 要支持工具调用 |
| B 小模型预判 | 每句先用 Haiku 判断要不要看 | 每句都多等 300–500ms,和提速方向相反 |
| C 本地物体检测 | MLKit 检测镜头前有非人脸物体 | 要新原生模块和重新打包;只知道"有东西",不知道"想让她看",误判多 |

用户选 A,并保留句式表作为快速通道。

## 设计

### 什么时候提供工具

所有用户说话触发的回合,请求里都带同一份 `look_at_camera` 定义。原因:提示词缓存的前缀是"工具定义 → 系统提示",工具时有时无会让两种回合互相打掉缓存。是否允许调用用 `tool_choice` 控制:只有同时满足下面三条才设为 `auto`,否则设为 `none`:
1. 前置摄像头,相机在运行(`captureNowRef` 有值);
2. 这一回合还没有附带照片(没选中视觉时刻、句式表没命中);
3. 是用户说话触发的回合(主动搭话、记忆提取等其他请求不带工具定义)。

后置摄像头、已带图的回合、句式表命中的回合都设为 `none`,走现在的流程。

已确认(Claude API 提示词缓存文档的失效层级表):增删工具定义会使工具、系统提示、消息三层缓存全部失效;改变 `tool_choice` 或附带图片只使消息层失效,工具和系统提示层保留。本项目的缓存点在系统提示块上,所以按回合切换 `tool_choice` 不影响缓存。`tool_choice: none` 在 Haiku 5.5 上可用(新模型只禁止强制的 `any`/`tool`);`tool_result` 可以包含图片块。

### 一次回合的流程

1. 第一次请求带工具定义,`tool_choice` 按上面的条件取 `auto` 或 `none`。
2. 她不调用工具:和现在完全一样,流式说完。
3. 她调用工具:
   - 调用前说的文字(如"我看看~")照常分句、进 TTS 念出来;
   - 收到 `tool_use` 后立即拍照(复用现有拍照、缩放、存储;超时 3 秒);
   - 调用前没说任何话时,启动现有的填空小对话,第一句回答出来时停止;
   - 第二次请求:原消息 + 她的 assistant 内容(文字 + `tool_use`)+ 一条 user 消息,内含 `tool_result`(照片 + 一段固定文字,沿用 `IMAGE_RULES` 的看图规则与 `<observation>` 说明);
   - 第二次请求带同一份工具定义,`tool_choice: { type: 'none' }`,一回合最多看一次。
4. 拍照失败:`tool_result` 标 `is_error`,文字为"这次没拍到画面",她会说没看清。

聊天记录只存说出来的文字(调用前的话 + 回答),不存工具块和照片。

### 提示词

系统提示的视觉说明里加一段(只在 `tool_choice` 为 `auto` 的回合出现,放在不缓存的视觉上下文块里):

> 你可以调用 look_at_camera 看一眼用户摄像头现在的画面。只有当回答这句话需要看到用户正在给你看的东西时才调用(比如用户问"好看吗""这个怎么样",而你们在聊他手里或身上的东西)。普通聊天不要调用。调用前可以先自然地说一句,比如"我看看~"。

工具定义:
```json
{
  "name": "look_at_camera",
  "description": "看一眼用户前置摄像头现在的画面。只在回答需要看到用户正在展示的东西时使用。",
  "input_schema": { "type": "object", "properties": {} }
}
```

### 观察记录

工具拍的照片是一个新的视觉时刻,触发类型新增 `'asked'`(时间线显示"她想看看"),拍下即标为已用,不再后台观察。回复里的 `<observation>`、`<mentioned>` 按现有方式记录到这条。

### 计时

`[VisionTiming]` 增加一行:工具调用出现的时间、照片就绪的时间、第二次请求的第一句时间,都从说完算起。

## 代码改动(给实现者)

- `capabilities/vision/moments/lookTool.ts`(新,纯逻辑,要测试):
  - `LOOK_TOOL` 定义与提示词文案;
  - `shouldOfferLookTool({ position, hasImage, cameraReady }): boolean`;
  - `buildLookFollowUpMessages(messages, assistantContent, toolUseId, photo | null)`:拼第二次请求的消息。
- SSE 解析(纯逻辑,要测试):在 `sentenceDetector.ts` 旁新增一个能识别 `content_block_start`(`tool_use`)、`input_json_delta`、`message_delta.stop_reason` 的解析函数;现有 `parseSSEChunk` 只取文字,保持不变。
- `useChatAI`:`ChatAIConfig` 增加 `look?: { offer: boolean; capture: () => Promise<AttachedMoment | null>; onLookStart?: () => void }`;`callClaudeAPIStreaming` 在 `stop_reason === 'tool_use'` 时拍照并发第二次请求,两次的文字合起来作为回复;`SendMessageResult` 增加 `lookedMomentId: string | null`。
- `useVisualMoments`:新增 `captureForLook(): Promise<AttachedMoment | null>`(触发类型 `'asked'`,拍后标为已用)。
- `useAIConversationFlow`:没带图时按 `shouldOfferLookTool` 传 `look`;`onLookStart` 里设置 `setLooking(true)`,没有前置文字时启动填空;结果里有 `lookedMomentId` 就 `recordReply`。
- `types.ts` 的 `MomentTrigger` 加 `'asked'`;`ObservationCard` 的标签表加"她想看看"。
- 文档:`EMOTION_VISION.md` 第三节加工具触发说明。

## 留给实现者决定

- SSE 解析函数的具体形状(返回事件数组还是回调),只要能拿到文字、工具调用 id 和停止原因。
- 第一次请求的 `max_tokens` 不变;第二次请求沿用带图回合的 `visionTagOverhead`。

## 真机验证

1. 先聊新买的衣服,再拿着衣服问"好看吗":她先说一句,再看,回答针对衣服;时间线出现"她想看看"。
2. 普通聊天十句:她不调用工具,速度和现在一样。
3. "这是什么"仍走快速通道,不多一次往返。
4. 拍照失败(比如关掉相机权限):她说没看清,不卡住。
5. 记录 `[VisionTiming]`:工具回合比快速通道慢多少。

## 真机验证结果(2026-12-03)

按实现计划 Task 5 的清单:

| # | 项目 | 结果 |
|---|------|------|
| 1 | 拿着衣服问"好看吗":先说一句再看,回答针对衣服,时间线出现"她想看看" | 通过 |
| 2 | 普通聊天十句:不调用工具,速度不变 | 通过 |
| 3 | "这是什么"仍走快速通道 | 通过 |
| 4 | 后置摄像头说话:不调用工具,照旧带图 | 通过 |
| 5 | 拍照失败(相机被占用或关闭权限):说没看清,不卡住 | 暂缓 |
| 6 | 记录 `[VisionTiming]` 工具回合耗时 | 暂缓 |
| 7 | 连续回合 `cache_read_input_tokens` 不为 0 | 暂缓 |

5–7 暂缓:测试方法不明确,之后再补。
