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

## Device spike (2026-12-17, branch `spike/device-asr`)

Throwaway test page, not wired into listening. Code: `src/spike/asr/` (delete the folder, the `AsrBench` route, the debug menu item, the `whisper.rn/index` path in `tsconfig.json` and the three packages to remove it).

- **Packages:** `whisper.rn` 0.7.4 (TurboModule, Metal on iOS; imported as `whisper.rn/index` because its `exports` have no root entry), `@siteed/sherpa-onnx.rn` 2.0.2 (new architecture only, iOS 16.4, `sense_voice` model type, prebuilts fetched by its postinstall), `@fugood/react-native-audio-pcm-stream` 1.1.4 (16 kHz PCM16 in 100 ms chunks; sets PlayAndRecord + DefaultToSpeaker), `buffer` (needed by whisper.rn's `safe-buffer`).
- **Models** are downloaded in the app from Hugging Face into `Documents/asr-models/` (Whisper small q5_1 190 MB, base q5_1 60 MB, Silero VAD 0.9 MB, SenseVoice int8 239 MB + tokens); a file of the wrong size counts as missing.
- **Flow:** "说一句" measures the noise floor for 400 ms, then an energy endpointer (noise floor + 12 dB, at least -50 dBFS; 200 ms of speech to start) stops after 500 / 800 / 1200 ms of quiet. Optional Silero VAD trims the clip (200 ms padding) or drops it when it finds no speech; both engines then get the same audio, in alternating order. Whisper settings match the Mac run (`language: zh`, beam 5, prompt), beam 1 is a switch. "录 5 秒静音" records a fixed clip for the hallucination check. Old recordings can be rerun with new settings (prompt, beam, VAD). "分享结果" exports every run as text.
- **Latency shown:** end of speech → text = endpoint wait (measured) + VAD + recognition (JS wall time; SenseVoice also shows its native time).
- **Entry:** debug mode (`npm run debug`) → settings → "离线识别测试". The home screen pauses listening while it is open.

### Prompt wording, Mac pre-check (2026-12-17)

Whisper small (faster-whisper, beam 5) on the same 29 clips and 3 noise clips, four prompts:

| Prompt | Listed words | Unlisted words | Mean CER | Insertions | Noise clips |
|--------|-------------|----------------|----------|-----------|-------------|
| Full `、`-list (bake-off prompt) | 27/27 | – | 0.052 | 1 (`Slack、小红书一直在找我`) | 0/3 invented |
| Natural sentence, 9 words (`natural` preset in the app) | 8/8 | **19/19** | **0.042** | 0 | 3/3 `欢迎订阅我们的频道!` |
| Natural sentence, all 28 words | 25/27 | – | 0.060 | 0 | 3/3 `欢迎订阅…` |
| Short `、`-list, 9 words | 8/8 | 17/19 | 0.057 | 0 | 3/3 (YouTube outros, one repeats the list) |

- The short natural sentence did best and stopped the list-style insertion; unlike the hold-out check above, unlisted words also came out right here (one recording only, so treat it as a lead, not a rule).
- Every prompt except the full list made Whisper invent text on silence, so VAD gating is required with these prompts; the device test checks that.

### Device results (2026-12-18, user's iPhone, Yume Dev)

14 runs on the test page, user's voice at chat distance, 800 ms end-of-speech wait. Whisper small q5_1 on Metal (GPU), SenseVoice int8 with 2 threads; both got the same VAD-trimmed audio (2.5–7.5 s).

| | Whisper small, beam 5 | Whisper small, beam 1 | SenseVoice |
|---|---|---|---|
| Recognition | 0.83–0.92 s for 2.5–3.6 s of audio, 1.14 s for 7.5 s; first call after loading 1.35 s | 0.71–0.75 s | 0.06–0.19 s |
| End of speech → text | **~1.7 s** (2.0 s for 7.5 s of audio) | ~1.6 s | ~0.9 s |
| Brands / names | all right: ChatGPT, McDonald('s), Amazon, Netflix, Claude, Starbucks, Google, plus the 5 names in a read-out sentence | Claude → `Cloud`; Chinese typos `写带`, `昏仪` | wrong in 6 of 11: `chat g p t`, `m`, `m zone`, `cloud` ×2, `gith`, `starbuck`; Chinese name `麦当劳` for McDonald's |

- **Q1 latency:** Whisper small + prompt gives text ~1.7 s after the user stops (0.8 s endpoint wait + 50–80 ms VAD + ~0.9 s recognition). The current iOS recognizer waits 1.2 s of unchanged text before it stops, so this is in the same range and good enough for half-duplex. A 500 ms wait would make it ~1.4 s (not tried on the device).
- **Q2 SenseVoice:** ~10× faster, but it misses the brands the whole change is for. Not a fallback any more.
- **Beam:** beam 1 saves ~0.15 s and brings Chinese typos and a Claude miss; keep beam 5.
- **Loading:** the first load of Whisper small took 15.5 s (Metal setup on first launch), reloads 0.16 s; base 0.07 s, VAD 0.08 s, SenseVoice 0.4–0.6 s. An integration must load at app start in the background and keep the context.
- **Q3 prompt:** with the short natural sentence (`natural` preset), brands not in it (Amazon, Starbucks, Google) still came out right and nothing was inserted (3 sentences; plus a read-out of the prompt itself, which does not test insertion).
- **Q4 silence:** 4.8 s of silence with the natural prompt and no VAD: Whisper invented `请不吝点赞 订阅 转发 打赏 支持明镜与点点栏目` and took 3.2 s; SenseVoice returned nothing. With VAD on, both silent clips (3.5 s and 4.8 s) were dropped in ~60 ms and nothing was invented. **VAD gating is required.**
- **Q5 download:** in-app download from Hugging Face with `File.downloadFileAsync` worked (sizes verified). A real version needs resume after interruption, a Wi-Fi hint, and a fallback to the iOS recognizer until the model is ready; the app needs Whisper small (190 MB) + VAD (0.9 MB) only.

**Decision input:** take Whisper small + short natural-sentence prompt + Silero VAD gating + beam 5 into the listening loop; drop SenseVoice. Open: endpointing by VAD instead of energy, a 500 ms wait, and how the prompt is built from memory (common brands + people's names).
