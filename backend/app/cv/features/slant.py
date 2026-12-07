"""Stem lean and within-word orientation spread (CV_PIPELINE section 6.1).

Paired ink edges support a stem centerline. Unsupported crops have no angle.
"""

from dataclasses import dataclass

import cv2
import numpy as np

from app.cv.features.utils import get_ink_mask

SLANT_METHOD = "lsd_stems_shear_v5"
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
_THIN_STROKE_THRESHOLD_PX = 2.5
_SHEAR_MIN_PEAK_RATIO = 1.6
_SHEAR_MIN_STROKE_CLUSTERS = 2
_SHEAR_OFF_PEAK_DEG = 15.0
_SHEAR_MAX_PEAK_SPREAD_DEG = 10.0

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


def _strip_bare_guideline_rows(
    normalized: np.ndarray,
    guideline_ys: list[int],
    tolerance_px: int = 3,
) -> np.ndarray:
    """Erase bare printed guideline pixels while preserving crossing AND endpoint-touching stems."""
    cleaned = normalized.copy()
    h, w = cleaned.shape[:2]
    if h == 0 or w == 0:
        return cleaned
    dilate_x = np.ones((1, 5), dtype=np.uint8)

    for gy in guideline_ys:
        band_y1 = max(0, gy - tolerance_px)
        band_y2 = min(h, gy + tolerance_px + 1)
        if band_y1 >= band_y2:
            continue

        top_y1 = max(0, band_y1 - 4)
        top_y2 = band_y1
        bot_y1 = band_y2
        bot_y2 = min(h, band_y2 + 4)

        has_above = (
            np.any(cleaned[top_y1:top_y2, :] >= 96, axis=0)
            if top_y2 > top_y1
            else np.zeros(w, dtype=bool)
        )
        has_below = (
            np.any(cleaned[bot_y1:bot_y2, :] >= 96, axis=0)
            if bot_y2 > bot_y1
            else np.zeros(w, dtype=bool)
        )
        touching_cols = (
            cv2.dilate((has_above | has_below).astype(np.uint8)[None, :], dilate_x)[0] > 0
        )
        cleaned[band_y1:band_y2, ~touching_cols] = 0

    return cleaned


def _maybe_thicken_thin_strokes(normalized: np.ndarray) -> np.ndarray:
    """Lightly dilate ultra-thin (<2.5px) strokes so LSD resolves both opposite edges."""
    ink_bin = normalized >= 96
    if not np.any(ink_bin):
        return normalized
    padded = np.pad(ink_bin, ((0, 0), (1, 1)), constant_values=False)
    diff = np.diff(padded.astype(np.int8), axis=1)
    starts = np.flatnonzero(diff == 1)
    ends = np.flatnonzero(diff == -1)
    if len(starts) == 0 or float(np.median(ends - starts)) >= _THIN_STROKE_THRESHOLD_PX:
        return normalized
    kernel = cv2.getStructuringElement(cv2.MORPH_CROSS, (3, 3))
    return cv2.dilate(normalized, kernel)


def _min_height_for_angle(angle_deg: float) -> float:
    abs_angle = abs(angle_deg)
    if abs_angle > _STEEP_LEAN_DEG:
        return _MIN_STEEP_STEM_HEIGHT
    if abs_angle > _DIAGONAL_LEAN_DEG:
        return _MIN_DIAGONAL_STEM_HEIGHT
    return _MIN_PAIR_OVERLAP


def _estimate_shear_slant(
    ink: np.ndarray,
    reference_perpendicular_deg: float,
) -> SlantEstimate | None:
    """Tier 2 fallback: shear-projection continuous vertical-run estimation for curved cursive.

    Rejects solid blobs, isolated short diagonal connectors, horizontal strokes, and
    isotropic/circular loops via multi-stroke support and peak-sharpness gating.
    """
    ink_u8 = ink.astype(np.uint8) * 255
    max_blob_w = max(4, int(round(_MAX_STEM_WIDTH)) + 1)
    blobs = cv2.morphologyEx(
        ink_u8,
        cv2.MORPH_OPEN,
        cv2.getStructuringElement(cv2.MORPH_RECT, (max_blob_w, 1)),
    )
    stroke_mask = ink & (blobs == 0)
    ys, xs = np.nonzero(stroke_mask)
    if len(ys) < int(_MIN_PAIR_OVERLAP * 2):
        return None
    if int(np.ptp(ys)) + 1 < _MIN_PAIR_OVERLAP:
        return None

    cy = float(ink.shape[0]) * 0.5
    ys_f = ys.astype(np.float64) - cy
    angles = np.arange(-45.0, 46.0, 1.0, dtype=np.float64)
    energies = np.zeros(len(angles), dtype=np.float64)
    cluster_counts = np.zeros(len(angles), dtype=np.int32)
    steep_clusters = np.zeros(len(angles), dtype=np.int32)

    for idx, lean_deg in enumerate(angles):
        img_angle = lean_deg + reference_perpendicular_deg - 90.0
        tan_rad = float(np.tan(np.radians(img_angle)))
        sx = xs + np.rint(ys_f * tan_rad).astype(np.int32)

        order = np.lexsort((ys, sx))
        s_sx = sx[order]
        s_ys = ys[order]

        # Contiguous vertical runs in each sheared column (allow 1px quantization gap)
        breaks = np.flatnonzero((np.diff(s_sx) != 0) | (np.diff(s_ys) > 2)) + 1
        run_starts = np.concatenate(([0], breaks))
        run_ends = np.concatenate((breaks - 1, [len(s_ys) - 1]))
        run_heights = (s_ys[run_ends] - s_ys[run_starts] + 1).astype(np.float64)

        # Use uniform base height across the sweep so off-peak energy has no artificial step cliff
        valid = run_heights >= _MIN_PAIR_OVERLAP
        if not np.any(valid):
            continue

        valid_heights = run_heights[valid]
        energies[idx] = float(np.sum(valid_heights**2))

        # Count distinct horizontal stroke clusters (columns within <=3px belong to 1 stroke)
        valid_cols = np.unique(s_sx[run_starts[valid]])
        cluster_counts[idx] = 1 + int(np.sum(np.diff(valid_cols) > 3))

        # Also track how many clusters meet the stricter diagonal/steep height floor for this angle
        angle_min_h = _min_height_for_angle(float(lean_deg))
        steep_valid = run_heights >= angle_min_h
        if np.any(steep_valid):
            steep_cols = np.unique(s_sx[run_starts[steep_valid]])
            steep_clusters[idx] = 1 + int(np.sum(np.diff(steep_cols) > 3))

    best_idx = int(np.argmax(energies))
    peak_energy = float(energies[best_idx])
    if (
        peak_energy <= 0.0
        or int(cluster_counts[best_idx]) < _SHEAR_MIN_STROKE_CLUSTERS
        or int(steep_clusters[best_idx]) < _SHEAR_MIN_STROKE_CLUSTERS
    ):
        return None

    best_angle = float(angles[best_idx])
    off_peak = energies[np.abs(angles - best_angle) >= _SHEAR_OFF_PEAK_DEG]
    if len(off_peak) == 0:
        return None
    baseline_energy = float(np.median(off_peak))
    if baseline_energy > 0.0 and (peak_energy / baseline_energy) < _SHEAR_MIN_PEAK_RATIO:
        return None

    # Refine peak angle via local energy-weighted centroid within ±5° of peak
    local_mask = (np.abs(angles - best_angle) <= 5.0) & (energies > 0.0)
    local_angles = angles[local_mask]
    local_weights = energies[local_mask]
    refined_angle = float(np.average(local_angles, weights=local_weights))

    # Estimate angular spread from above-half-maximum support around the peak;
    # isotropic/circular shapes produce a wide flat lobe (>10 deg) and must remain N/A.
    above_half = energies >= 0.5 * peak_energy
    spread_angles = angles[above_half]
    spread_weights = energies[above_half]
    spread_deg = float(
        np.sqrt(np.average((spread_angles - refined_angle) ** 2, weights=spread_weights))
    )
    if spread_deg > _SHEAR_MAX_PEAK_SPREAD_DEG:
        return None
    return SlantEstimate(
        round(refined_angle, 1),
        round(spread_deg, 1),
        int(steep_clusters[best_idx]),
        (),
    )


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
        normalized = _strip_bare_guideline_rows(
            normalized,
            [round(row * scale) + _PADDING for row in guideline_rows],
        )

    lsd_input = _maybe_thicken_thin_strokes(normalized)

    detected = cv2.createLineSegmentDetector(cv2.LSD_REFINE_STD).detect(lsd_input)[0]
    left_edges: list[_StemEdge] = []
    right_edges: list[_StemEdge] = []
    if detected is not None:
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
    ink = lsd_input >= 96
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
        fallback = _estimate_shear_slant(ink, reference_perpendicular_deg)
        return fallback if fallback is not None else unavailable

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
