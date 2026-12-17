# asr-bench — 离线语音识别对比(只在 Mac 上跑，不进 App)

设计：`../../docs/superpowers/specs/2026-12-16-offline-asr-benchmark-design.md`

## 录音

1. 用 iPhone「语音备忘录」，安静的房间，手机放在平时和兰兰说话的距离。
2. 一次录完：按顺序读 `sentences.txt` 的每一行，每句之间停 2 秒左右。读错了就停下重录整段。
3. 再分别录 3 段约 5 秒的环境声(不说话)。
4. AirDrop 到电脑，放进 `data/raw/`,命名为 `sentences.m4a`、`noise1.m4a`、`noise2.m4a`、`noise3.m4a`。

录音和模型都在 git 忽略的目录里，不会提交。

## 运行

```bash
uv sync
scripts/setup_models.sh        # 下载三个模型到 models/(约 2 GB;Whisper 走 faster-whisper,ffmpeg 用 pip 自带的)
uv run python -m bench prepare # 转 16 kHz wav 并按停顿切句
uv run python -m bench run     # 跑五组设置，输出 out/report.md
uv run pytest                  # 单元测试
```

切句段数不对时，`prepare` 会列出每段的起点和时长，可以调 `--min-silence` / `--threshold-db` 或重录。

可选：`swift scripts/apple_baseline.swift data/clips > out/apple.json` 跑苹果本地识别做基准，需要 Mac 装了中文离线听写;本机(Intel,macOS 15)没有 zh-CN 离线模型，跑不了。

录音时漏读或多读了句子：把这次实际读的句子按顺序写进 `data/sentences.txt`(不进 git),它会代替 `sentences.txt`。
