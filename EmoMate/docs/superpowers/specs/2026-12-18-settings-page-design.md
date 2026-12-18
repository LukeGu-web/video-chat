# 设置页重设计（短设计）

日期：2026-12-18

## 为什么

设置菜单是主页上的弹窗，9 项平铺没有分组；功能越来越多，弹窗高度固定、不能滚动。
从弹窗进入的子页面按返回会直接回到主页，而不是回到设置。

## 目标

- 设置改成导航栈里的一页：主页 → 设置 → 子页面，返回逐级退回。
- 按用户给的分组分节：记录 / 人物 / 配置 / 通用。
- 页面可滚动，以后加功能往对应分组加一行。

非目标：不合并子页面内容（Gmail、语音识别保持独立页面）；不改各子页面本身。

反目标：进入设置及其子页面时，监听、相机、主动对话必须照旧暂停；相机 session 不能因此卸载（de94ea3 的常挂载要保持）。

## 方案（已选 A）

- **A. 分节设置页（选定）**：一页四组，点一项进现有页面，静音开关在设置页就地切换。每项两下可达。
- B. 设置页只放四个分组入口，再进分组二级页：每组只有 1–3 项，多一层不值；某组超过五六项时再拆。
- C. 保留弹窗，子页面返回时重开弹窗：绕路，返回动画和暂停状态易出问题，弹窗高度问题仍在。

## 设计

```
← 返回              设置
记录
  💬 聊天记录                 ›   ChatHistory
  📸 观察记录                 ›   ObservationTimeline
  📋 助手记录                 ›   AssistantLog
人物
  👥 人物                     ›   People
配置
  ✉️ Gmail                    ›   Gmail（仅 gmailEnabled() 时显示）
  🔑 API Key                  ›   ApiKeys { mode: 'edit' }
通用
  🔇 麦克风静音             [开关]  listeningStore.toggleMicMuted
  🎙️ 语音识别                 ›   SpeechRecognition
  🗑️ 重置账户（红字，最后一行）   确认框 → resetAllData → reset 到 Welcome（文案不变）
```

- 新增路由 `Settings` 和 `src/screens/SettingsScreen.tsx`，在 `App.tsx` 的 Stack 里注册；返回按钮沿用其他页面的 "← 返回" 样式（`navigation.goBack()`）。
- `Header` 的齿轮改为 `navigation.navigate('Settings')`，删掉弹窗和 `onMenuOpenChange`。
- `HomeScreen` 删掉 `menuOpen` 状态：进入设置时主页失焦（`useIsFocused`），暂停由现有的焦点机制负责。
- 测试：`Header.test.tsx` 改成"点齿轮进入 Settings"；新增 `SettingsScreen.test.tsx`（分组和各项导航、Gmail 隐藏/显示、静音开关、重置确认）。
- 文档：根目录 `CLAUDE.md` 和 `EmoMate/CLAUDE.md`（"Settings pause"、"settings menu" 的说法）以及 `docs/` 下写"设置菜单"的地方(OTHER_FEATURES、EMOTION_VISION、MEMORY_SYSTEM、VISION_FEATURES)，改成"在设置页或其子页面时暂停"、"设置页"。

## 留给实现者

分节标题和行的具体样式（沿用现有弹窗行样式，分节标题用小号灰字）；SettingsScreen 的 SafeArea 处理照抄现有子页面。
