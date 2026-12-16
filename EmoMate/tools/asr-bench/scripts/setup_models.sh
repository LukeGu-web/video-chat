#!/usr/bin/env bash
# Download the three models into models/. Safe to rerun.
# Whisper runs through faster-whisper and ffmpeg comes from imageio-ffmpeg (both pip, via `uv sync`):
# Homebrew has no bottles for Intel Macs on macOS 15, so whisper.cpp / ffmpeg from brew would build llvm and rust from source.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p models
uv sync

if [ -s models/faster-whisper-small/model.bin ]; then
  echo "have models/faster-whisper-small"
else
  uv run python -c "from faster_whisper import download_model; download_model('small', output_dir='models/faster-whisper-small')"
fi

REL=https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models
for name in sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17 sherpa-onnx-streaming-zipformer-bilingual-zh-en-2023-02-20; do
  if [ -d "models/$name" ]; then echo "have models/$name"; continue; fi
  echo "downloading $name"
  curl -fsSL --retry 3 -o "models/$name.tar.bz2.part" "$REL/$name.tar.bz2"
  mv "models/$name.tar.bz2.part" "models/$name.tar.bz2"
  tar -xjf "models/$name.tar.bz2" -C models && rm "models/$name.tar.bz2"
done
echo "models ready"
