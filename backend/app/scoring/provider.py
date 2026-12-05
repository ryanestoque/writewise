"""Scoring Provider Abstraction (ARCHITECTURE §10, ML_PIPELINE §6.4–§6.5).

Provides interchangeable scoring engine implementations:
- ManualScoreProvider (Phase 1): returns None for all score columns at upload time;
  teacher enters scores later via manual rubric grading.
- CalibratedScoreProvider (Phase 2): maps raw CV measurements to [0, 100] calibrated
  scores via derived threshold formulas, with identity passthrough for the CNN
  letter-formation score.
"""

import logging
import math
from abc import ABC, abstractmethod
from collections.abc import Mapping
from dataclasses import dataclass
from decimal import Decimal
from typing import Any

from app.core.config import settings
from app.cv.models import AggregateMetrics
from app.ml.models import LetterFormationResult
from app.scoring.gradebook import RecordedGradeScore, derive_points, resolve_recorded_score

logger = logging.getLogger(__name__)

# Calibration baseline targets and penalty constants derived from Spearman analysis.
# Empirical constants derived from paired Phase 1 data (research/analyze_correlations.py).
SLANT_TARGET_DEG = 12.97  # Ideal forward cursive slant (~13°)
SLANT_PENALTY_FACTOR = 2.5  # Mean-angle deviation penalty (pts/deg)
SLANT_STD_TOLERANCE_DEG = 2.0  # Natural inter-word slant variation allowed without penalty
SLANT_STD_PENALTY_FACTOR = 4.0  # Consistency penalty above tolerance (pts/deg)

WORD_GAP_TARGET_RATIO = 1.5  # Lower edge of ideal word spacing (~1.5–2.0× midline height)
WORD_GAP_TARGET_MAX_RATIO = 2.0  # Upper edge of ideal finger-space plateau
WORD_GAP_TIGHT_PENALTY_FACTOR = 120.0  # Crowding penalty below target (pts/ratio)
WORD_GAP_PENALTY_FACTOR = 50.0  # Wide-gap penalty above plateau (pts/ratio)
WORD_GAP_STD_TOLERANCE = 0.25  # Natural inter-word gap variation allowed without penalty
WORD_GAP_STD_PENALTY_FACTOR = 100.0  # Consistency penalty above tolerance (pts/ratio)
WORD_SPACING_WEIGHT = 0.85  # Word gaps dominate cursive spacing; intra-word gaps are secondary

LETTER_GAP_TARGET_RATIO = 0.12  # Ideal letter spacing relative to midline height
LETTER_GAP_PENALTY_FACTOR = 100.0

BASELINE_DEV_TOLERANCE = 0.05  # Natural ink-thickness / discretization tolerance (~5% unit height)
BASELINE_DEV_PENALTY_FACTOR = 300.0  # Excess deviation penalty relative to guideline height
BASELINE_DEV_STD_TOLERANCE = 0.05  # Natural inter-word baseline variation allowed without penalty
BASELINE_DEV_STD_PENALTY_FACTOR = 150.0  # Consistency penalty above tolerance (pts/ratio)
# Points removed per unit share of words flagged as drifting (> 10% of unit height), so
# one floating word among many cannot be averaged away. Provisional: not yet derived from
# paired data because drift share is not part of the research export.
BASELINE_DRIFT_SHARE_PENALTY_FACTOR = 100.0

SIZE_RATIO_TARGET = 1.0  # Lowercase body height matches midline-to-baseline unit height
SIZE_DEV_PENALTY_FACTOR = 120.0
SIZE_STD_TOLERANCE = 0.06  # Natural inter-word size variation allowed without penalty
SIZE_STD_PENALTY_FACTOR = 150.0  # Consistency penalty above tolerance (pts/ratio)


def _clamp(val: float, min_val: float = 0.0, max_val: float = 100.0) -> float:
    """Clamp numeric score to [min_val, max_val] and round to 2 decimal places."""
    try:
        f = float(val)
        if f != f:  # NaN check
            return min_val
        return round(max(min_val, min(max_val, f)), 2)
    except (TypeError, ValueError):
        return min_val


@dataclass
class CriterionScores:
    """Computed or placeholder scores across the 5 PRD handwriting criteria.

    All score fields live on the standardized 0–100 scale (DATABASE §8).
    """

    letter_formation_score: float | None = None
    size_consistency_score: float | None = None
    spacing_score: float | None = None
    slant_score: float | None = None
    baseline_alignment_score: float | None = None

    @property
    def composite_score(self) -> float | None:
        """Unweighted arithmetic mean of present criteria once all core criteria are scored.

        Core criteria (letter_formation, size_consistency, baseline_alignment) are required;
        optional criteria (spacing, slant) may be None (N/A) and are excluded from the average.
        Mirrors the Postgres stored generated column on public.measurement (DATABASE §8).
        """
        if (
            self.letter_formation_score is None
            or self.size_consistency_score is None
            or self.baseline_alignment_score is None
        ):
            return None
        present = [
            s
            for s in (
                self.letter_formation_score,
                self.size_consistency_score,
                self.spacing_score,
                self.slant_score,
                self.baseline_alignment_score,
            )
            if s is not None
        ]
        return round(sum(present) / len(present), 2)

    def to_dict(self) -> dict[str, float | None]:
        """API_SPEC §3.3 scores dictionary containing all 5 criteria + composite_score."""
        return {
            "letter_formation_score": self.letter_formation_score,
            "size_consistency_score": self.size_consistency_score,
            "spacing_score": self.spacing_score,
            "slant_score": self.slant_score,
            "baseline_alignment_score": self.baseline_alignment_score,
            "composite_score": self.composite_score,
        }

    def to_db_dict(self) -> dict[str, float | None]:
        """Dictionary of column values for public.measurement table.

        Omits composite_score because it is a GENERATED ALWAYS stored column in Postgres.
        """
        return {
            "letter_formation_score": self.letter_formation_score,
            "size_consistency_score": self.size_consistency_score,
            "spacing_score": self.spacing_score,
            "slant_score": self.slant_score,
            "baseline_alignment_score": self.baseline_alignment_score,
        }


class ScoreProvider(ABC):
    """Abstract interface for scoring engine implementations (ARCHITECTURE §10)."""

    def recorded_grade_score(
        self,
        measurement: Mapping[str, object] | None,
        manual_score: Mapping[str, object] | None,
    ) -> RecordedGradeScore | None:
        """Resolve historical recorded scores without changing their calibration scale."""
        return resolve_recorded_score(measurement, manual_score)

    def activity_points(self, possible: Decimal, score: RecordedGradeScore) -> Decimal:
        """Convert the recorded percentage to coursework points for either engine."""
        return derive_points(possible, score.composite)

    @abstractmethod
    def compute_scores(
        self,
        aggregate: AggregateMetrics | dict[str, Any],
        ml_result: LetterFormationResult | float | None = None,
    ) -> CriterionScores:
        """Compute criterion scores from raw CV aggregates and ML letter formation output."""
        pass

    def compute_score(
        self,
        aggregate: AggregateMetrics | dict[str, Any],
        ml_result: LetterFormationResult | float | None = None,
    ) -> CriterionScores:
        """Alias for compute_scores matching ARCHITECTURE §10 naming."""
        return self.compute_scores(aggregate, ml_result)


class ManualScoreProvider(ScoreProvider):
    """Phase 1 ScoreProvider: returns None for all criteria at upload/processing time.

    In Phase 1, scores are entered asynchronously by teachers via the manual rubric endpoint
    (PATCH /api/submissions/{id}/manual-score) and stored in public.manual_score.
    """

    def compute_scores(
        self,
        aggregate: AggregateMetrics | dict[str, Any],
        ml_result: LetterFormationResult | float | None = None,
    ) -> CriterionScores:
        return CriterionScores()


class CalibratedScoreProvider(ScoreProvider):
    """Phase 2 ScoreProvider: calculates 0–100 calibrated scores from raw measurements.

    - Slant, Spacing, Baseline Alignment, Size Consistency: threshold mapping formulas
      applied to raw OpenCV geometric aggregates.
    - Letter Formation: identity passthrough from CNN inference output (ML_PIPELINE §6.4–§6.5).
    """

    def _extract_metric(
        self,
        aggregate: AggregateMetrics | dict[str, Any],
        key: str,
        subkey: str = "mean",
        default: float = 0.0,
    ) -> float:
        """Extract a mean/std value from AggregateMetrics dataclass or dict."""
        if isinstance(aggregate, AggregateMetrics):
            obj = getattr(aggregate, key, None)
            if obj is not None and hasattr(obj, subkey):
                value = getattr(obj, subkey)
                return default if value is None else float(value)
            return default
        elif isinstance(aggregate, dict):
            # Nested dictionary: {"slant": {"mean": 12.5}}
            if key in aggregate and isinstance(aggregate[key], dict):
                value = aggregate[key].get(subkey, default)
                return default if value is None else float(value)
            # Flat dictionary: {"slant_mean": 12.5}
            flat_key = f"{key}_{subkey}"
            if flat_key in aggregate and aggregate[flat_key] is not None:
                return float(aggregate[flat_key])
        return default

    def _extract_letter_formation(
        self,
        aggregate: AggregateMetrics | dict[str, Any],
        ml_result: LetterFormationResult | float | None,
    ) -> float | None:
        """Extract letter formation mean from LetterFormationResult or aggregate."""
        if isinstance(ml_result, LetterFormationResult):
            return ml_result.aggregate_mean
        elif isinstance(ml_result, (int, float)):
            return float(ml_result)
        elif isinstance(aggregate, dict):
            if (
                "letter_formation_mean" in aggregate
                and aggregate["letter_formation_mean"] is not None
            ):
                return float(aggregate["letter_formation_mean"])
            if (
                "letter_formation" in aggregate
                and isinstance(aggregate["letter_formation"], dict)
                and aggregate["letter_formation"].get("mean") is not None
            ):
                return float(aggregate["letter_formation"]["mean"])
        return None

    def _extract_baseline_drift_share(
        self, aggregate: AggregateMetrics | dict[str, Any]
    ) -> float | None:
        """Drift share from live aggregates, nested dicts, or a stored measurement row."""
        value: Any = None
        if isinstance(aggregate, AggregateMetrics):
            value = aggregate.baseline_drift_share
        elif isinstance(aggregate, dict):
            value = aggregate.get("baseline_drift_share")
            raw_output = aggregate.get("raw_output")
            if value is None and isinstance(raw_output, dict):
                raw_aggregate = raw_output.get("aggregate")
                if isinstance(raw_aggregate, dict):
                    value = raw_aggregate.get("baseline_drift_share")
        try:
            share = float(value) if value is not None else None
        except (TypeError, ValueError):
            return None
        if share is None or not math.isfinite(share):
            return None
        return max(0.0, min(1.0, share))

    def compute_scores(
        self,
        aggregate: AggregateMetrics | dict[str, Any],
        ml_result: LetterFormationResult | float | None = None,
    ) -> CriterionScores:
        # 1. Slant score: combines forward-lean deviation and inter-word consistency
        slant_mean = self._extract_metric(aggregate, "slant", "mean", default=math.nan)
        slant_std = self._extract_metric(aggregate, "slant", "std", default=0.0)
        if not math.isfinite(slant_mean):
            # Unsupported lean must not become an invented upright or ideal angle.
            slant_score = None
        else:
            slant_mean_penalty = abs(slant_mean - SLANT_TARGET_DEG) * SLANT_PENALTY_FACTOR
            slant_std_excess = (
                max(0.0, slant_std - SLANT_STD_TOLERANCE_DEG) if math.isfinite(slant_std) else 0.0
            )
            slant_std_penalty = slant_std_excess * SLANT_STD_PENALTY_FACTOR
            slant_score = _clamp(100.0 - slant_mean_penalty - slant_std_penalty)

        # 2. Spacing score: requires inter-word gaps; single-word samples are N/A (None).
        # Uses an asymmetric target plateau [1.5×, 2.0×] plus an inter-word consistency
        # penalty so mixed tight/wide gaps cannot cancel out in the mean.
        word_spacing_mean = self._extract_metric(
            aggregate, "word_spacing", "mean", default=math.nan
        )
        word_spacing_std = self._extract_metric(aggregate, "word_spacing", "std", default=0.0)
        letter_spacing_mean = self._extract_metric(
            aggregate, "letter_spacing", "mean", default=math.nan
        )
        if not math.isfinite(word_spacing_mean):
            spacing_score = None
        else:
            if word_spacing_mean < WORD_GAP_TARGET_RATIO:
                word_mean_penalty = (
                    WORD_GAP_TARGET_RATIO - word_spacing_mean
                ) * WORD_GAP_TIGHT_PENALTY_FACTOR
            elif word_spacing_mean > WORD_GAP_TARGET_MAX_RATIO:
                word_mean_penalty = (
                    word_spacing_mean - WORD_GAP_TARGET_MAX_RATIO
                ) * WORD_GAP_PENALTY_FACTOR
            else:
                word_mean_penalty = 0.0
            word_std_excess = (
                max(0.0, word_spacing_std - WORD_GAP_STD_TOLERANCE)
                if math.isfinite(word_spacing_std)
                else 0.0
            )
            word_std_penalty = word_std_excess * WORD_GAP_STD_PENALTY_FACTOR
            word_score = _clamp(100.0 - word_mean_penalty - word_std_penalty)
            if math.isfinite(letter_spacing_mean):
                letter_gap_dev = abs(letter_spacing_mean - LETTER_GAP_TARGET_RATIO)
                letter_score = _clamp(100.0 - letter_gap_dev * LETTER_GAP_PENALTY_FACTOR)
                spacing_score = _clamp(
                    WORD_SPACING_WEIGHT * word_score + (1.0 - WORD_SPACING_WEIGHT) * letter_score
                )
            else:
                spacing_score = word_score

        # 3. Baseline alignment score: tolerance plateau plus excess mean and consistency penalties
        baseline_dev_mean = self._extract_metric(
            aggregate, "baseline_deviation", "mean", default=0.0
        )
        baseline_dev_std = self._extract_metric(aggregate, "baseline_deviation", "std", default=0.0)
        baseline_dev_excess = max(0.0, abs(baseline_dev_mean) - BASELINE_DEV_TOLERANCE)
        baseline_std_excess = (
            max(0.0, baseline_dev_std - BASELINE_DEV_STD_TOLERANCE)
            if math.isfinite(baseline_dev_std)
            else 0.0
        )
        drift_share = self._extract_baseline_drift_share(aggregate)
        drift_share_penalty = (drift_share or 0.0) * BASELINE_DRIFT_SHARE_PENALTY_FACTOR
        baseline_score = _clamp(
            100.0
            - baseline_dev_excess * BASELINE_DEV_PENALTY_FACTOR
            - baseline_std_excess * BASELINE_DEV_STD_PENALTY_FACTOR
            - drift_share_penalty
        )

        # 4. Size consistency score: penalty for mean deviation from guideline height (1.0)
        # plus inter-word consistency penalty so mixed small/tall words cannot cancel out.
        size_mean = self._extract_metric(aggregate, "size_consistency", "mean", default=1.0)
        size_std = self._extract_metric(aggregate, "size_consistency", "std", default=0.0)
        size_dev = abs(size_mean - SIZE_RATIO_TARGET)
        size_std_excess = (
            max(0.0, size_std - SIZE_STD_TOLERANCE) if math.isfinite(size_std) else 0.0
        )
        size_score = _clamp(
            100.0 - size_dev * SIZE_DEV_PENALTY_FACTOR - size_std_excess * SIZE_STD_PENALTY_FACTOR
        )

        # 5. Letter formation score: identity passthrough from CNN output (ML_PIPELINE §6.4–§6.5)
        raw_formation = self._extract_letter_formation(aggregate, ml_result)
        if raw_formation is not None:
            formation_score = _clamp(raw_formation)
        else:
            # Fallback if CNN result is unavailable
            formation_score = 65.0

        return CriterionScores(
            letter_formation_score=formation_score,
            size_consistency_score=size_score,
            spacing_score=spacing_score,
            slant_score=slant_score,
            baseline_alignment_score=baseline_score,
        )


def get_score_provider(engine: str | None = None) -> ScoreProvider:
    """Factory returning the active ScoreProvider based on SCORING_ENGINE config.

    ARCHITECTURE §10:
    - "manual" -> ManualScoreProvider (Phase 1 default)
    - "calibrated" -> CalibratedScoreProvider (Phase 2)
    """
    mode = (engine or settings.SCORING_ENGINE or "manual").strip().lower()
    if mode == "manual":
        return ManualScoreProvider()
    elif mode == "calibrated":
        return CalibratedScoreProvider()
    else:
        raise ValueError(
            f"Invalid SCORING_ENGINE: {mode!r}. Valid options are 'manual' or 'calibrated'."
        )
