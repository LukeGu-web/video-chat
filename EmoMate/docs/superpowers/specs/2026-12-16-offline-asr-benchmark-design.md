# Offline ASR bake-off on Mac — design

Date: 2026-12-16 · Size: small spike (no app code changes)

## Why

On-device iOS recognition (`zh-CN`, on-device only) mishears brand names and people's names in mixed Chinese/English speech (2026-12-14 Gmail device test: David Jones → `DV Jones`, GitHub → `g哈` / `get hop`). Apple server recognition was barely better. Goal: find a fully offline recognizer that gets **common brands and people's names** right, before spending a native build on it. See `docs/TODO.md` (语音识别离线高精度方案).

## Goals

- Compare three candidates on the same phone recordings, on the Mac, for accuracy.
- Main metric: **keyword hit rate** (did the brand / name come out exactly right). Secondary: character error rate (CER) over the whole sentence, and whether silence makes up text.
- Pick one winner (or "none is good enough") to integrate on device next.

## Non-goals

- Device latency: the Mac is an Intel i5, so timings there say nothing about the phone. Latency is measured on device for the winner only, in the next step.
- No change to the app, the listening state machine or the audio session.
- No dynamic vocabulary from memory / Gmail yet: one fixed word list.

## Approaches considered

1. **Mac bake-off first, then the winner on device** — chosen. Half a day to see accuracy for all three, without a native rebuild per library.
2. whisper.rn spike straight on device (the TODO's original plan) — tests only one candidate; if Whisper is too slow or hallucinates, start over.
3. Integrate all three libraries in the app and compare there — several builds and possible native dependency conflicts; dropped.

## Candidates and configurations

| Id | Model | Vocabulary biasing |
|----|-------|--------------------|
| W-small | whisper.cpp, `ggml-small` multilingual (quantized, e.g. q5_1), language `zh` | none |
| W-small+P | same | `--prompt` with the word list (simplified-Chinese prompt sentence, so output stays simplified) |
| SV | sherpa-onnx, SenseVoice-small int8 | none (not supported) |
| ZF | sherpa-onnx, streaming zipformer bilingual zh-en | none |
| ZF+H | same, `modified_beam_search` | hotwords from the word list |

Optional baseline if feasible on this Mac: Apple `SFSpeechRecognizer` on the same files (`zh-CN`, on-device), to confirm the recordings reproduce the problem. Skip if on-device zh-CN is unavailable on the Mac.

## Test material

- **Word list** (`vocab.txt`, editable): common brands and names, e.g. GitHub, Gmail, David Jones, iPhone, Claude, YouTube, Costco, Tesla, Starbucks, Notion, Slack, Uniqlo… The user adds their own.
- **Sentences** (`sentences.txt`, ~30): natural spoken Chinese, most with one or two words from the list, plus ~5 pure-Chinese sentences to catch regressions. Claude drafts, the user edits.
- **Silence clips**: 3 clips of ~5 s room noise, to check whether a model invents text.
- **Recording**: the user reads all sentences in one iPhone recording (Voice Memos), pausing ~2 s between sentences. The script converts to 16 kHz mono WAV and splits on silence; the split must yield exactly one clip per sentence, otherwise it stops and says so.

## Scoring

- Normalize both reference and output: lowercase, drop punctuation and spaces, traditional → simplified (OpenCC).
- Keyword hit: each list word in the reference counts as hit if it appears in the normalized output.
- CER: edit distance over normalized characters.
- Report: one table per configuration (keyword hit %, CER, silence clips with invented text), plus a per-sentence diff of misses.

## Where things go

- Scripts: `EmoMate/tools/asr-bench/` (Python, run with `uv`), committed.
- Recordings, models and raw outputs: under that folder but git-ignored (personal voice, hundreds of MB).
- Result summary: appended to this doc and to the TODO entry.

## Left to the builder

Exact model file names and quantization, how to install whisper.cpp (brew or build), silence-split thresholds, report format.
