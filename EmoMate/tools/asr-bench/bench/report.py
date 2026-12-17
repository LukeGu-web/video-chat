"""Markdown report: summary table per configuration, then the sentences each one got wrong."""

from bench.normalize import normalize
from bench.score import cer, keyword_hits

Result = dict[str, dict[str, str]]


def invented(hyp: str) -> bool:
    return normalize(hyp) != ""


def build_report(
    refs: list[str],
    clip_names: list[str],
    noise_names: list[str],
    results: Result,
    vocab: list[str],
) -> str:
    if len(refs) != len(clip_names):
        raise ValueError(
            f"{len(refs)} sentences but {len(clip_names)} clips: rerun `python -m bench prepare` "
            "or fix data/sentences.txt"
        )
    summary = [
        "| 配置 | 关键词命中 | 平均字错率 | 噪音编句子 |",
        "|------|-----------|-----------|-----------|",
    ]
    details = []
    for config, outputs in results.items():
        total = hits = 0
        cers = []
        misses = []
        for ref, name in zip(refs, clip_names):
            hyp = outputs.get(name, "")
            kh = keyword_hits(ref, hyp, vocab)
            total += sum(n for _, n, _ in kh)
            hits += sum(h for _, _, h in kh)
            cers.append(cer(ref, hyp))
            missed = [term for term, n, h in kh if h < n]
            if missed:
                misses.append(f"- {name} 漏了 {', '.join(missed)}\n  - 原句：{ref}\n  - 识别：{hyp}")
        noise_hits = [(n, outputs.get(n, "")) for n in noise_names if invented(outputs.get(n, ""))]
        hit_pct = 100.0 * hits / total if total else 0.0
        mean_cer = sum(cers) / len(cers) if cers else 0.0
        summary.append(
            f"| {config} | {hit_pct:.1f}% | {mean_cer:.2f} | {len(noise_hits)}/{len(noise_names)} |"
        )
        section = [f"### {config}", ""]
        section += misses or ["- 关键词全部认对"]
        section += [f"- 噪音 {n} 编出：{text}" for n, text in noise_hits]
        details.append("\n".join(section))
    return "# 离线语音识别对比结果\n\n" + "\n".join(summary) + "\n\n## 认错的句子\n\n" + "\n\n".join(details) + "\n"
