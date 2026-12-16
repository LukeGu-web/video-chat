import pytest

from bench.score import cer, keyword_hits, load_vocab


def test_keyword_hit_spaced_upper():
    assert keyword_hits("给David Jones回信", "给DAVID JONES回信", ["David Jones"]) == [("David Jones", 1, 1)]


def test_keyword_hit_joined():
    assert keyword_hits("给David Jones回信", "给davidjones回信", ["David Jones"]) == [("David Jones", 1, 1)]


def test_keyword_hit_traditional_whisper_output():
    assert keyword_hits("打开Gmail找郵件", "打開 Git Hub", ["GitHub", "Gmail"]) == [("Gmail", 1, 0)]
    assert keyword_hits("打开GitHub", "打開 Git Hub。", ["GitHub"]) == [("GitHub", 1, 1)]


def test_keyword_miss():
    assert keyword_hits("打开GitHub", "打开g哈", ["GitHub", "Gmail"]) == [("GitHub", 1, 0)]


def test_keyword_repeat_capped():
    assert keyword_hits("Gmail和Gmail", "gmail gmail gmail", ["Gmail"]) == [("Gmail", 2, 2)]


def test_cer():
    assert cer("打开github", "打开g哈") == pytest.approx(5 / 8)
    assert cer("", "") == 0.0
    assert cer("", "多余") == 1.0


def test_load_vocab_skips_comments_and_blanks(tmp_path):
    p = tmp_path / "v.txt"
    p.write_text("# comment\nGitHub\n\n  David Jones  \n", encoding="utf-8")
    assert load_vocab(p) == ["GitHub", "David Jones"]
