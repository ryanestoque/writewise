"""CV Pipeline §6.2: Spacing Regularity Feature Extraction.

Aggregates word-to-word spacing and intra-word (letter) spacing regularity across lines.
"""

from typing import List, Sequence, Tuple

import numpy as np

from app.cv.models import MetricSummary
from app.cv.segmentation import LineSegment

# Minimum normalized gap ratio and relative jump above peers to classify an
# isolated gap as a missing-word chasm (e.g. a filtered short word or margin artifact)
# rather than genuine student spacing.
_CHASM_MIN_RATIO = 4.5
_CHASM_PEER_MULTIPLIER = 2.5


def calc_stats(values: List[float]) -> MetricSummary:
    """Calculate mean and sample standard deviation for a list of values."""
    if not values:
        return MetricSummary(mean=None, std=None)
    if len(values) == 1:
        return MetricSummary(mean=round(float(values[0]), 2), std=0.0)

    mean_val = float(np.mean(values))
    std_val = float(np.std(values, ddof=1))
    return MetricSummary(mean=round(mean_val, 2), std=round(std_val, 2))


def calc_weighted_stats(values: Sequence[float], weights: Sequence[float]) -> MetricSummary:
    """Calculate weighted mean and weighted spread so high-evidence words dominate."""
    if not values:
        return MetricSummary(mean=None, std=None)
    if len(values) == 1:
        return MetricSummary(mean=round(float(values[0]), 2), std=0.0)

    vals = np.asarray(values, dtype=np.float64)
    wts = np.asarray(weights, dtype=np.float64)
    if len(wts) != len(vals) or not np.all(np.isfinite(wts)) or float(np.sum(wts)) <= 0.0:
        return calc_stats(list(values))

    mean_val = float(np.average(vals, weights=wts))
    variance = float(np.average((vals - mean_val) ** 2, weights=wts))
    return MetricSummary(mean=round(mean_val, 2), std=round(float(np.sqrt(max(0.0, variance))), 2))


def _filter_missing_word_chasms(word_gaps: List[float]) -> List[float]:
    """Exclude isolated missing-word chasms while preserving genuinely wide spacing."""
    if len(word_gaps) < 2:
        return word_gaps

    kept: List[float] = []
    for idx, gap in enumerate(word_gaps):
        others = [g for j, g in enumerate(word_gaps) if j != idx]
        peer_median = float(np.median(others))
        if (
            gap >= _CHASM_MIN_RATIO
            and peer_median > 0.0
            and gap >= _CHASM_PEER_MULTIPLIER * peer_median
        ):
            continue
        kept.append(gap)

    return kept if kept else word_gaps


def compute_spacing_metrics(
    lines: List[LineSegment],
) -> Tuple[MetricSummary, MetricSummary]:
    """Compute aggregate word spacing and letter spacing statistics.

    Parameters
    ----------
    lines : List[LineSegment]
        Segmented writing lines containing normalized gap measurements.

    Returns
    -------
    Tuple[MetricSummary, MetricSummary]
        (word_spacing_summary, letter_spacing_summary)
    """
    all_word_gaps: List[float] = []
    all_letter_gaps: List[float] = []

    for line in lines:
        all_word_gaps.extend(line.word_gaps)
        all_letter_gaps.extend(line.intra_word_gaps)

    word_spacing = calc_stats(_filter_missing_word_chasms(all_word_gaps))
    letter_spacing = calc_stats(all_letter_gaps)

    return word_spacing, letter_spacing
