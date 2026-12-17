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

## Results (2026-12-17)

Material: one iPhone Voice Memos recording by the user, 29 sentences (sentence 7, Costco, was skipped while reading), 27 brand/name occurrences. No separate noise recordings: the three longest pauses between sentences (4–5.5 s, same mic and room) served as noise clips. Tool: `EmoMate/tools/asr-bench/`.

What ran differently from the design:

- Whisper ran through **faster-whisper** (CTranslate2, int8, beam 5) instead of whisper.cpp, and ffmpeg came from `imageio-ffmpeg`: Homebrew has no bottles for Intel Macs on macOS 15 (would build llvm/rust from source). Same Whisper weights; the on-device whisper.cpp quantization may differ slightly.
- The zipformer runs with **float** weights: the int8 export repeats characters (`今天天天气`).
- Apple baseline: not available, this Mac has no on-device zh-CN asset.
- Added Whisper **base** (with and without the prompt) as a cheaper on-device option.

| Config | Keyword hits | Mean CER | Text invented on noise |
|--------|-------------|----------|------------------------|
| W-small | 77.8% | 0.08 | 2/3 (`字幕by索兰娅`) |
| **W-small+P** | **100.0%** | **0.05** | 0/3 |
| SV | 81.5% | 0.06 | 0/3 |
| ZF | 48.1% | 0.19 | 0/3 |
| ZF+H | 63.0% | 0.15 | 0/3 |
| W-base | 59.3% | 0.15 | 0/3 |
| W-base+P | 92.6% | 0.09 | 0/3 |

Typical misses without a word list: Claude → `cloud`, Slack → `slash` / `slap`, Uniqlo → `unicorn` / `unicqn`, GitHub → `get up`, Airbnb → `air变n b`. The zipformer turns English names into Chinese transliterations (`大卫军`, `崔西`, `麦克当劳斯`); hotwords helped only a little.

Checks on the prompt's 100%:

- **Hold-out:** with only half of the word list in the prompt (every other line of `vocab.txt`: GitHub, David Jones, Claude, Costco, Starbucks, Slack, Google, Netflix, Airbnb, Excel, Amazon, McDonald's, Michael, 小红书; Costco was not recorded), listed words went 9/13 → 13/13, unlisted words stayed 12/14 → 12/14. The prompt fixes the words it lists and does not hurt the others; it does not generalize to unlisted names.
- **False insertions** (the keyword metric does not penalize them): W-small+P inserted one in 29 sentences, `Slack上同事一直在找我` → `Slack、小红书一直在找我` (the model copied the `、`-separated list style); W-base+P one, `…说我晚点到` → `…说我晚点到：GitHub。`. SenseVoice and Whisper without a prompt inserted none.

### Recommendation

- **Whisper small + word-list prompt** is the accuracy winner and the only configuration that got every brand and name right. Take it to the device step (whisper.rn, multilingual `ggml-small`, quantized).
- **Fallback: SenseVoice** — best keyword hits and CER of all configurations without a word list, no invented text, and non-autoregressive, so it should be several times faster on the phone. Pick it if Whisper small is too slow.
- Whisper base + prompt (92.6%) is the middle option if small is too slow but SenseVoice's misses matter.
- Drop the zipformer.

### What the device step must measure

- Latency from end of speech to text for Whisper small + prompt on the user's iPhone (and SenseVoice for comparison); the half-duplex loop needs this to feel like a conversation.
- Prompt wording: a natural sentence instead of a `、`-list, and keeping the list short (common brands plus people from memory), to avoid list-style insertions.
- Silence: whether VAD gating removes the `字幕by…` hallucinations that appeared without a prompt.
- App size and download: `ggml-small` q5_1 is ~190 MB, SenseVoice int8 ~230 MB.
