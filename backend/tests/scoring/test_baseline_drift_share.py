"""Baseline alignment must not stay perfect when individual words visibly drift."""

import pytest

from app.cv.features.baseline import BASELINE_DRIFT_THRESHOLD, compute_drift_share
from app.cv.models import AggregateMetrics, MetricSummary
from app.diagnostic import rules
from app.scoring.provider import (
    LETTER_GAP_TARGET_RATIO,
    SIZE_RATIO_TARGET,
    SLANT_TARGET_DEG,
    WORD_GAP_TARGET_RATIO,
    CalibratedScoreProvider,
)


def _aggregate(drift_share: float | None) -> AggregateMetrics:
    # Mean/std sit inside both tolerance plateaus, so the legacy formula yields 100.
    return AggregateMetrics(
        slant=MetricSummary(mean=SLANT_TARGET_DEG, std=1.0),
        word_spacing=MetricSummary(mean=WORD_GAP_TARGET_RATIO, std=0.1),
        letter_spacing=MetricSummary(mean=LETTER_GAP_TARGET_RATIO, std=0.02),
        baseline_deviation=MetricSummary(mean=0.04, std=0.03),
        size_consistency=MetricSummary(mean=SIZE_RATIO_TARGET, std=0.02),
        baseline_drift_share=drift_share,
    )


def test_drift_threshold_is_shared_with_diagnostic_alerts():
    assert rules.BASELINE_DRIFT_THRESHOLD == BASELINE_DRIFT_THRESHOLD


def test_drift_share_counts_words_beyond_alert_threshold():
    devs = [0.02, 0.03, 0.10, 0.11, 0.30]
    # 0.10 is not flagged (alert uses strict >), 0.11 and 0.30 are.
    assert compute_drift_share(devs) == pytest.approx(0.4)


def test_drift_share_is_none_without_words():
    assert compute_drift_share([]) is None


def test_one_flagged_word_prevents_perfect_score():
    scores = CalibratedScoreProvider().compute_scores(_aggregate(1 / 12), ml_result=80.0)
    assert scores.baseline_alignment_score == pytest.approx(91.67, abs=0.01)


def test_no_flagged_words_keeps_perfect_score():
    scores = CalibratedScoreProvider().compute_scores(_aggregate(0.0), ml_result=80.0)
    assert scores.baseline_alignment_score == 100.0


def test_legacy_rows_without_drift_share_are_unchanged():
    scores = CalibratedScoreProvider().compute_scores(_aggregate(None), ml_result=80.0)
    assert scores.baseline_alignment_score == 100.0


def test_backfill_row_reads_drift_share_from_raw_output():
    row = {
        "slant_mean": SLANT_TARGET_DEG,
        "word_spacing_mean": WORD_GAP_TARGET_RATIO,
        "letter_spacing_mean": LETTER_GAP_TARGET_RATIO,
        "baseline_deviation_mean": 0.04,
        "baseline_deviation_std": 0.03,
        "size_consistency_mean": SIZE_RATIO_TARGET,
        "letter_formation_mean": 80.0,
        "raw_output": {"aggregate": {"baseline_drift_share": 0.25}},
    }
    scores = CalibratedScoreProvider().compute_scores(row)
    assert scores.baseline_alignment_score == pytest.approx(75.0)
