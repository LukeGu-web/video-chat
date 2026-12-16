# Offline ASR Bake-off Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Mac-only Python tool that runs five offline ASR configurations on the user's phone recordings and reports keyword hit rate, CER and silence hallucinations, so one model can be picked for on-device integration.

**Architecture:** Small `uv` project under `EmoMate/tools/asr-bench/`. Pure, unit-tested pieces (normalize, score, split, report) plus thin runners: whisper.cpp via its `whisper-cli` binary (subprocess), SenseVoice and zipformer via the `sherpa-onnx` Python package. One CLI (`python -m bench run`) produces `out/report.md`.

**Tech Stack:** Python 3.12, uv, pytest, numpy, soundfile, sherpa-onnx, opencc-python-reimplemented, Homebrew `whisper-cpp` and `ffmpeg`.

**Spec:** `EmoMate/docs/superpowers/specs/2026-12-16-offline-asr-benchmark-design.md`

## Global Constraints

- No change to the app (`EmoMate/src`, `ios/`, `package.json`).
- Everything lives in `EmoMate/tools/asr-bench/`; `data/`, `models/`, `out/` are git-ignored (personal voice, hundreds of MB). Only code, tests, `vocab.txt`, `sentences.txt` and the README are committed.
- Audio fed to every model: 16 kHz, mono, 16-bit WAV.
- Configurations, ids exactly: `W-small`, `W-small+P`, `SV`, `ZF`, `ZF+H` (see spec table). Whisper model: multilingual `ggml-small-q5_1.bin`, language `zh`, never a `.en` model.
- Normalization for scoring: lowercase, drop punctuation and all whitespace, traditional → simplified (OpenCC `t2s`).
- Main metric keyword hit rate; secondary CER and silence clips with invented text.
- Mac (Intel i5) timings are not reported as a result.
- Code comments in English; talk to the user in Chinese.

## Review Focus

1. The recording splits into the wrong number of clips (a cough becomes a clip, two sentences merge) → the tool stops and prints each segment's start/duration, never scores misaligned pairs. Test in Task 3.
2. Whisper returns traditional characters, full-width punctuation or `Git Hub` with a space → still counts as a hit after normalization. Test in Task 2.
3. Whisper invents text on noise (e.g. `字幕由Amara.org社区提供`) → flagged as invented; output that is only punctuation/whitespace is not. Test in Task 4.
4. A vocab entry with spaces and mixed case (`David Jones`) against output `DAVID JONES` / `davidjones` → hit. Test in Task 2.
5. A model file is missing or the download was cut short → the runner fails before any work with a message naming the missing path. Test in Task 5.

---

### Task 1: Scaffold + test material

The user can record as soon as this task lands, while the rest is built.

**Files:**
- Create: `EmoMate/tools/asr-bench/pyproject.toml`, `.gitignore`, `README.md`, `bench/__init__.py`, `tests/__init__.py`
- Create: `EmoMate/tools/asr-bench/vocab.txt`, `sentences.txt`

**Interfaces:**
- Produces: `vocab.txt` — one term per line, UTF-8, `#` comments allowed. `sentences.txt` — one reference sentence per line, in reading order; line N is clip N.

- [ ] **Step 0:** Work on branch `spike/offline-asr` (from `main`).
- [ ] **Step 1:** `pyproject.toml` (name `asr-bench`, python `>=3.12`, deps `numpy`, `soundfile`, `sherpa-onnx`, `opencc-python-reimplemented`; dev dep `pytest`). `.gitignore`: `data/`, `models/`, `out/`, `.venv/`.
- [ ] **Step 2:** `vocab.txt` with ~25 terms: GitHub, Gmail, David Jones, iPhone, Claude, YouTube, Costco, Tesla, Starbucks, Notion, Slack, Uniqlo, Google, ChatGPT, Netflix, Spotify, Airbnb, Zoom, Excel, WhatsApp, Amazon, Nike, McDonald's (keep as written), plus 2–3 common English first names (Tracy, Michael, Jessica) and 小红书, 微信 as Chinese-brand checks.
- [ ] **Step 3:** `sentences.txt`, 30 lines: 25 natural spoken Chinese sentences, each with one or two vocab terms (every term at least once), 5 pure-Chinese sentences. No digits or number words (ITN differs between models). Each sentence 8–25 characters.
- [ ] **Step 4:** `README.md`: recording instructions in Chinese — Voice Memos, quiet room, phone at normal talking distance, read `sentences.txt` in order with ~2 s pause between lines, then three separate ~5 s recordings of room noise without speaking; AirDrop to `data/raw/` as `sentences.m4a`, `noise1.m4a`…`noise3.m4a`. Plus the run commands from Task 6.
- [ ] **Step 5:** `cd EmoMate/tools/asr-bench && uv sync` succeeds; `uv run pytest` reports "no tests ran" (exit 5 is fine).
- [ ] **Step 6:** Commit `chore(asr-bench): scaffold offline ASR bake-off and test material`. Then show the user `vocab.txt` and `sentences.txt` for edits and ask them to record.

### Task 2: Normalize + score

**Files:**
- Create: `bench/normalize.py`, `bench/score.py`, `tests/test_normalize.py`, `tests/test_score.py`

**Interfaces:**
- Produces: `normalize(text: str) -> str`; `load_vocab(path: Path) -> list[str]`; `keyword_hits(ref: str, hyp: str, vocab: list[str]) -> list[tuple[str, int, int]]` (term, occurrences in ref, hits = min(occurrences in ref, occurrences in hyp), only terms present in ref, all compared after `normalize`); `cer(ref: str, hyp: str) -> float` (Levenshtein over normalized chars / len(normalized ref); empty ref → 0.0 if hyp empty else 1.0).

- [ ] **Step 1: Failing tests**

```python
def test_normalize_case_space_punct():
    assert normalize("Git Hub，好的！") == "github好的"
def test_normalize_traditional():
    assert normalize("幫我開郵件") == "帮我开邮件"
def test_keyword_hit_spaced_upper():
    assert keyword_hits("给David Jones回信", "给DAVID JONES回信", ["David Jones"]) == [("David Jones", 1, 1)]
def test_keyword_miss():
    assert keyword_hits("打开GitHub", "打开g哈", ["GitHub", "Gmail"]) == [("GitHub", 1, 0)]
def test_keyword_repeat_capped():
    assert keyword_hits("Gmail和Gmail", "gmail gmail gmail", ["Gmail"]) == [("Gmail", 2, 2)]
def test_cer():
    assert cer("打开github", "打开g哈") == pytest.approx(5 / 8)
    assert cer("", "") == 0.0
def test_load_vocab_skips_comments_and_blanks(tmp_path): ...
```

- [ ] **Step 2:** `uv run pytest tests/test_normalize.py tests/test_score.py -v` → FAIL (import errors).
- [ ] **Step 3:** Implement. Punctuation removal: drop every char whose `unicodedata.category` starts with `P` or `S`, plus whitespace; then OpenCC `t2s`; then `lower()`.
- [ ] **Step 4:** Tests PASS.
- [ ] **Step 5:** Commit `feat(asr-bench): text normalization and scoring`.

### Task 3: Convert + split the recording

**Files:**
- Create: `bench/audio.py`, `tests/test_audio.py`

**Interfaces:**
- Produces: `to_wav16k(src: Path, dst: Path) -> None` (ffmpeg `-ac 1 -ar 16000 -sample_fmt s16`; raises `RuntimeError` naming ffmpeg if missing); `find_segments(samples: np.ndarray, sr: int, min_silence_s: float = 0.8, threshold_db: float = -40.0, pad_s: float = 0.2, min_speech_s: float = 0.4) -> list[tuple[int, int]]` (30 ms frames, dBFS RMS relative to full scale; speech runs shorter than `min_speech_s` dropped; each segment padded and clamped); `split_recording(wav: Path, out_dir: Path, expected: int) -> list[Path]` writes `clip_001.wav`…; raises `SplitMismatch(segments)` when count ≠ expected; its message lists each segment as `#n start=..s dur=..s`.

- [ ] **Step 1: Failing tests** (synthetic audio: 440 Hz tone bursts at −10 dBFS, gaps of zeros)

```python
def test_three_bursts_three_segments(): # bursts 1.0s, gaps 1.5s
    assert len(find_segments(sig, 16000)) == 3
def test_short_gap_merges(): # gap 0.3s < min_silence
    assert len(find_segments(sig, 16000)) == 1
def test_click_dropped(): # 0.1s burst between real ones
    assert len(find_segments(sig, 16000)) == 2
def test_mismatch_raises_with_listing(tmp_path):
    with pytest.raises(SplitMismatch, match=r"#1 start="):
        split_recording(wav_with_3_bursts, tmp_path, expected=4)
def test_split_writes_clips(tmp_path):
    assert [p.name for p in split_recording(wav3, tmp_path, 3)] == ["clip_001.wav", "clip_002.wav", "clip_003.wav"]
```

- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS. `brew install ffmpeg` and check `to_wav16k` by hand on any m4a (`ffprobe` shows 16000 Hz mono).
- [ ] **Step 5:** Commit `feat(asr-bench): convert and split recordings`.

### Task 4: Report

**Files:**
- Create: `bench/report.py`, `tests/test_report.py`

**Interfaces:**
- Consumes: `normalize`, `keyword_hits`, `cer` (Task 2).
- Produces: `Result = dict[str, dict[str, str]]` (config id → clip name → hypothesis text). `build_report(refs: list[str], clip_names: list[str], noise_names: list[str], results: Result, vocab: list[str]) -> str` returning Markdown: a summary table (config, keyword hit % = Σhits/Σoccurrences, mean CER over sentence clips, invented-on-noise count `n/3`), then per config a list of sentences with any keyword miss showing `ref` / `hyp`. `invented(hyp: str) -> bool` = `normalize(hyp) != ""`.

- [ ] **Step 1: Failing tests**

```python
def test_invented():
    assert invented("字幕由Amara.org社区提供")
    assert not invented(" 。，… ")
def test_summary_row():
    md = build_report(["打开GitHub"], ["clip_001"], ["noise1"],
                      {"SV": {"clip_001": "打开github", "noise1": ""}}, ["GitHub"])
    assert "| SV | 100.0% | 0.00 | 0/1 |" in md
def test_miss_listed():
    md = build_report(["打开GitHub"], ["clip_001"], [], {"ZF": {"clip_001": "打开g哈"}}, ["GitHub"])
    assert "打开g哈" in md and "| ZF | 0.0% |" in md
```

- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat(asr-bench): markdown report`.

### Task 5: Models + runners

**Files:**
- Create: `scripts/setup_models.sh`, `bench/runners.py`, `tests/test_runners.py`

**Interfaces:**
- Produces: `MissingModel(Exception)`; `run_whisper(wavs: list[Path], model: Path, prompt: str | None) -> dict[str, str]`; `run_sensevoice(wavs: list[Path], model_dir: Path) -> dict[str, str]`; `run_zipformer(wavs: list[Path], model_dir: Path, hotwords: list[str] | None) -> dict[str, str]`. Keys are `wav.stem`. Each checks its required files first and raises `MissingModel` naming the first missing path (also when a file is under 1 MB for model weights, which catches cut-short downloads).

- [ ] **Step 1:** `setup_models.sh`: `brew install whisper-cpp ffmpeg`; download into `models/`: `ggml-small-q5_1.bin` (Hugging Face `ggerganov/whisper.cpp`), sherpa-onnx release archives `sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17` (int8 model) and `sherpa-onnx-streaming-zipformer-bilingual-zh-en-2023-02-20`. Skip files already present. If the named releases have newer equivalents, use the documented current names and note them in the README.
- [ ] **Step 2: Failing test**

```python
def test_missing_model_named(tmp_path):
    with pytest.raises(MissingModel, match="ggml-small-q5_1.bin"):
        run_whisper([], tmp_path / "ggml-small-q5_1.bin", None)
def test_truncated_model(tmp_path):
    (tmp_path / "model.int8.onnx").write_bytes(b"x" * 10)
    (tmp_path / "tokens.txt").write_text("a 0")
    with pytest.raises(MissingModel, match="model.int8.onnx"):
        run_sensevoice([], tmp_path)
```

- [ ] **Step 3:** Run → FAIL. **Step 4:** Implement:
  - Whisper: one `whisper-cli -m <model> -l zh -nt -np -f <wav>` per clip (add `--prompt "<prompt>"` when given), stdout stripped. Prompt for `W-small+P`, built in Task 6: `以下是普通话的句子，可能提到：` + `、`.join(vocab) + `。`
  - SenseVoice: `sherpa_onnx.OfflineRecognizer.from_sense_voice(model=…, tokens=…, language="auto", use_itn=False)`.
  - Zipformer: `OnlineRecognizer.from_transducer(...)` with `decoding_method="modified_beam_search"`; with hotwords: write them to a temp file, `hotwords_file=…`, `hotwords_score=2.0`, `modeling_unit="cjkchar+bpe"`, `bpe_vocab=<model_dir>/bpe.vocab`. Feed the whole clip, then 0.5 s of zeros, `input_finished()`, decode until not ready.
- [ ] **Step 5:** Tests PASS. Run `scripts/setup_models.sh`, then smoke-check each runner on a test wav shipped in the sherpa model folders (`test_wavs/`): each returns non-empty text that looks right.
- [ ] **Step 6:** Commit `feat(asr-bench): model setup and runners`.

### Task 6: CLI + real run + write-up

Needs the user's recordings in `data/raw/`.

**Files:**
- Create: `bench/__main__.py`
- Modify: the spec (append "## Results"), `EmoMate/docs/TODO.md` (the 语音识别离线高精度方案 entry)

**Interfaces:**
- Consumes: everything above.

- [ ] **Step 1:** `python -m bench prepare` → `to_wav16k` for all `data/raw/*.m4a` into `data/wav/`, then `split_recording(data/wav/sentences.wav, data/clips/, expected=len(sentences))`; on `SplitMismatch` print the listing and the hint to adjust `--min-silence` / `--threshold-db` (both CLI flags) or re-record. Noise files are copied as `noise1.wav`….
- [ ] **Step 2:** `python -m bench run` → runs all five configurations over clips + noise, saves raw outputs to `out/raw.json`, writes `out/report.md` via `build_report`. `--only W-small,SV` to rerun a subset (merges into existing `raw.json`).
- [ ] **Step 3:** Run on the user's recordings. Listen to two random clips (`afplay`) to confirm clip N matches sentence N.
- [ ] **Step 4:** Append to the spec a "## Results" section: the summary table, the notable misses, a recommendation (winner, or none good enough), and what the on-device step should measure next. Update the TODO entry with a one-line result and link. No personal audio or full transcripts committed beyond the table and quoted misses.
- [ ] **Step 5:** Commit `docs(asr-bench): bake-off results`. Report to the user in Chinese.

### Task 7 (optional): Apple baseline

- [ ] Try a small Swift script (`scripts/apple_baseline.swift`) using `SFSpeechRecognizer(locale: zh-CN)` with `requiresOnDeviceRecognition = true` on the clips, writing results in the `raw.json` shape under id `APPLE`. If on-device zh-CN is unavailable on this Mac or speech-recognition permission cannot be granted to a CLI process, stop, note it in the results section, and move on. Do not spend more than one attempt at fixing permissions.
