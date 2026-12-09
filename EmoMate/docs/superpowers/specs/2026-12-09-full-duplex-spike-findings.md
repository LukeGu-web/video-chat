# 全双工语音对话：真机试验结论(已暂停)

日期:2026-12-09
状态：**暂停**。App 保持半双工(`listeningMachine.ts`),以后再看。
试验代码：本地分支 `spike/duplex-aec`(一次性代码，不合并，保留备查)。

## 想做什么

兰兰说话时也能听用户说话，用户一开口就能打断她，更像真人聊天。要解决的半双工问题:

1. 兰兰说话时用户说的话整句丢失。
2. 兰兰快说完时开口，开头被截掉，被截的半句照样发给兰兰。
3. 用户说到一半时，主动聊天触发会丢掉用户的话。

关键是回声消除(AEC):系统要知道正在播放什么，才能把扬声器的声音从麦克风信号里减掉。这次试的是路线 A:expo-speech-recognition 58.1 的 `iosVoiceProcessingEnabled`(苹果 Voice Processing)。

## 试验方法

测试面板里加了一栏"回声试验",每轮用 Fish Audio 合成同一句固定的话(约 9 秒),期间开一次 `continuous: true` 的识别，记录识别结果(标明是否在兰兰说话期间)和麦克风电平(`volumechange`)。开始前把正常监听静音，结束后恢复。

| 按钮 | 播放方式 | 识别 |
|---|---|---|
| A | 现在的路径:WebView + GainNode 3 倍，播放模式 | 不开 |
| B | WebView(不切播放模式) | 连续识别，不开 VP |
| C | WebView | 连续识别 + VP |
| D | WebView,`navigator.audioSession.type = 'play-and-record'` | 连续识别 + VP |
| D2 | WebView,`navigator.audioSession.type = 'ambient'` | 连续识别 + VP |
| E | 原生 expo-audio `createAudioPlayer` | 连续识别 + VP |
| E6/E10/E15 | 同 E,Fish Audio `prosody.volume` +6/+10/+15 dB | 连续识别 + VP |
| N0/N10/N15 | 同 E,`normalize_loudness: false`,volume 0/+10/+15 dB | 连续识别 + VP |

## 发现

### 1. WebView 播放和录音不能共存

| 方案 | 兰兰有没有声音 | 识别 |
|---|---|---|
| B | 有 | 她一开口识别就报 `interrupted: Audio session was interrupted` |
| C | 没有 | 同上，开口后 0.2–1.3 秒被打断 |
| D | 没有 | 同上 |
| D2 | 没有 | 没被打断，但只是因为没在播放 |

WKWebView 的声音在 WebKit 的独立进程里播放，会和 App 的音频会话冲突;网页端的 Audio Session API 救不了。**现在的 3 倍放大路径和全双工不兼容。**

另外,`FishAudioProvider.play` 每次播放前都调用 `audioModeManager.setPlaybackMode()`(`allowsRecording: false`),会把正在录音的麦克风关掉，全双工时这一步必须去掉。

### 2. 原生播放 + Voice Processing:听的部分可行

- 兰兰说话期间识别全程不断，8 轮以上一次都没有把她的话识别成文字(结束时报 `no-speech`)。
- 用户在她说话时插话"我想吃火锅",在说话期间就被逐字识别出来(`我 → 我想 → 我想吃 → 我想吃火锅`),最终结果干净，没有混进她的话。
- 开 VP 后第一次启动识别约 1 秒，之后约 0.3 秒。
- 小问题：连续模式下中途出过一次 interim "我想吃火锅锅";停止时会再发一次 FINAL(前面带空格)。

### 3. 卡点：音量

- 原生播放(不加音量)比 A 低约 40%(主观)。
- Fish Audio `prosody.volume` +6/+10/+15 dB 三档听起来一样:`normalize_loudness: true`(默认)把加的音量抵消了。
- 关掉 `normalize_loudness` 后到 +15 dB,仍然**明显不如 A**。
- 推测：瓶颈不是音频文件的响度，而是 VP 打开后 iOS 进入通话式处理，压低了外放输出(FaceTime 外放也偏小)。**未验证。**

### 4. 其他

- 试验中几次 App 重载是手动刷新，不是崩溃。

## 结论

外放全双工在当前技术路线下，要么接受明显更小的音量，要么另找放大办法。用户判断音量差距不可接受，所以暂停。

## 以后再看时的起点

1. **先做一个小试验**:原生播放一个响的文件(`normalize_loudness: false`,+10 dB),**不开识别、不开 VP**,和 A 比。
   - 接近 A → 是 VP 压低了输出。可以试：原生音频引擎在 VP 之后加增益(如 react-native-audio-api 一类能 >1 增益的库，需要 EAS 重编);或接受说话时稍小的音量。
   - 仍远小于 A → 原生播放上限就低于 WebView 3 倍放大，外放全双工基本只能接受小音量。
2. **退路**:戴耳机时全双工(没有回声)、外放保持半双工。
3. **路线 B**:`@equationalapplications/expo-two-way-audio`(麦克风和播放同一个 AVAudioEngine,有 `bargeIn()`),但要换成吃 PCM 流的 STT、TTS 改成 PCM 播放，工作量大，同样要面对 VP 外放音量问题。PCM 流 STT 的候选:Fish Audio Transcribe Stream 2(自带说完判断、附和识别、主说话人，按会话时长收费);TTS 可用 Fish Audio WebSocket 实时合成(支持 pcm 输出)。见 `docs/OTHER_FEATURES.md` 第三节、`docs/TTS_FEATURES.md` 末尾。
4. 播放路线定了之后还要设计：打断规则("嗯嗯"、咳嗽不该打断)、被打断的回复怎么记进聊天记录、动作和口型怎么停、主动聊天不能打断用户说话。状态机改动要有单测，合并前真机验证。
