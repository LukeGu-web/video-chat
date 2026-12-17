from bench.normalize import normalize


def test_normalize_case_space_punct():
    assert normalize("Git Hub，好的！") == "github好的"


def test_normalize_traditional():
    assert normalize("幫我開郵件") == "帮我开邮件"


def test_normalize_keeps_apostrophe_free_brand():
    # Apostrophes are punctuation, so McDonald's and McDonalds compare equal
    assert normalize("McDonald's") == normalize("mcdonalds")
