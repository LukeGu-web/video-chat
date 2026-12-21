# Mixamo 动作下载清单

兰兰日常陪伴需要的动作，按优先级排列。下载后的转换流程见 [VRMA_ANIMATION_GUIDE.md](VRMA_ANIMATION_GUIDE.md)。

搜索词是常见的 Mixamo 动作名，不保证完全一致：搜不到就换近义词(Nod、Agree、Yes 等)。每个动作可以多下几个版本回来挑。

## 原则

- **身体和表情分开**:动作片段只管身体，表情用现有 blendShape(`joy`、`sorrow` 等)叠加。"哭泣" = 难过表情 + 低头 + 抹眼泪手势。
- **常用动作做多个版本**:点头、挥手、摊手等各 2–3 个，播放时随机选。
- **镜头是上半身**:优先选上半身动作;全身动作(跳舞等)播放时要拉远镜头。
- **挑女性化的版本**:Mixamo 很多动作偏男性、幅度大，优先选幅度小、肩膀不张开的。

## P1:持续状态(先做)

- [ ] 待机 1 — `Breathing Idle` — 最基础的呼吸待机
- [ ] 待机 2 — `Happy Idle` — 轻松开心
- [ ] 待机 3 — `Idle` / `Standing Idle` — 多下几个挑
- [ ] 无聊待机 — `Bored` / `Looking Around` — 长时间没互动
- [ ] 倾听 — `Listening` / `Acknowledging` — 微微前倾、偶尔点头
- [ ] 思考 — `Thinking` — 有托下巴的更好
- [ ] 说话 1 — `Talking` — 多个版本都下
- [ ] 说话 2 — `Explaining` / `Arguing` — 手势大一点
- [ ] 犯困 — `Yawn` / `Sleepy Idle`

## P1:常用回应

- [ ] 点头 — `Head Nod Yes` / `Agreeing` / `Lengthy Head Nod` — 下 2–3 个版本
- [ ] 摇头 — `Shaking Head No` / `Annoyed Head Shake`
- [ ] 歪头疑惑 — `Confused` / `Thinking`
- [ ] 耸肩 — `Shrugging`
- [ ] 摊手解释 — `Explaining` / `Talking`
- [ ] 挥手打招呼 — `Waving` / `Standing Greeting`
- [ ] 鼓掌 — `Clapping`
- [ ] 点赞 — `Thumbs Up`
- [ ] 抹眼泪 / 哭 — `Crying` / `Sad Idle`

## P2:情绪和社交

- [ ] 告别挥手 — `Waving` — 和打招呼选不同版本
- [ ] 鞠躬 — `Quick Formal Bow` / `Bow`
- [ ] 开心小跳 — `Excited` / `Jumping`
- [ ] 欢呼 — `Cheering` / `Victory`
- [ ] 加油握拳 — `Fist Pump`
- [ ] 大笑 — `Laughing`
- [ ] 惊讶后仰 — `Surprised` / `Reacting`
- [ ] 害怕缩肩 — `Terrified` / `Scared`
- [ ] 生气 — `Angry` / `Angry Gesture`
- [ ] 叉腰 — `Standing Akimbo` / `Being Cocky`
- [ ] 失落 — `Defeated` / `Disappointed`
- [ ] 松口气 — `Relieved Sigh`
- [ ] 指向某处 — `Pointing`
- [ ] 飞吻 — `Blow A Kiss`
- [ ] 敬礼(可选)— `Salute`
- [ ] 不屑挥手(可选)— `Dismissing Gesture`

## P3:表演

- [ ] 伸懒腰 — `Arm Stretching` / `Stretching`
- [ ] 跳舞 1 — `Silly Dancing` — 比较可爱
- [ ] 跳舞 2 — `Hip Hop Dancing` / `Samba Dancing` — 挑风格合适的
- [ ] 紧张张望(可选)— `Nervously Look Around`

跳舞要注意：全身入镜(拉远镜头)、配固定音乐对节拍、网上的编舞动作注意授权。

## Mixamo 大概率没有(以后用 Blender 或视频动捕)

- [ ] 捂脸害羞
- [ ] 比心
- [ ] 捂嘴笑
- [ ] 手指绕圈
- [ ] 鼓腮扭头
- [ ] 手指数数
- [ ] 双手合十

## 下载设置

| 选项 | 设置 |
|---|---|
| Format | FBX Binary |
| Skin | Without Skin |
| Frames per Second | 30 |
| In Place | 有就勾上(防止位移) |
| Character Arm-Space | 手臂穿进身体时调大 |

文件命名：`优先级_中文_版本号.fbx`,如 `P1_点头_v1.fbx`,统一放一个文件夹，方便之后批量处理。

## 接入 AI 时

不要把所有动作名都写进 Claude 的提示词。只给十几个语义标签(`agree`、`confused`、`praise`、`sad`、`greet` 等),由 `MotionCoordinator` 按标签和状态挑具体动作，并在多个版本里随机选。加动作只改映射表，不改提示词。
