import math
from typing import Literal

Severity = Literal["normal", "needs_attention"]

# Thresholds per Spec §3.3
BASELINE_DRIFT_THRESHOLD = 0.10
WORD_GAP_MIN_RATIO = 1.2
WORD_GAP_MAX_RATIO = 3.0
SIZE_RATIO_MIN = 0.75
SIZE_RATIO_MAX = 1.25
SLANT_MIN_DEG = -5.0
SLANT_MAX_DEG = 30.0
SLANT_STANDARD_MIN_DEG = 8.0
SLANT_STANDARD_MAX_DEG = 16.0
SLANT_LINE_STDEV_MAX = 8.0
SLANT_LINE_RANGE_MAX = 12.0
SLANT_OUTLIER_TOLERANCE_DEG = 6.0
FORMATION_EXCELLENT_THRESHOLD = 75.0
FORMATION_SCORE_THRESHOLD = 50.0
FORMATION_DEVELOPING_THRESHOLD = 25.0


def evaluate_baseline_drift(
    deviation_ratio: float, *, vertical_offset: int | None = None
) -> tuple[Severity, str]:
    abs_dev = abs(deviation_ratio)
    pct = round(abs_dev * 100)
    if abs_dev > BASELINE_DRIFT_THRESHOLD:
        if not vertical_offset:
            return "needs_attention", f"Word drifts {pct}% from the baseline"
        direction = "below" if vertical_offset > 0 else "above"
        return "needs_attention", f"Word drifts {pct}% {direction} the baseline"
    return "normal", f"Word baseline alignment is consistent ({pct}% deviation)"


def evaluate_word_gap(gap_ratio: float) -> tuple[Severity, str]:
    ratio = round(gap_ratio, 1)
    if gap_ratio > WORD_GAP_MAX_RATIO:
        return "needs_attention", f"Word spacing is noticeably wide ({ratio}× midline height)"
    if gap_ratio < WORD_GAP_MIN_RATIO:
        return "needs_attention", f"Word spacing is tight ({ratio}× midline height)"
    return "normal", f"Word spacing is well-proportioned ({ratio}× midline height)"


def evaluate_size_consistency(size_ratio: float) -> tuple[Severity, str]:
    ratio = round(size_ratio, 2)
    if size_ratio > SIZE_RATIO_MAX:
        return "needs_attention", f"Letters exceed expected midline height ({ratio}×)"
    if size_ratio < SIZE_RATIO_MIN:
        return "needs_attention", f"Letters are smaller than midline height ({ratio}×)"
    return "normal", f"Letter size is consistent with guideline height ({ratio}×)"


def evaluate_slant(
    slant_deg: float,
    bbox: list[int],
    line_median: float | None = None,
    is_high_variance: bool = False,
    within_word_std: float | None = None,
) -> tuple[Severity, list[int], str]:
    x, y, w, h = bbox
    cx = x + w // 2
    cy = y + h // 2

    rad = math.radians(slant_deg)
    length = max(20, h // 2)
    dx = int(length * math.sin(rad))
    dy = int(length * math.cos(rad))

    vector = [cx - dx, cy + dy, cx + dx, cy - dy]
    angle = round(slant_deg, 1)

    # Provisional tolerance shared with the existing line-variation check.
    if within_word_std is not None and within_word_std > SLANT_LINE_STDEV_MAX:
        return (
            "needs_attention",
            vector,
            f"Mixed stem directions (mean {angle}°; within-word variation {within_word_std:.1f}°)",
        )

    if slant_deg > SLANT_MAX_DEG:
        return "needs_attention", vector, f"Steep forward slant ({angle}°)"
    if slant_deg < SLANT_MIN_DEG:
        return "needs_attention", vector, f"Backward slant ({angle}°)"

    # Inter-word variance check when line exhibits inconsistent slants
    if is_high_variance and line_median is not None:
        diff = abs(slant_deg - line_median)
        if diff > SLANT_OUTLIER_TOLERANCE_DEG and not (
            SLANT_STANDARD_MIN_DEG <= slant_deg <= SLANT_STANDARD_MAX_DEG
        ):
            diff_str = round(diff, 1)
            med_str = round(line_median, 1)
            note_msg = (
                f"Irregular slant ({angle}°): deviates by {diff_str}° from line slant ({med_str}°)"
            )
            return ("needs_attention", vector, note_msg)
        return "normal", vector, f"Acceptable slant ({angle}°)"

    return "normal", vector, f"Consistent slant ({angle}°)"


def evaluate_letter_formation(score: float | None) -> tuple[Severity, str, str]:
    if score is None:
        score = 65.0

    rounded = round(score, 1)
    if score >= FORMATION_EXCELLENT_THRESHOLD:
        return "normal", "excellent", f"Excellent formation ({rounded}/100)"
    if score >= FORMATION_SCORE_THRESHOLD:
        return "normal", "satisfactory", f"Satisfactory formation ({rounded}/100)"
    if score >= FORMATION_DEVELOPING_THRESHOLD:
        return (
            "needs_attention",
            "developing",
            f"Developing formation ({rounded}/100): practice stroke loops",
        )
    return (
        "needs_attention",
        "needs_improvement",
        f"Needs improvement ({rounded}/100): guided tracing recommended",
    )
