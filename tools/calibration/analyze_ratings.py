#!/usr/bin/env python3
"""Summarize a small VOXA expert-calibration pilot.

Inputs
------
ratings.csv:
    sample_id,rater_id,task_id,overall_1_5,confidence_1_5,notes
scores.csv:
    sample_id,task_id,voxa_score

The teacher 1-5 ratings are mapped to 0-100 with (mean - 1) / 4 * 100 for
comparison with VOXA's 0-100 scores. The script uses only the Python standard
library so it works in a plain Python 3.10+ environment.

This is a measurement-quality helper, not a medical or psychometric
certification tool. Small pilot samples are noisy; inspect the raw ratings.
"""

from __future__ import annotations

import argparse
import csv
import math
import statistics
import sys
from collections import defaultdict

TASKS = {
    "breath": "气息与支撑",
    "resonance": "共鸣与咬字",
    "closure": "声带与闭合",
    "pitch": "音调",
}


def read_csv(path):
    with open(path, "r", encoding="utf-8-sig", newline="") as handle:
        return list(csv.DictReader(handle))


def to_float(value):
    try:
        return float(str(value).strip())
    except (TypeError, ValueError):
        return None


def pearson(xs, ys):
    if len(xs) < 2:
        return None
    mean_x = statistics.fmean(xs)
    mean_y = statistics.fmean(ys)
    dx = [x - mean_x for x in xs]
    dy = [y - mean_y for y in ys]
    denominator = math.sqrt(sum(v * v for v in dx) * sum(v * v for v in dy))
    if denominator <= 1e-12:
        return None
    return sum(a * b for a, b in zip(dx, dy)) / denominator


def rank(values):
    indexed = sorted(enumerate(values), key=lambda item: item[1])
    result = [0.0] * len(values)
    i = 0
    while i < len(indexed):
        j = i
        while j + 1 < len(indexed) and indexed[j + 1][1] == indexed[i][1]:
            j += 1
        average_rank = (i + j) / 2 + 1
        for k in range(i, j + 1):
            result[indexed[k][0]] = average_rank
        i = j + 1
    return result


def spearman(xs, ys):
    if len(xs) < 2:
        return None
    return pearson(rank(xs), rank(ys))


def icc_2k(matrix):
    """ICC(2,k), average-rater absolute agreement, two-way random effects.

    matrix: rows = samples, columns = raters, all cells present, n>=2, k>=2.
    """
    n = len(matrix)
    k = len(matrix[0]) if n else 0
    if n < 2 or k < 2:
        return None
    grand = sum(sum(row) for row in matrix) / (n * k)
    row_means = [sum(row) / k for row in matrix]
    column_means = [sum(matrix[i][j] for i in range(n)) / n for j in range(k)]
    ss_total = sum((value - grand) ** 2 for row in matrix for value in row)
    ss_rows = k * sum((mean - grand) ** 2 for mean in row_means)
    ss_cols = n * sum((mean - grand) ** 2 for mean in column_means)
    ss_error = ss_total - ss_rows - ss_cols
    if ss_error < -1e-9:
        return None
    ms_rows = ss_rows / (n - 1)
    ms_cols = ss_cols / (k - 1)
    ms_error = max(0.0, ss_error / ((n - 1) * (k - 1)))
    denominator = ms_rows + (ms_cols - ms_error) / n
    if abs(denominator) <= 1e-12:
        return None
    return (ms_rows - ms_error) / denominator


def load_scores(path):
    rows = read_csv(path)
    required = {"sample_id", "task_id", "voxa_score"}
    if not rows or not required.issubset(rows[0]):
        raise ValueError("scores.csv 需要列：sample_id,task_id,voxa_score")
    scores = {}
    for row in rows:
        sample_id = (row.get("sample_id") or "").strip()
        task_id = (row.get("task_id") or "").strip()
        score = to_float(row.get("voxa_score"))
        if not sample_id or not task_id or score is None:
            continue
        scores[(sample_id, task_id)] = score
    return scores


def load_ratings(path):
    rows = read_csv(path)
    required = {"sample_id", "rater_id", "task_id", "overall_1_5"}
    if not rows or not required.issubset(rows[0]):
        raise ValueError("ratings.csv 需要列：sample_id,rater_id,task_id,overall_1_5")
    ratings = defaultdict(list)
    for row in rows:
        sample_id = (row.get("sample_id") or "").strip()
        rater_id = (row.get("rater_id") or "").strip()
        task_id = (row.get("task_id") or "").strip()
        rating = to_float(row.get("overall_1_5"))
        if not sample_id or not rater_id or not task_id or rating is None:
            continue
        if rating < 1 or rating > 5:
            print(
                f"WARNING: {sample_id}/{rater_id} 的 overall_1_5={rating} 超出 1–5，已忽略",
                file=sys.stderr,
            )
            continue
        ratings[(sample_id, task_id)].append((rater_id, rating))
    return ratings


def summarize_task(task_id, scores, ratings):
    samples = sorted(
        {
            sample_id
            for (sample_id, current_task) in scores
            if current_task == task_id
            and (sample_id, task_id) in ratings
            and len(ratings[(sample_id, task_id)]) > 0
        }
    )
    if not samples:
        return None
    voxa_scores = []
    teacher_means = []
    rater_ids = sorted(
        {
            rater_id
            for sample_id in samples
            for rater_id, _ in ratings[(sample_id, task_id)]
        }
    )
    for sample_id in samples:
        entries = ratings[(sample_id, task_id)]
        teacher_mean = statistics.fmean(score for _, score in entries)
        teacher_means.append((teacher_mean - 1) / 4 * 100)
        voxa_scores.append(scores[(sample_id, task_id)])

    # Agreement: use samples rated by every rater in this task (a complete
    # matrix), which is the condition ICC(2,k) expects.
    common_raters = set(rater_ids)
    for sample_id in samples:
        common_raters &= {rater_id for rater_id, _ in ratings[(sample_id, task_id)]}
    common_raters = sorted(common_raters)
    matrix = []
    if len(common_raters) >= 2:
        for sample_id in samples:
            lookup = dict(ratings[(sample_id, task_id)])
            if all(rater_id in lookup for rater_id in common_raters):
                matrix.append([lookup[rater_id] for rater_id in common_raters])
    icc = icc_2k(matrix) if len(matrix) >= 2 and len(common_raters) >= 2 else None
    mae = statistics.fmean(
        abs(voxa - teacher) for voxa, teacher in zip(voxa_scores, teacher_means)
    )
    bias = statistics.fmean(
        voxa - teacher for voxa, teacher in zip(voxa_scores, teacher_means)
    )
    differences = [voxa - teacher for voxa, teacher in zip(voxa_scores, teacher_means)]
    sd_diff = statistics.stdev(differences) if len(differences) > 1 else 0.0
    return {
        "task": task_id,
        "label": TASKS.get(task_id, task_id),
        "n_samples": len(samples),
        "n_raters": len(rater_ids),
        "common_raters": len(common_raters),
        "icc": icc,
        "pearson": pearson(voxa_scores, teacher_means),
        "spearman": spearman(voxa_scores, teacher_means),
        "mae": mae,
        "bias": bias,
        "loa_low": bias - 1.96 * sd_diff,
        "loa_high": bias + 1.96 * sd_diff,
        "warnings": [
            message
            for message in [
                "样本少于 8 条，结果只能作为流程验证" if len(samples) < 8 else None,
                "老师少于 3 位，不宜给出稳定的一致性结论" if len(rater_ids) < 3 else None,
                "没有所有老师都评过的样本，无法计算 ICC(2,k)" if icc is None else None,
            ]
            if message
        ],
    }


def fmt(value, digits=2):
    if value is None:
        return "—"
    if isinstance(value, float):
        return f"{value:.{digits}f}"
    return str(value)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ratings", required=True, help="ratings CSV")
    parser.add_argument("--scores", required=True, help="scores CSV")
    parser.add_argument("--out-md", help="optional Markdown report path")
    args = parser.parse_args()

    scores = load_scores(args.scores)
    ratings = load_ratings(args.ratings)
    summaries = []
    for task_id in ["breath", "resonance", "closure", "pitch"]:
        summary = summarize_task(task_id, scores, ratings)
        if summary:
            summaries.append(summary)
    if not summaries:
        print("没有找到同时出现在 scores.csv 和 ratings.csv 里的样本。", file=sys.stderr)
        return 2

    lines = [
        "# VOXA 小样本专家校准摘要",
        "",
        "> 这是教学层面的配对比较，不是医学或专业嗓音评估。样本量小，相关系数会波动。",
        "",
        "| 项目 | 样本 | 老师 | ICC(2,k) | Spearman ρ | Pearson r | MAE | Bias | 95% LoA |",
        "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |",
    ]
    for summary in summaries:
        loa = f"{summary['loa_low']:.1f} ～ {summary['loa_high']:.1f}"
        lines.append(
            f"| {summary['label']} | {summary['n_samples']} | {summary['n_raters']} | "
            f"{fmt(summary['icc'])} | {fmt(summary['spearman'])} | {fmt(summary['pearson'])} | "
            f"{summary['mae']:.1f} | {summary['bias']:+.1f} | {loa} |"
        )
    lines.append("")
    for summary in summaries:
        if summary["warnings"]:
            lines.append(f"- **{summary['label']}**：" + "；".join(summary["warnings"]))
    lines.append("")
    lines.append(
        "老师平均分由 1–5 分线性映射到 0–100：`(mean - 1) / 4 * 100`。"
        "Bias 为 VOXA 减老师平均；正数表示 VOXA 偏高。"
    )
    lines.append("")
    lines.append(
        "小样本阶段请结合散点图和老师备注判断。调整阈值或权重后，应重新留出独立样本复核。"
    )
    report = "\n".join(lines) + "\n"
    print(report)
    if args.out_md:
        with open(args.out_md, "w", encoding="utf-8") as handle:
            handle.write(report)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
