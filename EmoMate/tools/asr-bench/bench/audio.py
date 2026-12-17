"""Convert phone recordings to 16 kHz mono WAV and split one long recording into sentence clips."""

import shutil
import subprocess
from pathlib import Path

import numpy as np
import soundfile as sf

FRAME_S = 0.03


class SplitMismatch(Exception):
    def __init__(self, segments: list[tuple[int, int]], sr: int, expected: int):
        self.segments = segments
        lines = [
            f"#{i} start={s / sr:.2f}s dur={(e - s) / sr:.2f}s"
            for i, (s, e) in enumerate(segments, 1)
        ]
        super().__init__(
            f"found {len(segments)} segments, expected {expected}:\n" + "\n".join(lines)
        )


def _ffmpeg() -> str:
    """System ffmpeg if present, else the static binary bundled with imageio-ffmpeg."""
    found = shutil.which("ffmpeg")
    if found:
        return found
    try:
        import imageio_ffmpeg
    except ImportError as e:
        raise RuntimeError("ffmpeg not found; run `uv sync`") from e
    return imageio_ffmpeg.get_ffmpeg_exe()


def to_wav16k(src: Path, dst: Path) -> None:
    ffmpeg = _ffmpeg()
    dst.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        [ffmpeg, "-y", "-loglevel", "error", "-i", str(src),
         "-ac", "1", "-ar", "16000", "-sample_fmt", "s16", str(dst)],
        check=True,
    )


def find_segments(
    samples: np.ndarray,
    sr: int,
    min_silence_s: float = 0.8,
    threshold_db: float = -40.0,
    pad_s: float = 0.2,
    min_speech_s: float = 0.4,
) -> list[tuple[int, int]]:
    """Speech segments as (start, end) sample indices, split where silence lasts >= min_silence_s."""
    frame = int(FRAME_S * sr)
    n_frames = len(samples) // frame
    if n_frames == 0:
        return []
    frames = samples[: n_frames * frame].reshape(n_frames, frame).astype(np.float64)
    rms = np.sqrt(np.mean(frames**2, axis=1))
    db = 20 * np.log10(np.maximum(rms, 1e-10))
    loud = db > threshold_db

    # Runs of loud frames, merged across short silences
    runs: list[list[int]] = []
    min_gap = int(np.ceil(min_silence_s / FRAME_S))
    for i, is_loud in enumerate(loud):
        if not is_loud:
            continue
        if runs and i - runs[-1][1] - 1 < min_gap:
            runs[-1][1] = i
        else:
            runs.append([i, i])

    pad = int(pad_s * sr)
    out = []
    for first, last in runs:
        start, end = first * frame, (last + 1) * frame
        if (end - start) / sr < min_speech_s:
            continue
        out.append((max(0, start - pad), min(len(samples), end + pad)))
    return out


def split_recording(
    wav: Path,
    out_dir: Path,
    expected: int,
    min_silence_s: float = 0.8,
    threshold_db: float = -40.0,
) -> list[Path]:
    samples, sr = sf.read(wav, dtype="float32")
    if samples.ndim > 1:
        samples = samples.mean(axis=1)
    segments = find_segments(samples, sr, min_silence_s=min_silence_s, threshold_db=threshold_db)
    if len(segments) != expected:
        raise SplitMismatch(segments, sr, expected)
    out_dir.mkdir(parents=True, exist_ok=True)
    paths = []
    for i, (s, e) in enumerate(segments, 1):
        path = out_dir / f"clip_{i:03d}.wav"
        sf.write(path, samples[s:e], sr, subtype="PCM_16")
        paths.append(path)
    return paths
