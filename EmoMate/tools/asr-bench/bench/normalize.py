"""Text normalization shared by every metric: case, punctuation, spaces, traditional -> simplified."""

import unicodedata

from opencc import OpenCC

_t2s = OpenCC("t2s")


def normalize(text: str) -> str:
    kept = "".join(
        ch
        for ch in text
        if not ch.isspace() and not unicodedata.category(ch).startswith(("P", "S"))
    )
    return _t2s.convert(kept).lower()
