"""OpenCV Stroke Skeleton Tracing & Cursive Letter Zoning.

Converts word binary crops into SVG vector stroke paths (centerline pen trace)
and segments cursive words into letter zones for explainable visual feedback.
"""

from dataclasses import dataclass
from typing import List, Optional

import cv2
import numpy as np

from app.cv.alignment import char_width_prior
from app.ml.htr import ctc_forced_align


@dataclass
class LetterZone:
    """Character zone within a cursive word crop."""

    char: str
    bbox: List[int]  # [x, y, w, h] in absolute worksheet canvas space
    confidence: Optional[float] = None
    peak_t: Optional[int] = None


def morphological_skeleton(binary_inv: np.ndarray) -> np.ndarray:
    """Compute 1-pixel wide morphological skeleton of ink strokes."""
    if binary_inv is None or binary_inv.size == 0 or cv2.countNonZero(binary_inv) == 0:
        return (
            np.zeros_like(binary_inv)
            if binary_inv is not None
            else np.zeros((0, 0), dtype=np.uint8)
        )

    skeleton = np.zeros(binary_inv.shape, dtype=np.uint8)
    element = cv2.getStructuringElement(cv2.MORPH_CROSS, (3, 3))
    temp = np.empty_like(binary_inv)
    eroded = np.empty_like(binary_inv)
    img = binary_inv.copy()

    while True:
        cv2.erode(img, element, eroded)
        cv2.dilate(eroded, element, temp)
        cv2.subtract(img, temp, temp)
        cv2.bitwise_or(skeleton, temp, skeleton)
        img[:] = eroded
        if cv2.countNonZero(img) == 0:
            break
    return skeleton


def suppress_guidelines_preserving_strokes(
    binary_crop: np.ndarray,
    word_bbox: List[int],
    guideline_ys: Optional[List[int]] = None,
    tolerance_px: int = 2,
) -> np.ndarray:
    """Suppress preprinted notebook guidelines from binary crop while preserving strokes.

    Parameters
    ----------
    binary_crop : np.ndarray
        Binarized crop where ink > 0.
    word_bbox : List[int]
        Word bounding box [x0, y0, w, h] in canvas coordinates.
    guideline_ys : Optional[List[int]]
        Absolute Y-coordinates of detected guidelines on the canvas.
    tolerance_px : int
        Vertical half-width (in pixels) around guideline Y to examine.

    Returns
    -------
    np.ndarray
        Cleaned binary crop with guidelines suppressed and crossing strokes preserved.
    """
    if binary_crop is None or binary_crop.size == 0:
        return binary_crop

    cleaned = binary_crop.copy()
    if not guideline_ys or len(word_bbox) < 4:
        return cleaned

    h_crop, w_crop = cleaned.shape[:2]
    y0 = word_bbox[1]

    for gy in guideline_ys:
        rel_y = gy - y0
        if rel_y + tolerance_px < 0 or rel_y - tolerance_px >= h_crop:
            continue

        band_y1 = max(0, rel_y - tolerance_px)
        band_y2 = min(h_crop, rel_y + tolerance_px + 1)

        win_top_y1 = max(0, rel_y - tolerance_px - 4)
        win_top_y2 = max(0, rel_y - tolerance_px)

        win_bot_y1 = min(h_crop, rel_y + tolerance_px + 1)
        win_bot_y2 = min(h_crop, rel_y + tolerance_px + 5)

        for y in range(band_y1, band_y2):
            for x in range(w_crop):
                if cleaned[y, x] == 0:
                    continue

                x_min = max(0, x - 2)
                x_max = min(w_crop, x + 3)

                has_ink_above = win_top_y2 > win_top_y1 and np.any(
                    cleaned[win_top_y1:win_top_y2, x_min:x_max] > 0
                )
                has_ink_below = win_bot_y2 > win_bot_y1 and np.any(
                    cleaned[win_bot_y1:win_bot_y2, x_min:x_max] > 0
                )

                if not (has_ink_above and has_ink_below):
                    cleaned[y, x] = 0

    return cleaned


def extract_stroke_svg_paths(
    binary_crop: np.ndarray,
    word_bbox: List[int],
    epsilon_factor: float = 0.015,
    guideline_ys: Optional[List[int]] = None,
) -> List[str]:
    """Convert binary crop ink strokes into SVG path strings ("M x y L x y ...").
    Parameters
    ----------
    binary_crop : np.ndarray
        Binary crop image where ink pixels are > 0.
    word_bbox : List[int]
        Word bounding box [x0, y0, width, height] on the worksheet canvas.
    epsilon_factor : float
        Polyline simplification factor for Douglas-Peucker algorithm.
    guideline_ys : Optional[List[int]]
        Absolute Y-coordinates of detected guidelines on the canvas to suppress.

    Returns
    -------
    List[str]
        List of SVG path string definitions ('d' attribute).
    """
    if binary_crop is None or binary_crop.size == 0 or len(word_bbox) < 4:
        return []

    x0, y0, w_box, h_box = word_bbox[:4]
    h_crop, w_crop = binary_crop.shape[:2]

    if h_crop == 0 or w_crop == 0 or cv2.countNonZero(binary_crop) == 0:
        return []

    if guideline_ys:
        binary_crop = suppress_guidelines_preserving_strokes(binary_crop, word_bbox, guideline_ys)

    # Calculate scale factor if crop dimensions differ slightly from bbox dimensions
    scale_x = w_box / float(w_crop)
    scale_y = h_box / float(h_crop)

    # 1. Compute 1-pixel wide skeleton trace of handwriting ink
    skel = morphological_skeleton(binary_crop)

    if cv2.countNonZero(skel) == 0:
        return []

    # 2. Extract polyline contours from the skeleton
    contours, _ = cv2.findContours(skel, cv2.RETR_LIST, cv2.CHAIN_APPROX_NONE)

    svg_paths: List[str] = []
    for cnt in contours:
        if len(cnt) < 2:
            continue

        # Simplify contour to reduce vertex count while preserving curve fidelity
        peri = cv2.arcLength(cnt, False)
        epsilon = max(1.0, epsilon_factor * peri)
        approx = cv2.approxPolyDP(cnt, epsilon, False)

        if len(approx) < 2:
            continue

        path_cmds: List[str] = []
        for i, pt in enumerate(approx):
            px, py = pt[0]
            # Translate local crop coordinates to absolute canvas coordinates
            canvas_x = round(x0 + px * scale_x, 1)
            canvas_y = round(y0 + py * scale_y, 1)

            # Format float nicely without trailing .0 if integer
            x_str = f"{int(canvas_x)}" if canvas_x.is_integer() else f"{canvas_x:.1f}"
            y_str = f"{int(canvas_y)}" if canvas_y.is_integer() else f"{canvas_y:.1f}"

            if i == 0:
                path_cmds.append(f"M {x_str} {y_str}")
            else:
                path_cmds.append(f"L {x_str} {y_str}")

        svg_paths.append(" ".join(path_cmds))

    return svg_paths


def _snap_split_to_valley(
    smoothed: np.ndarray,
    target_split: float,
    search_start: int,
    search_end: int,
) -> int:
    """Snap a target split x-position to a nearby projection valley if one actually exists."""
    target_idx = int(round(target_split))
    if search_end <= search_start:
        return target_idx

    window = smoothed[search_start:search_end]
    min_offset = int(np.argmin(window))
    min_val = float(window[min_offset])
    clamped_target = max(search_start, min(search_end - 1, target_idx))
    target_val = float(smoothed[clamped_target])

    # Only snap away from the prior/CTC split when the valley is genuinely deeper
    if target_val > 0 and min_val < target_val * 0.92:
        return search_start + min_offset
    return clamped_target


def segment_word_letter_zones(
    binary_crop: np.ndarray,
    word_bbox: List[int],
    expected_text: Optional[str] = None,
    ctc_probs: Optional[np.ndarray] = None,
    effective_width_ratio: float = 1.0,
) -> List[LetterZone]:
    """Segment word crop into letter zones relative to the absolute worksheet canvas.

    Uses CTC forced alignment (when ``ctc_probs`` are available from SimpleHTR) or
    cursive character-width priors, snapped to vertical ink-projection valleys.
    """
    if not expected_text or len(expected_text) == 0 or len(word_bbox) < 4:
        return []

    x0, y0, w_box, h_box = word_bbox[:4]
    n_letters = len(expected_text)

    ctc_spans = (
        ctc_forced_align(
            probs=ctc_probs,
            target_text=expected_text,
            effective_width_ratio=effective_width_ratio,
        )
        if ctc_probs is not None
        else None
    )

    if ctc_spans is not None:
        fracs = [0.0] + [s["x_end_frac"] for s in ctc_spans]
        peak_ts: List[Optional[int]] = [s["peak_t"] for s in ctc_spans]
        confidences: List[float] = [float(s["confidence"]) for s in ctc_spans]
    else:
        weights = [char_width_prior(ch) for ch in expected_text]
        total_w = max(1e-6, sum(weights))
        fracs = [0.0]
        acc = 0.0
        for w_val in weights:
            acc += w_val
            fracs.append(acc / total_w)
        peak_ts = [None] * n_letters
        confidences = [0.92] * n_letters

    if binary_crop is None or binary_crop.size == 0 or cv2.countNonZero(binary_crop) == 0:
        zones: List[LetterZone] = []
        for i, char in enumerate(expected_text):
            x_min = int(round(x0 + fracs[i] * w_box))
            x_max = int(round(x0 + fracs[i + 1] * w_box))
            zones.append(
                LetterZone(
                    char=char,
                    bbox=[x_min, y0, max(1, x_max - x_min), h_box],
                    confidence=confidences[i] if ctc_spans is not None else 0.90,
                    peak_t=peak_ts[i],
                )
            )
        return zones

    h_crop, w_crop = binary_crop.shape[:2]
    scale_x = w_box / float(w_crop)

    # 1. Compute vertical projection profile (ink column density)
    proj = np.sum(binary_crop > 0, axis=0).astype(float)
    non_zero = np.where(proj > 0)[0]
    if len(non_zero) == 0:
        x_start, x_end = 0, w_crop
    else:
        x_start, x_end = int(non_zero[0]), int(non_zero[-1])

    span = max(1, x_end - x_start)

    # 2. Smooth vertical projection with 1D Gaussian blur to locate ligature valleys
    kernel_size = max(5, int(w_crop * 0.04))
    if kernel_size % 2 == 0:
        kernel_size += 1
    smoothed = cv2.GaussianBlur(proj.reshape(1, -1), (kernel_size, 1), 0).flatten()

    # 3. Map target fractions (CTC or width priors) into [x_start, x_end] and snap to valleys
    boundaries = [x_start]
    snap_ratio = 0.15 if ctc_spans is not None else 0.25
    min_step = max(3, int(span * 0.03))

    for i in range(n_letters - 1):
        target_split = x_start + fracs[i + 1] * span
        approx_letter_w = (fracs[i + 2] - fracs[i]) * 0.5 * span
        search_radius = max(2, int(approx_letter_w * snap_ratio))
        remaining_needed = (n_letters - 1 - i) * min_step
        search_start = max(boundaries[-1] + min_step, int(target_split - search_radius))
        search_end = min(x_end - remaining_needed, int(target_split + search_radius))

        if search_end > search_start:
            snapped_split = _snap_split_to_valley(smoothed, target_split, search_start, search_end)
        else:
            snapped_split = max(boundaries[-1] + 1, min(x_end - 1, int(round(target_split))))

        boundaries.append(snapped_split)

    boundaries.append(max(boundaries[-1] + 1, x_end))

    # 4. Construct LetterZone objects in absolute canvas coordinates
    zones: List[LetterZone] = []
    for i, char in enumerate(expected_text):
        c_min_crop = boundaries[i]
        c_max_crop = boundaries[i + 1]

        canvas_x = int(round(x0 + c_min_crop * scale_x))
        canvas_w = max(1, int(round((c_max_crop - c_min_crop) * scale_x)))

        zones.append(
            LetterZone(
                char=char,
                bbox=[canvas_x, y0, canvas_w, h_box],
                confidence=confidences[i],
                peak_t=peak_ts[i],
            )
        )

    return zones
