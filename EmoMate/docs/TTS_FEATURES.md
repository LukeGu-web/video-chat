# TTS 语音合成系统

**状态**: ✅ 已实现
**架构版本**: v2.0（TTSQueue + 并行合成）

---

## 概述

EmoMate 的 TTS 系统实现了**并行合成 + 顺序播放**的流水线：AI 流式输出文本时，系统实时切割句子并立即发起合成，句子合成完成后按顺序依次播放，做到"说话不等待"的体验。

---

## 核心架构

文件位于 `src/capabilities/speak/`，分为四层：

**类型层**（`src/types/speak/`）：集中管理所有 TTS 相关的 TypeScript 类型，包含通用类型、Provider 接口、缓存接口、队列接口。

**Provider 层**：两个实现：

- `FishAudioProvider` — 主用，高质量网络 TTS
- `ExpoSpeechProvider` — 后备，设备本地 TTS

**缓存层**（`AudioCache`）：将合成结果缓存为本地音频文件，相同文本无需重复合成。

**队列层**（`TTSQueue`）：核心组件，管理并发合成和顺序播放。

---

## TTSQueue 工作原理

流程：AI 流式响应 → `sentenceDetector` 实时切句 → `TTSQueue.enqueue()` 入队 → 最多 2 个并发合成任务 → 音频文件就绪后顺序播放。

关键参数：

- 最多 2 个并发合成（避免触发 TTS API rate limit）
- 失败自动重试，最多 3 次，间隔 1 秒
- 支持 `cancel()`（用户打断时立即停止）
- 支持 `waitForCompletion()`（等待当前语音播放完毕）

---

## TTS Provider 配置

**服务**：Fish Audio（模型 `s3-pro`，在 `src/constants/ai-model-config.json` 的 `fishAudio.version`，通过请求头 `model` 发送；不带这个头时 API 默认用它最新的模型），其余配置在 `src/constants/ai.ts` 的 `FISH_AUDIO_CONFIG`。`latency` 用 `balanced`(s3-pro 的默认值;`normal` 要等第一段文字整段合成完才出声)。2026-04 从 ElevenLabs 迁移而来。

**语音**：兰兰使用 `FISH_AUDIO_CONFIG.voices.lanlan` 指定的参考音色，不要在代码里硬编码语音 ID。

**情绪感知参数**：根据检测到的情绪动态调整语音风格。每种情绪包含 `temperature`、`top_p`、语速（`prosody.speed`）和可选的文本前缀（`textPrefix`，如 `[excited]`）。`s3-pro` 由服务端决定采样，`temperature`、`top_p`、`repetition_penalty` 照常发送但不影响声音，实际起作用的是语速和文本前缀：

| 情绪 | temperature | top_p | 语速 | textPrefix |
|------|-------------|-------|------|-----------|
| gentle（默认） | 0.78 | 0.75 | 0.93 | 无 |
| happy | 0.85 | 0.8 | 1.0 | `[excited]` |
| caring | 0.7 | 0.7 | 0.88 | `[sad]` |
| shy | 0.72 | 0.72 | 0.9 | 无 |
| thinking | 0.68 | 0.7 | 0.95 | 无 |

具体数值以 `FISH_AUDIO_CONFIG.emotionalSettings` 为准。

---

## 语气标签（方括号）

兰兰可以在回复里写方括号语气标签（`[小声]`、`[laughing]`、停顿 `[break]` / `[long-break]`，中英文都行），Fish Audio S3 Pro 按它调整语气。提示词要求少用（大多数回复不用）。

- 每句分两份文字（`createReplyVoiceTags`，`capabilities/speak/ttsText.ts`）：带标签的送 Fish Audio；去掉标签的（`displayText`）用于字幕、嘴型和聊天记录。
- 一次回复最多 2 个标签（`VOICE_TAGS_PER_REPLY`），多的只删标签、文字照念；只有标签没有文字的一句，标签并到下一句开头；回复结尾剩下的标签丢掉；没闭合的 `[` 不断句，残片不念不显示。
- 这一句有她自己的标签时，不再加情绪前缀 `textPrefix`（`applyEmotionPrefix`）。
- 圆括号 `( )` `（ ）` 和 `【 】` 仍整段删掉（`stripActionDescriptions`，兜底模型的舞台说明习惯）。退回系统 TTS 时先去掉方括号。

## App 启动预热

`App.tsx` 在启动时执行 TTS 预热：向 TTS 服务发送一个极短的测试请求（"嗯"），预建立 HTTPS 连接并验证 API key，避免第一句话出现明显延迟。预热失败不影响 App 正常启动。

同时在启动时调用 `initializeTTSCache()` 确保本地缓存目录存在。

---

## 音频会话配置

启动时通过 `expo-audio` 的 `setAudioModeAsync` 配置：

- `playsInSilentMode: true` — 静音模式下仍可播放
- `allowsRecording: false` — 初始关闭录音以确保扬声器输出
- `shouldPlayInBackground: true` — 后台可继续播放
- `interruptionMode: 'duckOthers'` — 播放时压低其他音频
- `shouldRouteThroughEarpiece: false` — Android 使用扬声器而非听筒

## 播放

`FishAudioProvider.play` 每句播放前切到播放模式，然后用 expo-audio 原生播放(`providers/nativeAudioPlayer.ts`)。全 App 只有一个播放器：新的一句会打断正在播的(旧的那句报错),停止时静默结束。5 秒内没开始播算失败;结束事件没来时按时长 + 5 秒自动结束。

2026-04 到 2026-12 曾用隐藏 WebView + Web Audio GainNode 放大 3 倍。2026-12-19 真机对比(系统音量 50%):s3-pro 的原生播放不放大也够响,WebView 反而略小，于是去掉了 WebView(它和录音不能共存，还会因为 AudioContext `interrupted` 导致第一次回复无声)。以后如果需要放大,`offlineGain.ts` 能在播放前把 16-bit WAV 放大(硬削顶或限幅;Fish 的 wav 乘 3 只有约 0.3% 样本会削顶),需要请求 wav 格式(体积比 mp3 大很多，建议 24kHz)。

---

## SmartSentenceBuffer（已禁用）

`smartSentenceBuffer.ts` 实现了基于内容评分的智能句子过滤（三层防御：System Prompt 排序 → 实时过滤 → 最终验证），但因为会导致句子不完整而已被禁用。目前的内容完整性依靠人格提示词直接指导 AI 排序输出。

---

## 以后可以用的 Fish Audio 功能（未做，2026-12-10 查官方文档）

- **发音词典**：请求带 `pronunciation_dictionary`(最多 3 个，可直接内联 `{"items":[{"key","value"}]}`),中文用带声调数字的拼音(如 `zeng1`);或在文字里用 `<|phoneme_start|>gong1<|phoneme_end|>` 标单个字。音素规则不影响计费。用途：人物名字里的多音字读错时，在"人物"页给名字配读音，每次请求带上。[文档](https://docs.fish.audio/developer-guide/core-features/fine-grained-control/pronunciation-dictionaries.md)
- **带时间戳的合成(嘴型对齐)**:`POST /v1/tts/stream/with-timestamp` 返回 SSE,每个事件有 `audio_base64` 和 `alignment`(中文按字给出开始 / 结束秒数，加上 `chunk_audio_offset_sec` 得到整句时间)。可以替换现在按文字估算的 `textToViseme`,让嘴型和声音真正对上。要改成流式接收和拼接音频；文档建议时间戳流用 opus(mp3 的编码窗口会重叠)。未说明额外收费。[文档](https://docs.fish.audio/api-reference/endpoint/openapi-v1/text-to-speech-stream-with-timestamps.md)
- **WebSocket 实时合成**:`wss://api.fish.audio/v1/tts/live`(MessagePack,事件 start / text / flush / stop),Claude 的文字可以边写边送，服务器攒约 50 字开始出声，省掉一句一请求。**不带 `model` 头时默认 s2.1-pro**(和 REST 接口不同)。和全双工的原生播放路线一起考虑(`docs/superpowers/specs/2026-12-09-full-duplex-spike-findings.md`)。[文档](https://docs.fish.audio/api-reference/endpoint/websocket/tts-live.md)

## 相关文件

| 文件 | 职责 |
|------|------|
| `capabilities/speak/queue/TTSQueue.ts` | 队列管理核心 |
| `capabilities/speak/providers/FishAudioProvider.ts` | 网络 TTS 主 provider |
| `capabilities/speak/providers/ExpoSpeechProvider.ts` | 本地 TTS 后备 |
| `capabilities/speak/cache/AudioCache.ts` | 音频文件缓存 |
| `capabilities/speak/fishAudioAPI.ts` | API 封装 |
| `capabilities/speak/sentenceDetector.ts` | SSE 流切句 |
| `constants/speak.ts` | 语音相关常量 |
