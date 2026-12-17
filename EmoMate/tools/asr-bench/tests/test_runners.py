import pytest

from bench.runners import MissingModel, run_sensevoice, run_whisper, run_zipformer


def test_missing_model_named(tmp_path):
    with pytest.raises(MissingModel, match="faster-whisper-small/model.bin"):
        run_whisper([], tmp_path / "faster-whisper-small", None)


def test_truncated_model(tmp_path):
    (tmp_path / "model.int8.onnx").write_bytes(b"x" * 10)
    (tmp_path / "tokens.txt").write_text("a 0")
    with pytest.raises(MissingModel, match="model.int8.onnx"):
        run_sensevoice([], tmp_path)


def test_zipformer_missing_dir_named(tmp_path):
    with pytest.raises(MissingModel, match="encoder"):
        run_zipformer([], tmp_path / "nope", None)


def test_hotword_lines_uppercase_latin_keep_chinese():
    from bench.runners import hotword_lines
    assert hotword_lines(["GitHub", "David Jones", "小红书", "McDonald's"]) == "GITHUB\nDAVID JONES\n小红书\nMCDONALDS\n"


def test_pick_prefers_float_weights(tmp_path):
    # The int8 bilingual zipformer repeats characters (今天天天气); the float one does not
    from bench.runners import _pick
    for name in ("encoder-epoch-99-avg-1.int8.onnx", "encoder-epoch-99-avg-1.onnx"):
        with open(tmp_path / name, "wb") as f:
            f.truncate(2_000_000)
    assert _pick(tmp_path, "encoder").name == "encoder-epoch-99-avg-1.onnx"
