# 未完成清单

最后更新：2026-12-08。做完一项就勾掉;整组做完就删掉那一组。

## 一、真机测试欠账(功能都已合并)

### 1. 阶段 2 主用户身份(需要 Tracy 或陌生人)

结果写进 `docs/superpowers/specs/2026-12-06-vision-priority-and-main-user-design.md` 末尾的"阶段 2 真机验证"。

- [ ] 别人对着镜头说"这是我":不变成主用户
- [ ] 别人单独拿起手机：不是 me,表情不驱动兰兰，不存成主用户头像
- [ ] 陌生人前置、后置正脸：不被确定认成熟人(主用户只有 1–2 张头像时、头像多了以后各测一次)
- [ ] 阶段 1 场景 3:前置两张脸时不提供 look
- [ ] 阶段 1 场景 4:离开的人不被打招呼
- [ ] 同一次启动里存第二张头像不再失败(修复 72fb66d,File.move → moveSync)

### 2. 认人

- [ ] 前置在场的修复
- [ ] 回复和打招呼有没有声音
- [ ] 陌生人只问一次并存头像
- [ ] "不是，这是 X"的纠正
- [ ] 一次聊天里不重复提同一个人

### 3. 人物记忆(`docs/superpowers/specs/2026-12-03-person-memory-design.md` 末尾清单)

- [ ] 第 5 项：重启后不重复提取
- [ ] 第 6、7 项：介绍别人时拍头像
- [ ] 第 9 项：合并人物

### 4. look 工具

- [ ] 拍照失败(相机被占用 / 关权限)时说没看清、不卡住
- [ ] 耗时记录:`[VisionTiming] look … photo ready … first answer`
- [ ] 连续几轮 `cache_read_input_tokens` 不为 0

### 5. 提示词重排

- [ ] 第 5 项"刚才见过的人"(Tracy 离开约 20 分钟，App 保持在前台)
- [ ] 第 8 项：关掉相机权限的情况

### 6. 其他

- [ ] MotionCoordinator 完整的手动冒烟测试
- [ ] API Key:发 TestFlight 时再测

## 二、已知 bug 和待查问题

- [ ] 重置账户后闪退(2026-12-08 出现两次，原生崩溃，没取崩溃报告)
- [ ] 语音识别把 "Luke" 听成 "look",称呼存错
- [ ] 有时回复有字幕但没有声音
  - 线索(2026-12-08):播放器换下一段音频时清空旧 src,旧段触发 `audio error code=4`;旧段回调还在时被当成真失败，触发改用系统语音(`AmplifiedAudioPlayer.tsx`)
- [x] 不间断监听的 backoff 漏话：没说话导致的空会话也越等越久(最长 10 秒);已改为只对很快失败或出错的会话退避，正常结束 300ms 后重开(2026-12-09 真机通过)
- [ ] 离开首页再回来后闪退(2026-12-09,打开设置菜单看聊天记录再回首页，约 4 秒后闪退;崩溃报告 `Yume-2026-12-09-084527.ips`)
  - 原因：首页失焦时 `PerceptionCamera` 不渲染 `<Camera>`,相机组件被卸载;vision-camera 5.2.5 卸载时只 `stop()` + `configure([])`,不销毁会话，旧的 `HybridCameraSession` 由 Hermes GC 线程释放,`AVCaptureSession dealloc` 在 `detachFromFigCaptureSession` 断言失败(SIGABRT)
  - 计划：失焦时保持 `<Camera>` 挂载，只把 `isActive` 设为 false;修好后反复离开首页再回来验证。上面"重置账户后闪退"可能同源
- [ ] 相机报错 -11803;音频模式报错 OSStatus 560557684
  - 线索(2026-12-09):切到后台的那一刻，停止录音后切回播放模式失败，先报 561017449(`'!pri'`,优先级不够)再报 560557684(`'!int'`,后台不能打断其他音频);来自 `AudioModeManager.setPlaybackMode`,由 `useSpeechToText.stopListening` 调用
- [ ] 认人模型的训练数据授权未核实(上架前要换)

## 三、大方向和杂项

- [ ] 助手 v1(早晨简报、随口记事、短信 / 邮件草稿):目前只有目标文档 `docs/superpowers/specs/2026-12-01-assistant-v1-goals.md`,还没做设计
- [ ] 视觉阶段 3 优先级：观察记录分级已做，其余部分以后再做
- [ ] "说了我看看却不调用 look":要在代码里强制，需要单独写设计
- [ ] 本地静态识别层(先试 Apple Vision):暂时搁置
- [ ] 全双工语音(边说边听、可打断):真机试验后暂停，卡在外放音量，结论和以后的起点见 `docs/superpowers/specs/2026-12-09-full-duplex-spike-findings.md`
- [ ] 动作自然度：手写关键帧机械，改用 VRMA clips
- [ ] git:本地 main 比远端多 56 个提交，未推送;本地分支 `spike/frame-recognition`、`spike/duplex-aec` 保留未删
