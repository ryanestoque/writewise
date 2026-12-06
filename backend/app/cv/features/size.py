"""CV Pipeline §6.4: Size Consistency Feature Extraction.

Measures the core ink height between baseline and midline to evaluate size control.
"""

from typing import Tuple

import numpy as np

from app.cv.features.utils import get_ink_mask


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

    if len(zone_ys) > 0:
        # Measure ink vertical span per x-column so isolated ascender/descender
        # stems do not mask the dominant lowercase body height across the word.
        order = np.argsort(zone_xs)
        sorted_xs = zone_xs[order]
        sorted_ys = zone_ys[order]
        split_idx = np.flatnonzero(np.diff(sorted_xs)) + 1
        col_groups = np.split(sorted_ys, split_idx)
        col_heights = np.array(
            [float(np.max(col) - np.min(col) + 1) for col in col_groups],
            dtype=np.float64,
        )

        # Exclude thin single-stroke ligatures/connectors between letters when
        # substantive letter-body columns are present.
        min_body_height = max(4.0, 0.20 * norm_unit)
        body_heights = col_heights[col_heights >= min_body_height]
        if len(body_heights) > 0:
            core_height = float(np.median(body_heights))
        else:
            core_height = float(np.median(col_heights))
    else:
        core_height = float(min(bbox_h, norm_unit))

    ratio = core_height / norm_unit
    return round(float(ratio), 2)
