"""CV Pipeline §6.3: Baseline Alignment Feature Extraction.

Measures the vertical distance between the word's lower ink boundary and the detected baseline.
"""

from typing import Optional, Tuple

import cv2
import numpy as np

from app.cv.features.utils import get_ink_mask

_BODY_SEARCH_BELOW_RATIO = 0.35


def _strip_upper_ruling_band(
    crop: np.ndarray,
    binary_image: np.ndarray,
    word_bbox: tuple[int, int, int, int],
    ruling_y: int,
    unit_height: float,
    rule_span: int,
) -> None:
    """Erase bare printed upper ruling pixels (topline/midline) inside crop in-place.

    Uses outside-word horizontal opening so genuine handwriting strokes crossing or
    touching the ruling are preserved while bare ruling pixels in letter gaps are removed.
    """
    x, y, width, _ = word_bbox
    bottom = y + crop.shape[0]
    pad = max(4, round(0.20 * unit_height))
    band_top = max(y, ruling_y - pad)
    band_bottom = min(bottom, ruling_y + pad + 1)
    if band_top >= band_bottom:
        return

    context_left = max(0, x - rule_span)
    context = binary_image[band_top:band_bottom, context_left : x + width + rule_span]
    horizontal = cv2.morphologyEx(
        context,
        cv2.MORPH_OPEN,
        cv2.getStructuringElement(cv2.MORPH_RECT, (rule_span, 1)),
    )
    _, labels = cv2.connectedComponents(horizontal)
    word_left = x - context_left
    word_right = word_left + width
    left = labels[:, :word_left]
    right = labels[:, word_right:]
    outside_labels = np.union1d(left, right)
    valid_outside = outside_labels[outside_labels > 0]
    if len(valid_outside) == 0:
        return

    rule = np.isin(labels[:, word_left:word_right], valid_outside)
    rule |= (np.any(left > 0, axis=1) & np.any(right > 0, axis=1))[:, None]
    if not np.any(rule):
        return

    band_start = band_top - y
    band_end = band_bottom - y
    band = crop[band_start:band_end]

    # Preserve rule pixels connected to real non-rule handwriting ink immediately above/below.
    non_rule = (band > 0) & ~rule
    # Include the boundary rows right outside the band if they exist in crop
    ext_top = max(0, band_start - 2)
    ext_bot = min(crop.shape[0], band_end + 2)
    ext_non_rule = np.zeros((ext_bot - ext_top, width), dtype=np.uint8)
    rel_start = band_start - ext_top
    rel_end = rel_start + (band_end - band_start)
    if rel_start > 0:
        ext_non_rule[:rel_start] = (crop[ext_top:band_start] > 0).astype(np.uint8)
    ext_non_rule[rel_start:rel_end] = non_rule.astype(np.uint8)
    if ext_bot > band_end:
        ext_non_rule[rel_end:] = (crop[band_end:ext_bot] > 0).astype(np.uint8)

    rule_rows = np.flatnonzero(np.any(rule, axis=1))
    rule_thick = int(rule_rows[-1] - rule_rows[0] + 1) if len(rule_rows) > 0 else 1
    reach_v = min(max(3, rule_thick + 2), max(5, round(0.12 * unit_height)))
    keep_kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (3, 2 * reach_v + 1))
    near_stroke = cv2.dilate(ext_non_rule, keep_kernel)[rel_start:rel_end] > 0

    band[rule & ~near_stroke] = 0


def measure_word_baseline(
    binary_image: np.ndarray,
    word_bbox: tuple[int, int, int, int],
    baseline_y: int,
    unit_height: float,
    *,
    midline_y: Optional[int] = None,
    topline_y: Optional[int] = None,
) -> tuple[float, int]:
    """Measure bottom ink using pixels that the segmentation mask can trim from a word."""
    x, y, width, height = word_bbox
    search_bottom = baseline_y + int(_BODY_SEARCH_BELOW_RATIO * unit_height) + 1
    bottom = min(binary_image.shape[0], max(y + height, search_bottom))
    crop = binary_image[y:bottom, x : x + width].copy()

    # Look outside the word to distinguish long printed rules from handwriting.
    rule_span = max(20, round(1.25 * unit_height))
    # An even OpenCV kernel shifts the opened pixels at the word boundary.
    if rule_span % 2 == 0:
        rule_span += 1

    # Strip bare printed topline/midline pixels so intra-word gaps do not pull
    # per-column bottoms up to midline_y/topline_y.
    for upper_y in (topline_y, midline_y):
        if upper_y is not None and upper_y < baseline_y - max(4, round(0.20 * unit_height)):
            _strip_upper_ruling_band(crop, binary_image, word_bbox, upper_y, unit_height, rule_span)
    rule_top = max(y, baseline_y - max(4, round(0.20 * unit_height)))
    rule_bottom = min(bottom, search_bottom)
    effective_baseline_y = baseline_y
    if rule_top < rule_bottom:
        context_left = max(0, x - rule_span)
        context = binary_image[rule_top:rule_bottom, context_left : x + width + rule_span]
        horizontal = cv2.morphologyEx(
            context,
            cv2.MORPH_OPEN,
            cv2.getStructuringElement(cv2.MORPH_RECT, (rule_span, 1)),
        )
        _, labels = cv2.connectedComponents(horizontal)
        word_left = x - context_left
        word_right = word_left + width
        left = labels[:, :word_left]
        right = labels[:, word_right:]
        outside_labels = np.union1d(left, right)
        valid_outside = outside_labels[outside_labels > 0]
        if len(valid_outside) > 0:
            outside_mask = np.isin(labels, valid_outside)
            outside_mask[:, word_left:word_right] = False
            max_bow_px = max(4, round(0.18 * unit_height))
            rel_min = max(0, (baseline_y - max_bow_px) - rule_top)
            rel_max = min(outside_mask.shape[0], (baseline_y + max_bow_px) - rule_top + 1)
            if rel_max > rel_min:
                local_ys, _ = np.where(outside_mask[rel_min:rel_max, :])
                if len(local_ys) > 0:
                    effective_baseline_y = (
                        rule_top + rel_min + int(round(float(np.median(local_ys))))
                    )

        rule = np.isin(labels[:, word_left:word_right], valid_outside)
        # A rule visible on both sides can break into short fragments inside the word.
        rule |= (np.any(left > 0, axis=1) & np.any(right > 0, axis=1))[:, None]

        band_start = rule_top - y
        band = crop[band_start : rule_bottom - y]
        ink_above = crop[band_start - 1] > 0 if band_start else np.zeros(width, dtype=bool)
        for row_y, (ink_row, rule_row) in enumerate(zip(band, rule), start=rule_top):
            # Preserve 8-connected stroke contact down to the printed baseline so diagonal
            # curves (o, a, e, u) entering the ruling are not severed at its upper edge.
            if row_y <= effective_baseline_y:
                conn_above = ink_above.copy()
                if width > 1:
                    conn_above[1:] |= ink_above[:-1]
                    conn_above[:-1] |= ink_above[1:]
                ink_row[rule_row & ~conn_above] = 0
            else:
                ink_row[rule_row] = 0
            ink_above = ink_row > 0

    return compute_baseline_deviation(
        word_bbox, effective_baseline_y, unit_height, crop, ink_is_light=True
    )


def compute_baseline_deviation(
    word_bbox: Tuple[int, int, int, int],
    baseline_y: int,
    unit_height: float,
    binary_crop: Optional[np.ndarray] = None,
    *,
    ink_is_light: bool | None = None,
) -> Tuple[float, int]:
    """Compute normalized baseline deviation ratio and resting baseline y.

    Parameters
    ----------
    word_bbox : Tuple[int, int, int, int]
        Bounding box (x, y, w, h) in deskewed image coordinates.
    baseline_y : int
        Y-coordinate of the reference baseline guideline.
    unit_height : float
        Baseline-to-midline pixel height for normalization.
    binary_crop : Optional[np.ndarray]
        Binarized word crop, which may extend below the segmentation box.
    ink_is_light : bool | None
        Known foreground polarity, or None to infer it from the crop border.

    Returns
    -------
    Tuple[float, int]
        (deviation_ratio, measured_y) where deviation_ratio is relative to unit height
        and measured_y is the absolute Y-coordinate of the word's resting baseline.
    """
    _bbox_x, bbox_y, _bbox_w, bbox_h = word_bbox
    norm_unit = max(1.0, float(unit_height))

    if binary_crop is not None and binary_crop.size > 0:
        if ink_is_light is None:
            ink_mask = get_ink_mask(binary_crop)
        else:
            ink_mask = binary_crop > 128 if ink_is_light else binary_crop < 128

        # Suppress horizontal printed guidelines in the lower crop area (below baseline)
        # to prevent printed notebook lines from corrupting baseline measurement
        rel_base_y = baseline_y - bbox_y
        h_len = max(20, int(0.40 * binary_crop.shape[1]))
        if h_len < binary_crop.shape[1] and binary_crop.shape[0] > 0:
            h_lines = cv2.morphologyEx(
                ink_mask.astype(np.uint8),
                cv2.MORPH_OPEN,
                cv2.getStructuringElement(cv2.MORPH_RECT, (h_len, 1)),
            )
            if np.any(h_lines):
                line_mask_half = max(2, int(0.04 * norm_unit))
                h_lines_below = h_lines.copy()
                # Only suppress horizontal line remnants that lie strictly below the baseline_y zone
                cutoff = max(0, rel_base_y + line_mask_half + 1)
                if cutoff < h_lines.shape[0]:
                    h_lines_below[:cutoff, :] = 0
                    ink_mask[h_lines_below > 0] = False

        # Constrain search window for letter-body baseline:
        # A word's resting letter body baseline is near baseline_y.
        # Ink below baseline_y + 0.35 * unit_height belongs to descender loops (q, f, g, y, p)
        # or adjacent lower ruling lines.
        max_search_y = rel_base_y + int(_BODY_SEARCH_BELOW_RATIO * norm_unit)

        ink_ys, ink_xs = np.where(ink_mask)

        if len(ink_ys) > 0:
            col_bottoms = []
            unique_xs = np.unique(ink_xs)
            for x in unique_xs:
                col_ys = ink_ys[(ink_xs == x) & (ink_ys <= max_search_y)]
                if len(col_ys) > 0:
                    col_bottoms.append(int(np.max(col_ys)))

            if len(col_bottoms) > 0:
                y_bottom = bbox_y + int(np.percentile(col_bottoms, 60))
            else:
                valid_ys = ink_ys[ink_ys <= max_search_y]
                if len(valid_ys) > 0:
                    y_bottom = bbox_y + int(np.percentile(valid_ys, 60))
                else:
                    y_bottom = bbox_y + int(np.min(ink_ys))
        else:
            y_bottom = bbox_y + bbox_h
    else:
        y_bottom = bbox_y + bbox_h

    deviation_pixels = abs(y_bottom - baseline_y)
    deviation_ratio = deviation_pixels / norm_unit
    return round(float(deviation_ratio), 2), int(y_bottom)
