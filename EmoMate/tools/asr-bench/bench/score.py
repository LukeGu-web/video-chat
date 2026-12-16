"""Keyword hit counting and character error rate, both on normalized text."""

from pathlib import Path

from bench.normalize import normalize


def load_vocab(path: Path) -> list[str]:
    terms = []
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line and not line.startswith("#"):
            terms.append(line)
    return terms


def keyword_hits(ref: str, hyp: str, vocab: list[str]) -> list[tuple[str, int, int]]:
    """(term, occurrences in ref, hits) for every term that appears in ref."""
    n_ref, n_hyp = normalize(ref), normalize(hyp)
    out = []
    for term in vocab:
        key = normalize(term)
        occurrences = n_ref.count(key)
        if occurrences:
            out.append((term, occurrences, min(occurrences, n_hyp.count(key))))
    return out


def _levenshtein(a: str, b: str) -> int:
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
        prev = cur
    return prev[-1]


def cer(ref: str, hyp: str) -> float:
    n_ref, n_hyp = normalize(ref), normalize(hyp)
    if not n_ref:
        return 0.0 if not n_hyp else 1.0
    return _levenshtein(n_ref, n_hyp) / len(n_ref)
