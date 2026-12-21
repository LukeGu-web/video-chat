# EmoMate 文档索引

**最后更新**: 2026-12-01

---

## AI 系统

| 文档 | 内容 |
|------|------|
| [AI_SYSTEM.md](./AI_SYSTEM.md) | AI 能力声明与系统提示注入、对话质量优化、Prompt Caching（↓85% 延迟，↓75% 成本）|

---

## 记忆系统

| 文档 | 内容 |
|------|------|
| [MEMORY_SYSTEM.md](./MEMORY_SYSTEM.md) | 四层记忆架构（UserProfile / Preferences / Episodes / Facts）、RAG 检索增强生成 |

---

## 情绪与视觉

| 文档 | 内容 |
|------|------|
| [EMOTION_VISION.md](./EMOTION_VISION.md) | 感知模块（人脸跟踪 + 物体检测 + 被动事件）、情绪检测（面部 + 文本）、Development Build 要求、视觉时刻与观察记录 |
| [VISION_FEATURES.md](./VISION_FEATURES.md) | 所有视觉功能的一页总览(感知、认人、脸部情绪、被动事件、视觉时刻、调试) |

---

## 语音合成（TTS）

| 文档 | 内容 |
|------|------|
| [TTS_FEATURES.md](./TTS_FEATURES.md) | TTSQueue 并行合成 + 顺序播放架构，情绪感知语音参数 |

---

## VRM 角色

| 文档 | 内容 |
|------|------|
| [VRMA_ANIMATION_GUIDE.md](./VRMA_ANIMATION_GUIDE.md) | 用 Mixamo + Blender 制作自定义 VRMA 动画并集成 |
| [MIXAMO_MOTION_LIST.md](./MIXAMO_MOTION_LIST.md) | 兰兰需要的动作清单(按优先级，可打勾) |
| `../../character/CLAUDE.md` | VRM 网页应用、Bridge 协议、预设与 VRMA 列表 |
| [superpowers/specs/](./superpowers/specs/) | 动作协调器、VRMA 动画等设计文档 |

---

## 背景场景

| 文档 | 内容 |
|------|------|
| [BACKGROUND_SCENES.md](./BACKGROUND_SCENES.md) | 配置驱动的场景系统（时间/天气/优先级），故事模板变量，添加新场景指南 |

---

## 其他功能

| 文档 | 内容 |
|------|------|
| [OTHER_FEATURES.md](./OTHER_FEATURES.md) | 中英文自动检测与切换、不间断语音对话（半双工）、SmartSentenceBuffer（已禁用存档）|

---

## 快速导航

- 了解项目整体状态 → 查阅根目录 `CLAUDE.md`
- 了解助手方向的目标 → `superpowers/specs/2026-12-01-assistant-v1-goals.md`
- 了解特定功能实现 → 查阅本目录对应文档
