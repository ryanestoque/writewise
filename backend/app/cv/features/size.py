"""CV Pipeline §6.4: Size Consistency Feature Extraction.

Measures the core ink height between baseline and midline to evaluate size control.
"""

from typing import Tuple

import cv2
import numpy as np

from app.cv.features.utils import get_ink_mask


def _strip_bare_horizontal_rulings(ink_mask: np.ndarray, norm_unit: float) -> np.ndarray:
    """Remove thin horizontal printed guidelines while preserving crossing/touching strokes."""
    crop_h, crop_w = ink_mask.shape[:2]
    h_len = max(25, int(0.45 * crop_w))
    if crop_h < 3 or h_len >= crop_w:
        return ink_mask

    ink_u8 = ink_mask.astype(np.uint8) * 255
    h_lines = cv2.morphologyEx(
        ink_u8,
        cv2.MORPH_OPEN,
        cv2.getStructuringElement(cv2.MORPH_RECT, (h_len, 1)),
    )
    if not np.any(h_lines):
        return ink_mask

    max_rule_h = max(4, int(0.08 * norm_unit))
    tall_ink = cv2.morphologyEx(
        ink_u8,
        cv2.MORPH_OPEN,
        cv2.getStructuringElement(cv2.MORPH_RECT, (1, max_rule_h)),
    )
    near_tall = cv2.dilate(tall_ink, cv2.getStructuringElement(cv2.MORPH_RECT, (3, 3)))
    bare_rule = (h_lines > 0) & (near_tall == 0)
    if not np.any(bare_rule):
        return ink_mask

    cleaned = ink_mask & ~bare_rule
    return cleaned if np.any(cleaned) else ink_mask


def _column_heights(ys: np.ndarray, xs: np.ndarray) -> np.ndarray:
    """Compute vertical ink span (in pixels) for each x-column present in (ys, xs)."""
    order = np.argsort(xs)
    sorted_xs = xs[order]
    sorted_ys = ys[order]
    split_idx = np.flatnonzero(np.diff(sorted_xs)) + 1
    col_groups = np.split(sorted_ys, split_idx)
    return np.array(
        [float(np.max(col) - np.min(col) + 1) for col in col_groups],
        dtype=np.float64,
    )


def compute_size_ratio(
    binary_crop: np.ndarray,
    word_bbox: Tuple[int, int, int, int],
    midline_y: int,
    baseline_y: int,
    unit_height: float,
    *,
    ink_is_light: bool | None = None,
) -> float:
    """Compute the normalized core size ratio for a word.

    Parameters
    ----------
    binary_crop : np.ndarray
        Binarized word crop.
    word_bbox : Tuple[int, int, int, int]
        Word bounding box (x, y, w, h) in deskewed image coordinates.
    midline_y : int
        Y-coordinate of the midline guideline.
    baseline_y : int
        Y-coordinate of the baseline guideline.
    unit_height : float
        Baseline-to-midline pixel height.
    ink_is_light : bool | None
        Known foreground polarity, or None to infer it from the crop border.

    Returns
    -------
    float
        Ratio of measured core height to guideline unit height (e.g. 0.91).
    """
    _bbox_x, bbox_y, _bbox_w, bbox_h = word_bbox
    norm_unit = max(1.0, float(unit_height))

    if binary_crop is None or binary_crop.size == 0:
        return round(float(min(bbox_h, norm_unit) / norm_unit), 2)

    # Identify ink pixels
    if ink_is_light is None:
        ink_mask = get_ink_mask(binary_crop)
    else:
        ink_mask = binary_crop > 128 if ink_is_light else binary_crop < 128
    ink_mask = _strip_bare_horizontal_rulings(ink_mask, norm_unit)
    ink_ys, ink_xs = np.where(ink_mask)

    if len(ink_ys) == 0:
        return round(float(min(bbox_h, norm_unit) / norm_unit), 2)

    # Local midline and baseline in crop coordinates
    midline_local = midline_y - bbox_y
    baseline_local = baseline_y - bbox_y

    # Core zone band with asymmetric margin so oversized lowercase bodies
    # (above midline) are measured rather than clipped, while still excluding
    # far ascender tops and deep descender loops.
    top_margin = int(0.45 * norm_unit)
    bottom_margin = int(0.25 * norm_unit)
    core_top = midline_local - top_margin
    core_bottom = baseline_local + bottom_margin

    # Filter ink pixels falling within the core zone
    mask_zone = (ink_ys >= core_top) & (ink_ys <= core_bottom)
    zone_ys = ink_ys[mask_zone]
    zone_xs = ink_xs[mask_zone]

    min_body_height = max(4.0, 0.20 * norm_unit)
    if len(zone_ys) > 0:
        # Measure ink vertical span per x-column so isolated ascender/descender
        # stems do not mask the dominant lowercase body height across the word.
        col_heights = _column_heights(zone_ys, zone_xs)

        # Exclude thin single-stroke ligatures/connectors between letters when
        # substantive letter-body columns are present.
        body_heights = col_heights[col_heights >= min_body_height]
        if len(body_heights) > 0:
            core_height = float(np.median(body_heights))
        elif len(zone_ys) < 0.25 * len(ink_ys):
            # Word drifted outside the core band so only a clipped edge entered it;
            # measure the word's own column heights rather than a tiny clipped sliver.
            full_heights = _column_heights(ink_ys, ink_xs)
            full_body = full_heights[full_heights >= min_body_height]
            raw_h = (
                float(np.median(full_body))
                if len(full_body) > 0
                else float(np.median(full_heights))
            )
            core_height = min(raw_h, 1.70 * norm_unit)
        else:
            core_height = float(np.median(col_heights))
    else:
        full_heights = _column_heights(ink_ys, ink_xs)
        full_body = full_heights[full_heights >= min_body_height]
        raw_h = (
            float(np.median(full_body)) if len(full_body) > 0 else float(np.median(full_heights))
        )
        core_height = min(raw_h, 1.70 * norm_unit)

    ratio = core_height / norm_unit
    return round(float(ratio), 2)
