"""CLI: `python -m bench prepare` splits the recordings, `python -m bench run` runs the models and writes out/report.md."""

import argparse
import json
import sys
from pathlib import Path

from bench.audio import SplitMismatch, split_recording, to_wav16k
from bench.report import build_report
from bench.score import load_vocab

ROOT = Path(__file__).resolve().parent.parent
CONFIGS = ["W-small", "W-small+P", "SV", "ZF", "ZF+H"]
SV_DIR = "models/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17"
ZF_DIR = "models/sherpa-onnx-streaming-zipformer-bilingual-zh-en-2023-02-20"
WHISPER_DIR = "models/faster-whisper-small"


def build_prompt(vocab: list[str]) -> str:
    return "以下是普通话的句子，可能提到：" + "、".join(vocab) + "。"


def _sentences(root: Path) -> list[str]:
    """data/sentences.txt (what this recording actually contains) wins over the committed list."""
    path = root / "data" / "sentences.txt"
    if not path.exists():
        path = root / "sentences.txt"
    return [l.strip() for l in path.read_text(encoding="utf-8").splitlines() if l.strip()]


def prepare(root: Path, min_silence_s: float = 0.8, threshold_db: float = -40.0) -> None:
    raw, wav_dir, clips = root / "data" / "raw", root / "data" / "wav", root / "data" / "clips"
    for old in clips.glob("*.wav") if clips.exists() else []:
        old.unlink()
    # Results from an earlier recording must never be scored against the new clips
    (root / "out" / "raw.json").unlink(missing_ok=True)
    sources = sorted([*raw.glob("*.m4a"), *raw.glob("*.wav")])
    for src in sources:
        to_wav16k(src, wav_dir / f"{src.stem}.wav")
    split_recording(wav_dir / "sentences.wav", clips, expected=len(_sentences(root)),
                    min_silence_s=min_silence_s, threshold_db=threshold_db)
    for noise in sorted(wav_dir.glob("noise*.wav")):
        (clips / noise.name).write_bytes(noise.read_bytes())


def run(root: Path, only: list[str]) -> Path:
    from bench import runners

    clips_dir = root / "data" / "clips"
    clip_wavs = sorted(clips_dir.glob("clip_*.wav"))
    noise_wavs = sorted(clips_dir.glob("noise*.wav"))
    wavs = clip_wavs + noise_wavs
    if not clip_wavs:
        sys.exit("no clips in data/clips — run `python -m bench prepare` first")
    vocab = load_vocab(root / "vocab.txt")
    jobs = {
        "W-small": lambda: runners.run_whisper(wavs, root / WHISPER_DIR, None),
        "W-small+P": lambda: runners.run_whisper(wavs, root / WHISPER_DIR, build_prompt(vocab)),
        "SV": lambda: runners.run_sensevoice(wavs, root / SV_DIR),
        "ZF": lambda: runners.run_zipformer(wavs, root / ZF_DIR, None),
        "ZF+H": lambda: runners.run_zipformer(wavs, root / ZF_DIR, vocab),
    }
    out_dir = root / "out"
    out_dir.mkdir(exist_ok=True)
    raw_path = out_dir / "raw.json"
    results = json.loads(raw_path.read_text(encoding="utf-8")) if raw_path.exists() else {}
    for config in only:
        print(f"running {config} on {len(wavs)} clips…", flush=True)
        results[config] = jobs[config]()
        raw_path.write_text(json.dumps(results, ensure_ascii=False, indent=2), encoding="utf-8")
    ordered = {c: results[c] for c in [*CONFIGS, *sorted(set(results) - set(CONFIGS))] if c in results}
    try:
        report = build_report(_sentences(root), [p.stem for p in clip_wavs], [p.stem for p in noise_wavs], ordered, vocab)
    except ValueError as e:
        sys.exit(str(e))
    report_path = out_dir / "report.md"
    report_path.write_text(report, encoding="utf-8")
    return report_path


def main() -> None:
    parser = argparse.ArgumentParser(prog="bench")
    sub = parser.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("prepare")
    p.add_argument("--min-silence", type=float, default=0.8)
    p.add_argument("--threshold-db", type=float, default=-40.0)
    r = sub.add_parser("run")
    r.add_argument("--only", default=",".join(CONFIGS), help="comma-separated config ids")
    args = parser.parse_args()
    if args.cmd == "prepare":
        try:
            prepare(ROOT, args.min_silence, args.threshold_db)
        except SplitMismatch as e:
            sys.exit(f"{e}\n\n调整 --min-silence / --threshold-db 再试，或者重录。")
        print("clips ready in data/clips")
    else:
        only = [c.strip() for c in args.only.split(",") if c.strip()]
        unknown = set(only) - set(CONFIGS)
        if unknown:
            sys.exit(f"unknown config(s): {', '.join(sorted(unknown))}; choose from {', '.join(CONFIGS)}")
        print(f"report: {run(ROOT, only)}")


if __name__ == "__main__":
    main()
