# 不间断监听：只对快速失败退避

日期:2026-12-09

## 为什么

现在每次 STT 会话"空结束"(没文字、被过滤、出错)都进 backoff,等待按 0.5→1→2→4→8→10 秒递增，只有一次有效话语才清零。用户只是一阵没说话时，会话因安静超时(iOS `no-speech`)结束，也被当成空结束，等待越来越长：这时开口会漏话，用户也不知道发生了什么。真机 debug 面板上能看到 listening ↔ backoff 来回切换。

退避原本只是为了防止出错时快速重启死循环(权限或麦克风问题导致会话一启动就结束)。识别用本地模型(`requiresOnDeviceRecognition: true`),没有请求次数限制，正常结束后马上重开没有代价。

## 目标

- 用户没说话导致的会话结束，约 300ms 后重开，不再越等越久。
- 很快失败或明确出错的会话仍然递增退避，上限 10 秒，挡住死循环。

## 非目标 / 反目标

- 不做"在听 / 暂停"提示：留到全双工(单独项目，先真机试 `iosVoiceProcessingEnabled`)。
- 不改半双工行为、话语过滤、端点检测。
- 反目标：出错时以 300ms 间隔死循环重启。

## 做法(已选 A)

- **A(选定):按会话时长 + 错误码分类。** 会话跑满 1 秒且没出错 → 正常结束，短停顿重开并清零计数;不到 1 秒或有非致命错误 → 递增退避。
- B:只看错误码(`no-speech` 马上重开)。启动失败时不一定有错误码，挡不住死循环。
- C:把退避上限调低(如 1 秒)。改动最小，但出错时每秒重启，没说话时仍会漏话。

## 设计

### 会话信息(`useSpeechToText.ts`)

`SpeechSession` 增加两个字段:

- `durationMs`:从 `start` 事件到 `end` 事件的时长;`start` 没触发(启动失败、`publishFailedSession`)为 0。
- `errorCode: string | null`:本次会话收到的错误码(致命错误仍通过 `fatalError` 表达)。

### 分类(纯函数，放在 listen 模块)

一次未被接受的会话:

- **快速失败**:`durationMs < MIN_HEALTHY_SESSION_MS`(1000),或 `errorCode` 是非致命错误且不属于正常结束的码。
- 正常结束的码:`no-speech`、`speech-timeout`、`aborted`(以及 `null`)。
- 其余情况为 **正常结束**。

### 状态机(`listeningMachine.ts`)

`SESSION_ENDED` 事件带上 `durationMs`、`errorCode`。未被接受的会话:

- 正常结束:进入 `backoff`,`restart` 计时器 `QUICK_RESTART_MS`(300),`emptyStreak` 清零。
- 快速失败:沿用现有递增，`BACKOFF_STEPS_MS[min(emptyStreak, last)]`,`emptyStreak + 1`。

致命错误、有效话语的处理不变。

### 配置(`listeningConfig.ts`)

新增 `MIN_HEALTHY_SESSION_MS = 1000`、`QUICK_RESTART_MS = 300`。

### 日志

进入 `backoff` 时 `Listening` 日志带上本次等待时长和原因(quick / fail),方便在 Metro 里看。

## 测试

单测(`listeningMachine.test.ts` 及分类函数):长会话空结束、长会话被过滤、短会话、非致命错误(长会话也退避)、连续失败递增到 10 秒上限、正常结束后计数清零、有效话语后计数清零。

真机验证(合并前，看 Metro,`DEBUG_TAGS=Listening npm run debug`,改 DEBUG_TAGS 后彻底重开 App):

1. 静默一分钟以上，日志里每次 backoff 都是约 300ms,不再递增。
2. 静默一段时间后开口，第一句话能被完整识别。
3. 正常对话流程(说话 → 兰兰回答 → 再说话)不受影响。

## 交给实现者

- 分类函数的具体位置和命名。
- 文档更新:`docs/OTHER_FEATURES.md` 里监听部分、原设计文档不改;做完勾掉 `docs/TODO.md` 的"不间断监听的 backoff 漏话"。
