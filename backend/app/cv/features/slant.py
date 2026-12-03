"""Stem lean and within-word orientation spread (CV_PIPELINE section 6.1).

Paired ink edges support a stem centerline. Unsupported crops have no angle.
"""

from dataclasses import dataclass

import cv2
import numpy as np

from app.cv.features.utils import get_ink_mask
from app.cv.tracing import suppress_guidelines_preserving_strokes

SLANT_METHOD = "lsd_paired_stems_v4"
_UNIT_PIXELS = 64.0
_MIN_EDGE_HEIGHT = 0.40 * _UNIT_PIXELS
_MIN_PAIR_OVERLAP = 0.35 * _UNIT_PIXELS
_MAX_STEM_WIDTH = 0.32 * _UNIT_PIXELS
_MAX_EDGE_ANGLE_DIFFERENCE_DEG = 12.0
_DIAGONAL_LEAN_DEG = 25.0
_MIN_DIAGONAL_STEM_HEIGHT = 0.65 * _UNIT_PIXELS
_STEEP_LEAN_DEG = 35.0
_MIN_STEEP_STEM_HEIGHT = 0.85 * _UNIT_PIXELS
_MAX_STEM_GAP = 0.20 * _UNIT_PIXELS
_PADDING = 8

_Segment = tuple[float, float, float, float]


@dataclass(frozen=True)
class SlantEstimate:
    angle_deg: float | None
    std_deg: float | None
    segment_count: int
    # Accepted stem centerlines in original crop coordinates.
    segments: tuple[_Segment, ...] = ()


@dataclass(frozen=True)
class _StemEdge:
    top_x: float
    top_y: float
    bottom_x: float
    bottom_y: float
    angle_deg: float

    def x_at(self, y: float) -> float:
        return self.top_x + (self.bottom_x - self.top_x) * (
            (y - self.top_y) / (self.bottom_y - self.top_y)
        )


def _lean_deg(dx: float, height: float, reference_perpendicular_deg: float) -> float:
    angle = float(np.degrees(np.arctan2(dx, height))) - reference_perpendicular_deg + 90.0
    return (angle + 90.0) % 180.0 - 90.0


def _pair_stem_edges(
    left: _StemEdge,
    right: _StemEdge,
    ink: np.ndarray,
    reference_perpendicular_deg: float,
) -> _Segment | None:
    top = max(left.top_y, right.top_y)
    bottom = min(left.bottom_y, right.bottom_y)
    height = bottom - top
    if height < _MIN_PAIR_OVERLAP:
        return None
    if abs(left.angle_deg - right.angle_deg) > _MAX_EDGE_ANGLE_DIFFERENCE_DEG:
        return None

    left_top, left_bottom = left.x_at(top), left.x_at(bottom)
    right_top, right_bottom = right.x_at(top), right.x_at(bottom)
    top_width, bottom_width = right_top - left_top, right_bottom - left_bottom
    if min(top_width, bottom_width) < 1 or max(top_width, bottom_width) > _MAX_STEM_WIDTH:
        return None

    top_x = (left_top + right_top) / 2
    bottom_x = (left_bottom + right_bottom) / 2
    angle = _lean_deg(top_x - bottom_x, height, reference_perpendicular_deg)
    if abs(angle) > _DIAGONAL_LEAN_DEG and height < _MIN_DIAGONAL_STEM_HEIGHT:
        return None
    if abs(angle) > _STEEP_LEAN_DEG and height < _MIN_STEEP_STEM_HEIGHT:
        return None

    # Check the ribbon between the edges so adjacent strokes cannot pair across paper.
    rows = np.linspace(top, bottom, 7)
    left_samples = np.linspace(left_top, left_bottom, 7)
    widths = np.linspace(top_width, bottom_width, 7)
    columns = left_samples[:, None] + widths[:, None] * np.array([0.25, 0.50, 0.75])
    if np.mean(ink[np.rint(rows).astype(int)[:, None], np.rint(columns).astype(int)]) < 0.75:
        return None
    return top_x, top, bottom_x, bottom


def _join_split_stems(centerlines: list[_Segment], ink: np.ndarray) -> list[_Segment]:
    stems: list[_Segment] = []
    for top_x, top_y, bottom_x, bottom_y in sorted(centerlines, key=lambda line: line[1]):
        for index, (start_x, start_y, end_x, end_y) in enumerate(stems):
            gap = top_y - end_y
            if not 0 <= gap <= _MAX_STEM_GAP:
                continue
            earlier_slope = (end_x - start_x) / (end_y - start_y)
            new_slope = (bottom_x - top_x) / (bottom_y - top_y)
            if abs(earlier_slope - new_slope) > 0.08:
                continue
            if abs(end_x + earlier_slope * gap - top_x) > 2:
                continue
            # A crossbar can interrupt the edges while the center of the stroke remains ink.
            samples = max(2, round(gap) + 1)
            xs = np.rint(np.linspace(end_x, top_x, samples)).astype(int)
            ys = np.rint(np.linspace(end_y, top_y, samples)).astype(int)
            if ink[ys, xs].all():
                stems[index] = (start_x, start_y, bottom_x, bottom_y)
                break
        else:
            stems.append((top_x, top_y, bottom_x, bottom_y))
    return stems


def analyze_word_slant(
    binary_crop: np.ndarray,
    reference_perpendicular_deg: float = 90.0,
    *,
    unit_height: float | None = None,
    guideline_rows: tuple[int, ...] = (),
    ink_is_light: bool | None = None,
) -> SlantEstimate:
    """Measure supported stem centerlines and their length-weighted angular spread.

    The pipeline supplies printed guideline height and known ink polarity.
    Standalone callers may omit them; ink height then supplies a fallback scale.
    Positive lean is forward/right relative to the reference perpendicular.
    Spread describes the detected stem centerlines.
    """
    unavailable = SlantEstimate(None, None, 0)
    if binary_crop is None or binary_crop.size == 0:
        return unavailable
    if ink_is_light is None:
        mask = get_ink_mask(binary_crop)
    else:
        mask = binary_crop > 128 if ink_is_light else binary_crop < 128
    ink_rows = np.flatnonzero(np.any(mask, axis=1))
    if len(ink_rows) < 2:
        return unavailable
    unit = float(unit_height) if unit_height is not None else float(np.ptp(ink_rows) + 1)
    if not np.isfinite(unit) or unit <= 0:
        return unavailable

    scale = _UNIT_PIXELS / unit
    height, width = mask.shape
    normalized = cv2.resize(
        mask.astype(np.uint8) * 255,
        (max(1, round(width * scale)), max(1, round(height * scale))),
        interpolation=cv2.INTER_AREA if scale < 1 else cv2.INTER_LINEAR,
    )
    normalized = cv2.copyMakeBorder(
        normalized,
        _PADDING,
        _PADDING,
        _PADDING,
        _PADDING,
        cv2.BORDER_CONSTANT,
        value=0,
    )
    if guideline_rows:
        normalized = suppress_guidelines_preserving_strokes(
            normalized,
            [0, 0, normalized.shape[1], normalized.shape[0]],
            [round(row * scale) + _PADDING for row in guideline_rows],
        )

    detected = cv2.createLineSegmentDetector(cv2.LSD_REFINE_STD).detect(normalized)[0]
    if detected is None:
        return unavailable
    left_edges: list[_StemEdge] = []
    right_edges: list[_StemEdge] = []
    for line in detected.reshape(-1, 4):
        x1, y1, x2, y2 = map(float, line)
        # LSD orients edges by their gradient. With light ink the left and right
        # edges of the same stroke run in opposite directions.
        edges = left_edges if y1 < y2 else right_edges
        if y2 < y1:
            x1, x2, y1, y2 = x2, x1, y2, y1
        vertical_span = y2 - y1
        if vertical_span < _MIN_EDGE_HEIGHT:
            continue
        angle = _lean_deg(x1 - x2, vertical_span, reference_perpendicular_deg)
        if abs(angle) <= 45:
            edges.append(_StemEdge(x1, y1, x2, y2, angle))

    # Area and linear resizing spread narrow ink strokes across adjacent pixels.
    ink = normalized >= 96
    candidates: list[tuple[float, int, int, _Segment]] = []
    for left_index, left in enumerate(left_edges):
        for right_index, right in enumerate(right_edges):
            centerline = _pair_stem_edges(left, right, ink, reference_perpendicular_deg)
            if centerline is not None:
                candidates.append(
                    (centerline[3] - centerline[1], left_index, right_index, centerline)
                )

    # Prefer the longest corroborated overlap, using each edge once.
    used_left: set[int] = set()
    used_right: set[int] = set()
    centerlines: list[_Segment] = []
    for _, left_index, right_index, centerline in sorted(
        candidates, key=lambda candidate: candidate[0], reverse=True
    ):
        if left_index in used_left or right_index in used_right:
            continue
        used_left.add(left_index)
        used_right.add(right_index)
        centerlines.append(centerline)
    if not centerlines:
        return unavailable

    stems = _join_split_stems(centerlines, ink)
    weights = [y2 - y1 for _, y1, _, y2 in stems]
    angles = [_lean_deg(x1 - x2, y2 - y1, reference_perpendicular_deg) for x1, y1, x2, y2 in stems]
    segments = tuple(tuple((value - _PADDING) / scale for value in stem) for stem in stems)
    lean = float(np.average(angles, weights=weights))
    spread = float(np.sqrt(np.average((np.asarray(angles) - lean) ** 2, weights=weights)))
    return SlantEstimate(round(lean, 1), round(spread, 1), len(stems), segments)


def compute_word_slant(
    binary_crop: np.ndarray,
    reference_perpendicular_deg: float = 90.0,
) -> float | None:
    """Return mean stem lean, or None when there is insufficient stem evidence."""
    return analyze_word_slant(binary_crop, reference_perpendicular_deg).angle_deg
