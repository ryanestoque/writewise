"""CV Pipeline §8: Output Schema Data Models."""

from dataclasses import asdict, dataclass, field
from typing import Any, Dict, List, Optional


@dataclass
class MetricSummary:
    """Statistical summary (mean and standard deviation)."""

    mean: float | None
    std: float | None


@dataclass
class AggregateMetrics:
    """Aggregate handwriting quality measurements across the entire worksheet."""

    slant: MetricSummary
    word_spacing: MetricSummary
    letter_spacing: MetricSummary
    baseline_deviation: MetricSummary
    size_consistency: MetricSummary
    # Share of words flagged as drifting (> BASELINE_DRIFT_THRESHOLD); None for legacy rows.
    baseline_drift_share: float | None = None


@dataclass
class WordMeasurement:
    """Per-word geometric measurements."""

    word_index: int
    bbox: List[int]  # [x, y, w, h]
    slant_deg: float | None
    baseline_deviation_ratio: float
    size_ratio: float
    measured_baseline_y: Optional[int] = None
    stroke_paths: List[str] = field(default_factory=list)
    slant_std_deg: float | None = None
    slant_segment_count: int = 0


@dataclass
class SlantAnalysisData:
    """Version and coverage; within-word spread is separate from word-mean std."""

    method: str
    measured_words: int
    total_words: int
    within_word_std_deg: float | None


@dataclass
class LineMeasurement:
    """Per-line measurements and gap distributions."""

    line_index: int
    words: List[WordMeasurement]
    word_gaps: List[float]
    intra_word_gaps: List[float]


@dataclass
class GuideLinesData:
    """Detected reference guidelines geometry."""

    baseline_y: List[int]
    midline_y: List[int]
    topline_y: List[int]
    deskew_angle: float = 0.0


@dataclass
class MeasurementData:
    """Complete CV measurement schema stored in Measurement.raw_cv_data."""

    guide_lines: GuideLinesData
    lines: List[LineMeasurement]
    aggregate: AggregateMetrics
    slant_analysis: SlantAnalysisData | None = None

    def to_dict(self) -> Dict[str, Any]:
        """Convert dataclass hierarchy to standard JSON-compatible dictionary."""
        return asdict(self)
