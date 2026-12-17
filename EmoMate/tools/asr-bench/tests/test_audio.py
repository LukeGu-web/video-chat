import numpy as np
import pytest
import soundfile as sf

from bench.audio import SplitMismatch, find_segments, split_recording, to_wav16k

SR = 16000


def tone(seconds: float) -> np.ndarray:
    t = np.arange(int(seconds * SR)) / SR
    return (0.3 * np.sin(2 * np.pi * 440 * t)).astype(np.float32)  # about -10 dBFS


def gap(seconds: float) -> np.ndarray:
    return np.zeros(int(seconds * SR), dtype=np.float32)


def signal(*parts):
    return np.concatenate(parts)


def test_three_bursts_three_segments():
    sig = signal(gap(0.5), tone(1), gap(1.5), tone(1), gap(1.5), tone(1), gap(0.5))
    assert len(find_segments(sig, SR)) == 3


def test_short_gap_merges():
    sig = signal(gap(0.5), tone(1), gap(0.3), tone(1), gap(0.5))
    assert len(find_segments(sig, SR)) == 1


def test_click_dropped():
    sig = signal(gap(0.5), tone(1), gap(1.5), tone(0.1), gap(1.5), tone(1), gap(0.5))
    assert len(find_segments(sig, SR)) == 2


def test_segments_padded_and_clamped():
    sig = signal(tone(1), gap(1.5))
    (start, end), = find_segments(sig, SR)
    assert start == 0
    assert end == pytest.approx(int(1.2 * SR), abs=int(0.03 * SR))


def _wav(tmp_path, n_bursts):
    parts = [gap(0.5)]
    for _ in range(n_bursts):
        parts += [tone(1), gap(1.5)]
    path = tmp_path / "rec.wav"
    sf.write(path, np.concatenate(parts), SR, subtype="PCM_16")
    return path


def test_mismatch_raises_with_listing(tmp_path):
    with pytest.raises(SplitMismatch, match=r"#1 start="):
        split_recording(_wav(tmp_path, 3), tmp_path / "clips", expected=4)


def test_mismatch_writes_nothing(tmp_path):
    with pytest.raises(SplitMismatch):
        split_recording(_wav(tmp_path, 3), tmp_path / "clips", expected=4)
    assert not (tmp_path / "clips").exists()


def test_split_writes_clips(tmp_path):
    clips = split_recording(_wav(tmp_path, 3), tmp_path / "clips", 3)
    assert [p.name for p in clips] == ["clip_001.wav", "clip_002.wav", "clip_003.wav"]
    data, sr = sf.read(clips[0])
    assert sr == SR and 1.0 <= len(data) / SR <= 1.5


def test_to_wav16k_converts_rate_and_channels(tmp_path):
    src = tmp_path / "in.wav"
    stereo = np.stack([tone(0.5), tone(0.5)], axis=1)
    sf.write(src, stereo, 32000, subtype="PCM_16")
    dst = tmp_path / "out" / "o.wav"
    to_wav16k(src, dst)
    info = sf.info(dst)
    assert (info.samplerate, info.channels, info.subtype) == (16000, 1, "PCM_16")
