"""Word-to-target alignment guardrail and character width priors.

Aligns segmented word crops against expected activity target words using HTR
transcriptions (when available) and relative width priors (in stub mode) so
merged words or stray phantom boxes never cause off-by-one domino shifts in
diagnostic letter labels.
"""

from dataclasses import dataclass
from typing import Callable, Literal, Optional, Sequence

import numpy as np

from app.ml.htr import levenshtein_similarity

MatchType = Literal["matched", "merged", "unmatched"]

# Relative horizontal advance weights for cursive characters (normalized ~1.0 = 'a'/'e'/'n')
CHAR_WIDTH_PRIORS: dict[str, float] = {
    "i": 0.48,
    "l": 0.55,
    "t": 0.62,
    "f": 0.72,
    "j": 0.55,
    "r": 0.75,
    "s": 0.85,
    "c": 0.85,
    "e": 0.88,
    "a": 0.98,
    "o": 0.95,
    "u": 0.98,
    "n": 1.00,
    "v": 0.92,
    "x": 0.95,
    "z": 0.92,
    "b": 1.02,
    "d": 1.02,
    "g": 1.02,
    "h": 1.05,
    "k": 1.02,
    "p": 1.02,
    "q": 1.02,
    "y": 1.00,
    "m": 1.52,
    "w": 1.48,
    ".": 0.32,
    ",": 0.32,
    "!": 0.38,
    "?": 0.65,
    "'": 0.28,
    "-": 0.50,
}


def char_width_prior(ch: str) -> float:
    """Return relative cursive advance weight for a character."""
    if not ch:
        return 1.0
    if ch in CHAR_WIDTH_PRIORS:
        return CHAR_WIDTH_PRIORS[ch]
    low = ch.lower()
    base = CHAR_WIDTH_PRIORS.get(low, 1.0)
    if ch.isupper():
        return base * 1.25
    return base


def word_width_prior(word: str) -> float:
    """Sum relative cursive character width weights for a word."""
    return max(0.3, sum(char_width_prior(ch) for ch in word))


@dataclass
class WordAlignment:
    """Alignment outcome for a single segmented word crop."""

    crop_index: int
    target_word: Optional[str]
    target_indices: list[int]
    match_type: MatchType
    similarity: float


def _width_compatibility(crop_w: float, expected_prior: float, px_per_unit: float) -> float:
    """Return width similarity in [0.0, 1.0] based on log-ratio distance."""
    expected_w = max(1.0, expected_prior * px_per_unit)
    actual_w = max(1.0, crop_w)
    log_diff = abs(float(np.log2(actual_w / expected_w)))
    return max(0.0, 1.0 - min(1.0, log_diff / 1.2))


def _run_dp_alignment(
    n: int,
    target_words: Sequence[str],
    skip_penalty: float,
    score_single: Callable[[int, int], tuple[float, float, bool]],
    score_merge: Callable[[int, int], Optional[tuple[float, float]]],
) -> list[WordAlignment]:
    """Run Needleman-Wunsch sequence alignment with 1->1, 1->2 merge, and skip transitions."""
    m = len(target_words)
    neg_inf = -1e9
    dp = [[neg_inf] * (m + 1) for _ in range(n + 1)]
    back: list[list[Optional[tuple[int, int, str, float]]]] = [
        [None] * (m + 1) for _ in range(n + 1)
    ]
    dp[0][0] = 0.0

    for i in range(n + 1):
        for j in range(m + 1):
            curr = dp[i][j]
            if curr <= neg_inf / 2:
                continue

            if i < n and curr + skip_penalty > dp[i + 1][j]:
                dp[i + 1][j] = curr + skip_penalty
                back[i + 1][j] = (i, j, "skip_crop", 0.0)

            if j < m and curr + skip_penalty > dp[i][j + 1]:
                dp[i][j + 1] = curr + skip_penalty
                back[i][j + 1] = (i, j, "skip_target", 0.0)

            if i < n and j < m:
                step_score, sim, accepted = score_single(i, j)
                kind = "match" if accepted else "weak_match"
                if curr + step_score > dp[i + 1][j + 1]:
                    dp[i + 1][j + 1] = curr + step_score
                    back[i + 1][j + 1] = (i, j, kind, sim)

            if i < n and j + 1 < m:
                merged = score_merge(i, j)
                if merged is not None:
                    step_score, sim_merged = merged
                    if curr + step_score > dp[i + 1][j + 2]:
                        dp[i + 1][j + 2] = curr + step_score
                        back[i + 1][j + 2] = (i, j, "merge", sim_merged)

    alignments: dict[int, WordAlignment] = {}
    ci, cj = n, m
    while ci > 0 or cj > 0:
        step = back[ci][cj]
        if step is None:
            break
        pi, pj, kind, sim = step
        if kind == "match":
            alignments[pi] = WordAlignment(
                crop_index=pi,
                target_word=target_words[pj],
                target_indices=[pj],
                match_type="matched",
                similarity=round(sim, 3),
            )
        elif kind == "merge":
            alignments[pi] = WordAlignment(
                crop_index=pi,
                target_word=None,
                target_indices=[pj, pj + 1],
                match_type="merged",
                similarity=round(sim, 3),
            )
        elif kind in ("skip_crop", "weak_match"):
            alignments[pi] = WordAlignment(
                crop_index=pi,
                target_word=None,
                target_indices=[],
                match_type="unmatched",
                similarity=round(sim, 3),
            )
        ci, cj = pi, pj

    return [
        alignments.get(
            idx,
            WordAlignment(
                crop_index=idx,
                target_word=None,
                target_indices=[],
                match_type="unmatched",
                similarity=0.0,
            ),
        )
        for idx in range(n)
    ]


def _align_with_htr(
    bboxes: Sequence[Sequence[int]],
    target_words: Sequence[str],
    transcriptions: Sequence[str],
) -> list[WordAlignment]:
    """Needleman-Wunsch alignment using cursive-aware HTR similarity + 1->2 merge support."""
    n = len(bboxes)
    crop_widths = [float(max(1, b[2])) for b in bboxes]
    target_priors = [word_width_prior(w) for w in target_words]
    px_per_unit = sum(crop_widths) / max(1e-6, sum(target_priors))

    def score_single(i: int, j: int) -> tuple[float, float, bool]:
        trans = transcriptions[i].strip()
        sim = levenshtein_similarity(trans, target_words[j]) if trans else 0.0
        w_compat = _width_compatibility(crop_widths[i], target_priors[j], px_per_unit)
        if sim >= 0.35:
            return sim + 0.12 * w_compat, sim, True
        return -0.45, sim, False

    def score_merge(i: int, j: int) -> Optional[tuple[float, float]]:
        trans = transcriptions[i].strip()
        if not trans:
            return None
        merged_tgt = target_words[j] + target_words[j + 1]
        sim_merged = levenshtein_similarity(trans, merged_tgt)
        sim_first = levenshtein_similarity(trans, target_words[j])
        sim_second = levenshtein_similarity(trans, target_words[j + 1])
        if sim_merged >= 0.55 and sim_merged > max(sim_first, sim_second) + 0.08:
            w_compat = _width_compatibility(
                crop_widths[i], target_priors[j] + target_priors[j + 1], px_per_unit
            )
            return (1.65 * sim_merged) + 0.15 * w_compat, sim_merged
        return None

    dp_result = _run_dp_alignment(n, target_words, -0.18, score_single, score_merge)

    # When segmented word count matches target count, no 1->2 merge was detected,
    # widths fit in-order, and >=50% of words match in-place, preserve 1-to-1 mapping
    # so isolated HTR loop confusions (e.g. 'am'/'an' or 'name') keep their letter zones.
    if n == len(target_words) and not any(a.match_type == "merged" for a in dp_result):
        ratios = [crop_widths[i] / max(1.0, target_priors[i] * px_per_unit) for i in range(n)]
        in_place_sims = [
            levenshtein_similarity(transcriptions[i].strip(), target_words[i])
            if transcriptions[i].strip()
            else 0.0
            for i in range(n)
        ]
        in_place_hits = sum(1 for s in in_place_sims if s >= 0.35)
        if max(ratios) < 1.85 and min(ratios) > 0.45 and in_place_hits >= max(1, n // 2):
            return [
                WordAlignment(
                    crop_index=i,
                    target_word=target_words[i],
                    target_indices=[i],
                    match_type="matched",
                    similarity=round(in_place_sims[i], 3),
                )
                for i in range(n)
            ]

    return dp_result


def _align_with_widths(
    bboxes: Sequence[Sequence[int]],
    target_words: Sequence[str],
) -> list[WordAlignment]:
    """Width-prior DP fallback when HTR is in stub mode."""
    n = len(bboxes)
    m = len(target_words)
    crop_widths = [float(max(1, b[2])) for b in bboxes]
    target_priors = [word_width_prior(w) for w in target_words]
    px_per_unit = sum(crop_widths) / max(1e-6, sum(target_priors))

    # When counts match in stub mode, preserve 1-to-1 unless there's an extreme merged+extra outlier
    if n == m:
        ratios = [crop_widths[i] / max(1.0, target_priors[i] * px_per_unit) for i in range(n)]
        if max(ratios) < 1.85 and min(ratios) > 0.45:
            return [
                WordAlignment(
                    crop_index=i,
                    target_word=target_words[i],
                    target_indices=[i],
                    match_type="matched",
                    similarity=round(
                        _width_compatibility(crop_widths[i], target_priors[i], px_per_unit), 3
                    ),
                )
                for i in range(n)
            ]

    def score_single(i: int, j: int) -> tuple[float, float, bool]:
        compat = _width_compatibility(crop_widths[i], target_priors[j], px_per_unit)
        if compat >= 0.35:
            return compat, compat, True
        return -0.35, compat, False

    def score_merge(i: int, j: int) -> Optional[tuple[float, float]]:
        merged_prior = target_priors[j] + target_priors[j + 1]
        compat_merged = _width_compatibility(crop_widths[i], merged_prior, px_per_unit)
        compat_single = _width_compatibility(crop_widths[i], target_priors[j], px_per_unit)
        if compat_merged >= 0.55 and compat_merged > compat_single + 0.12:
            return 1.6 * compat_merged, compat_merged
        return None

    return _run_dp_alignment(n, target_words, -0.15, score_single, score_merge)


def align_words_to_targets(
    word_bboxes: Sequence[Sequence[int]],
    target_words: Sequence[str],
    transcriptions: Optional[Sequence[str]] = None,
) -> list[WordAlignment]:
    """Align segmented word crops to expected target words without off-by-one domino shifts.

    Uses HTR sequence alignment when non-empty transcriptions are available, and
    falls back to relative width-prior alignment when HTR is in stub mode.
    """
    n = len(word_bboxes)
    if n == 0:
        return []
    if not target_words:
        return [
            WordAlignment(
                crop_index=i,
                target_word=None,
                target_indices=[],
                match_type="unmatched",
                similarity=0.0,
            )
            for i in range(n)
        ]

    has_htr = (
        transcriptions is not None
        and len(transcriptions) == n
        and any(bool(t and t.strip()) for t in transcriptions)
    )
    if has_htr and transcriptions is not None:
        return _align_with_htr(word_bboxes, target_words, transcriptions)
    return _align_with_widths(word_bboxes, target_words)
