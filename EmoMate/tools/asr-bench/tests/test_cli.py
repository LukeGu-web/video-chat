import numpy as np
import pytest
import soundfile as sf

from bench.__main__ import build_prompt, prepare
from bench.audio import SplitMismatch
from tests.test_audio import gap, tone

SR = 16000


def test_build_prompt():
    assert build_prompt(["GitHub", "David Jones"]) == "以下是普通话的句子，可能提到：GitHub、David Jones。"


def _root(tmp_path, n_bursts, sentences):
    raw = tmp_path / "data" / "raw"
    raw.mkdir(parents=True)
    parts = [gap(0.5)]
    for _ in range(n_bursts):
        parts += [tone(1), gap(1.5)]
    sf.write(raw / "sentences.wav", np.concatenate(parts), 44100 // 2, subtype="PCM_16")
    sf.write(raw / "noise1.wav", gap(1.0), SR, subtype="PCM_16")
    (tmp_path / "sentences.txt").write_text("\n".join(sentences) + "\n", encoding="utf-8")
    return tmp_path


def test_prepare_splits_and_copies_noise(tmp_path):
    root = _root(tmp_path, 2, ["一", "二"])
    prepare(root)
    clips = sorted(p.name for p in (root / "data" / "clips").glob("*.wav"))
    assert clips == ["clip_001.wav", "clip_002.wav", "noise1.wav"]
    assert sf.info(root / "data" / "clips" / "clip_001.wav").samplerate == 16000


def test_prepare_mismatch_raises(tmp_path):
    root = _root(tmp_path, 2, ["一", "二", "三"])
    with pytest.raises(SplitMismatch):
        prepare(root)


def test_prepare_clears_stale_clips(tmp_path):
    root = _root(tmp_path, 2, ["一", "二"])
    stale = root / "data" / "clips"
    stale.mkdir(parents=True)
    (stale / "clip_009.wav").write_bytes(b"old")
    prepare(root)
    assert not (stale / "clip_009.wav").exists()


def test_prepare_uses_per_recording_sentences(tmp_path):
    # data/sentences.txt overrides the committed list when a line was skipped while recording
    root = _root(tmp_path, 2, ["一", "二", "三"])
    (root / "data" / "sentences.txt").write_text("一\n三\n", encoding="utf-8")
    prepare(root)
    assert len(list((root / "data" / "clips").glob("clip_*.wav"))) == 2


def test_prepare_drops_old_results(tmp_path):
    root = _root(tmp_path, 2, ["一", "二"])
    old = root / "out" / "raw.json"
    old.parent.mkdir()
    old.write_text("{}")
    prepare(root)
    assert not old.exists()
