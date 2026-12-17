from bench.report import build_report, invented


def test_invented():
    assert invented("字幕由Amara.org社区提供")
    assert not invented(" 。，… ")
    assert not invented("")


def test_summary_row():
    md = build_report(["打开GitHub"], ["clip_001"], ["noise1"],
                      {"SV": {"clip_001": "打开github", "noise1": ""}}, ["GitHub"])
    assert "| SV | 100.0% | 0.00 | 0/1 |" in md


def test_miss_listed():
    md = build_report(["打开GitHub"], ["clip_001"], [], {"ZF": {"clip_001": "打开g哈"}}, ["GitHub"])
    assert "打开g哈" in md and "| ZF | 0.0% |" in md


def test_noise_invented_counted_and_shown():
    md = build_report(["好"], ["clip_001"], ["noise1", "noise2"],
                      {"W-small": {"clip_001": "好", "noise1": "谢谢观看", "noise2": " "}}, [])
    assert "| 1/2 |" in md and "谢谢观看" in md


def test_missing_clip_counts_as_empty():
    md = build_report(["打开GitHub"], ["clip_001"], [], {"SV": {}}, ["GitHub"])
    assert "| SV | 0.0% | 1.00 |" in md


def test_count_mismatch_refuses():
    import pytest
    with pytest.raises(ValueError, match="2 sentences but 1 clips"):
        build_report(["一", "二"], ["clip_001"], [], {"SV": {"clip_001": "一"}}, [])
