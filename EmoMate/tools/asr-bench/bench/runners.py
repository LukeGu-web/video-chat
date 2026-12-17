"""Thin wrappers that run each ASR model over a list of 16 kHz mono WAV files."""

import tempfile
from pathlib import Path

import numpy as np
import soundfile as sf

MIN_WEIGHTS_BYTES = 1_000_000  # anything smaller is a cut-short download


class MissingModel(Exception):
    pass


def _require(path: Path, weights: bool = False) -> Path:
    if not path.is_file():
        raise MissingModel(f"missing model file: {path} (run scripts/setup_models.sh)")
    if weights and path.stat().st_size < MIN_WEIGHTS_BYTES:
        raise MissingModel(f"model file looks truncated: {path} (delete it and rerun scripts/setup_models.sh)")
    return path


def _pick(model_dir: Path, prefix: str) -> Path:
    """Float weights: the int8 bilingual zipformer repeats characters (今天天天气)."""
    found = sorted(p for p in model_dir.glob(f"{prefix}*.onnx") if not p.name.endswith(".int8.onnx"))
    if found:
        return _require(found[0], weights=True)
    raise MissingModel(f"missing model file: {model_dir}/{prefix}*.onnx (run scripts/setup_models.sh)")


def _read(wav: Path) -> np.ndarray:
    samples, sr = sf.read(wav, dtype="float32")
    if sr != 16000:
        raise ValueError(f"{wav} is {sr} Hz, expected 16000")
    return samples


def run_whisper(wavs: list[Path], model_dir: Path, prompt: str | None) -> dict[str, str]:
    """Whisper small via faster-whisper (CTranslate2, int8); Chinese forced, beam search 5."""
    _require(model_dir / "model.bin", weights=True)
    from faster_whisper import WhisperModel

    model = WhisperModel(str(model_dir), device="cpu", compute_type="int8")
    out = {}
    for wav in wavs:
        segments, _ = model.transcribe(
            _read(wav), language="zh", beam_size=5, initial_prompt=prompt,
            condition_on_previous_text=False, vad_filter=False,
        )
        out[wav.stem] = "".join(seg.text for seg in segments).strip()
    return out


def run_sensevoice(wavs: list[Path], model_dir: Path) -> dict[str, str]:
    import sherpa_onnx

    model = _require(model_dir / "model.int8.onnx", weights=True)
    tokens = _require(model_dir / "tokens.txt")
    rec = sherpa_onnx.OfflineRecognizer.from_sense_voice(
        model=str(model), tokens=str(tokens), language="auto", use_itn=False, num_threads=2
    )
    out = {}
    for wav in wavs:
        stream = rec.create_stream()
        stream.accept_waveform(16000, _read(wav))
        rec.decode_stream(stream)
        out[wav.stem] = stream.result.text.strip()
    return out


def hotword_lines(terms: list[str]) -> str:
    """The bilingual zipformer's BPE vocabulary is upper-case and has no apostrophe:
    lower-case Latin letters encode to <unk> and an apostrophe drops the whole line."""
    return "".join(term.upper().replace("'", "") + "\n" for term in terms)


def run_zipformer(wavs: list[Path], model_dir: Path, hotwords: list[str] | None) -> dict[str, str]:
    import sherpa_onnx

    encoder = _pick(model_dir, "encoder")
    decoder = _pick(model_dir, "decoder")
    joiner = _pick(model_dir, "joiner")
    tokens = _require(model_dir / "tokens.txt")
    kwargs = {}
    tmp = None
    if hotwords:
        bpe_vocab = _require(model_dir / "bpe.vocab")
        tmp = tempfile.NamedTemporaryFile("w", suffix=".txt", delete=False, encoding="utf-8")
        tmp.write(hotword_lines(hotwords))
        tmp.close()
        kwargs = dict(
            hotwords_file=tmp.name,
            hotwords_score=2.0,
            modeling_unit="cjkchar+bpe",
            bpe_vocab=str(bpe_vocab),
        )
    try:
        rec = sherpa_onnx.OnlineRecognizer.from_transducer(
            tokens=str(tokens), encoder=str(encoder), decoder=str(decoder), joiner=str(joiner),
            decoding_method="modified_beam_search", num_threads=2, **kwargs,
        )
        out = {}
        for wav in wavs:
            stream = rec.create_stream()
            stream.accept_waveform(16000, _read(wav))
            stream.accept_waveform(16000, np.zeros(8000, dtype=np.float32))
            stream.input_finished()
            while rec.is_ready(stream):
                rec.decode_stream(stream)
            out[wav.stem] = rec.get_result(stream).strip()
        return out
    finally:
        if tmp:
            Path(tmp.name).unlink(missing_ok=True)
