"""CV Pipeline §5: Segmentation — Line segmentation, Word segmentation, and Post-Segmentation Gate.

- §5.1 Line Segmentation: Row bands derived from deskewed guide lines (topline to baseline).
- §5.2 Word Segmentation: Column-gap projection profile per line with dynamic
  median-gap thresholding.
- §5.3 Post-Segmentation Gate: Compares detected word count against activity expected word count.
"""

import math
from dataclasses import dataclass, field
from typing import Callable, List, Optional, Sequence, Tuple

import cv2
import numpy as np

from app.cv.guide_lines import DeskewResult


@dataclass
class PostSegmentationRejection(Exception):
    """Raised when segmentation fails the post-segmentation quality gate (CV_PIPELINE §5.3)."""

    code: str
    message: str
    detected_words: int
    expected_words: int
    detected_text: Optional[str] = None


@dataclass
class WordSegment:
    """A single segmented word and its crops."""

    word_index: int
    bbox: Tuple[int, int, int, int]  # (x, y, w, h) in deskewed image coordinates
    gray_crop: np.ndarray  # Grayscale crop for CNN inference (§7)
    binary_crop: np.ndarray  # Binarized crop for feature extraction (§6)
    intra_word_gaps: List[float] = field(default_factory=list)  # Normalized to guideline unit
    raw_intra_word_gaps: List[int] = field(default_factory=list)  # Pixel widths
    core_x_span: Optional[Tuple[int, int]] = None  # Core-zone (x1, x2) in deskewed image coords


@dataclass
class LineSegment:
    """A single segmented writing line containing words and gap metrics."""

    line_index: int
    row_band: Tuple[int, int]  # (y_top, y_bottom)
    topline_y: int
    midline_y: int
    baseline_y: int
    words: List[WordSegment] = field(default_factory=list)
    word_gaps: List[float] = field(default_factory=list)  # Normalized to guideline unit
    raw_word_gaps: List[int] = field(default_factory=list)  # Pixel widths
    intra_word_gaps: List[float] = field(default_factory=list)  # All intra-word gaps on this line


@dataclass
class SegmentationResult:
    """Complete output of the segmentation stage."""

    lines: List[LineSegment]
    total_word_count: int


def validate_segmentation(detected_words: int, expected_words: int) -> None:
    """Validate detected word count against expected target word count (CV_PIPELINE §5.3).

    Raises
    ------
    PostSegmentationRejection
        If detected word count is zero or wildly off from expected word count.
    """
    if expected_words <= 0:
        return

    if detected_words == 0:
        raise PostSegmentationRejection(
            code="SEGMENTATION_COUNT_MISMATCH",
            message="No handwriting detected on worksheet.",
            detected_words=0,
            expected_words=expected_words,
        )

    if expected_words == 1:
        min_allowed = 1
        max_allowed = 1
    elif expected_words == 2:
        min_allowed = 2
        max_allowed = 3
    else:
        # For 3+ words, allow at most 1 word difference for short prompts (<= 5 words),
        # and up to 20-25% variance for longer sentences.
        slack_under = max(1, math.floor(expected_words * 0.20))
        slack_over = max(1, math.ceil(expected_words * 0.25))
        min_allowed = max(2, expected_words - slack_under)
        max_allowed = expected_words + slack_over

    if detected_words < min_allowed or detected_words > max_allowed:
        raise PostSegmentationRejection(
            code="SEGMENTATION_COUNT_MISMATCH",
            message=(
                f"Detected {detected_words} words, which differs significantly "
                f"from expected {expected_words} words."
            ),
            detected_words=detected_words,
            expected_words=expected_words,
        )


def validate_cursive_script(
    lines: List[LineSegment],
    detected_words: int,
    expected_words: Optional[int] = None,
    min_connectivity_threshold: float = 0.40,
    all_guideline_ys: Optional[Sequence[int]] = None,
) -> None:
    """Validate that handwriting exhibits continuous cursive stroke connectivity (CV_PIPELINE §5.4).

    In cursive penmanship, characters within a word are joined by continuous
    ligatures across the core ruling zone, producing connected ink components
    that span the majority of the word width. In printed (manuscript) handwriting,
    each letter is an isolated glyph, resulting in disconnected components.

    Parameters
    ----------
    lines : List[LineSegment]
        Segmented writing lines containing words and their crops.
    detected_words : int
        Total words detected across all lines.
    expected_words : Optional[int]
        Target expected words from activity prompt text if available.
    min_connectivity_threshold : float, default=0.40
        Minimum ratio of maximum connected component width to word bounding box width.
    all_guideline_ys : Optional[Sequence[int]]
        All detected guideline Y-positions across the worksheet to prevent guidelines
        from neighboring lines or baseline fragments from creating false ligatures.

    Raises
    ------
    PostSegmentationRejection
        If handwriting appears to be printed rather than cursive
        (code "QUALITY_GATE_SCRIPT_NOT_CURSIVE").
    """
    word_ratios: List[float] = []

    for line in lines:
        unit_h = max(1.0, float(line.baseline_y - line.midline_y))
        line_mask_half = max(3, int(0.05 * unit_h))
        # Words must be wide enough to contain multiple characters (>= 1.1x guideline height)
        min_word_w = int(1.1 * unit_h)

        for w in line.words:
            if w.bbox[2] < min_word_w:
                continue

            crop = w.binary_crop.copy()
            ink = (crop > 0).astype(np.uint8)

            # Suppress ruling lines to prevent them from acting as false ligatures
            guidelines_to_mask = set((line.topline_y, line.midline_y, line.baseline_y))
            if all_guideline_ys is not None:
                for gy in all_guideline_ys:
                    if w.bbox[1] - line_mask_half <= gy <= w.bbox[1] + w.bbox[3] + line_mask_half:
                        guidelines_to_mask.add(gy)

            for gy in guidelines_to_mask:
                rel_y = gy - w.bbox[1]
                y1 = max(0, rel_y - line_mask_half)
                y2 = min(crop.shape[0], rel_y + line_mask_half + 1)
                if y1 < crop.shape[0] and y2 > 0:
                    ink[y1:y2, :] = 0

            n_cc, _, stats, _ = cv2.connectedComponentsWithStats(ink)
            if n_cc <= 1:
                continue

            min_area = max(15, int(0.02 * (unit_h**2)))
            max_aspect_ratio = 6.0
            max_sliver_height = max(4, int(0.18 * unit_h))

            # Exclude extreme horizontal ruling slivers (narrow in height but spanning wide)
            valid_stats = [
                s
                for s in stats[1:]
                if s[cv2.CC_STAT_AREA] >= min_area
                and not (
                    s[cv2.CC_STAT_WIDTH] / max(1, s[cv2.CC_STAT_HEIGHT]) > max_aspect_ratio
                    and s[cv2.CC_STAT_HEIGHT] < max_sliver_height
                )
            ]
            if not valid_stats:
                continue

            max_cc_w = max(s[cv2.CC_STAT_WIDTH] for s in valid_stats)
            ratio = max_cc_w / max(1, w.bbox[2])
            word_ratios.append(ratio)

    if len(word_ratios) >= 1:
        mean_ratio = float(np.mean(word_ratios))
        failing_count = sum(1 for r in word_ratios if r < min_connectivity_threshold)
        failing_fraction = failing_count / len(word_ratios)

        if (
            (len(word_ratios) == 1 and mean_ratio < 0.35)
            or (
                len(word_ratios) == 2
                and (mean_ratio < min_connectivity_threshold or failing_fraction >= 0.50)
            )
            or (
                len(word_ratios) >= 3
                and (mean_ratio < min_connectivity_threshold or failing_fraction >= 0.70)
            )
        ):
            exp_words = expected_words if expected_words is not None else detected_words
            raise PostSegmentationRejection(
                code="QUALITY_GATE_SCRIPT_NOT_CURSIVE",
                message=(
                    "Handwriting appears to be printed rather than cursive. "
                    "WriteWise assesses cursive penmanship. "
                    "Please complete the activity in continuous cursive handwriting."
                ),
                detected_words=detected_words,
                expected_words=exp_words,
            )


def _find_ink_runs(
    proj: np.ndarray, ink_threshold: int = 1, min_run_width: int = 2
) -> List[Tuple[int, int]]:
    """Find contiguous column spans where vertical ink projection exceeds threshold."""
    runs = []
    in_run = False
    run_start = 0

    for x, count in enumerate(proj):
        if count > ink_threshold:
            if not in_run:
                in_run = True
                run_start = x
        else:
            if in_run:
                in_run = False
                if (x - run_start) >= min_run_width:
                    runs.append((run_start, x))

    if in_run and (len(proj) - run_start) >= min_run_width:
        runs.append((run_start, len(proj)))

    return runs


def _is_descender_bleed_from_above(
    deskew_binary: np.ndarray,
    bbox_x: int,
    bbox_y: int,
    bbox_w: int,
    bbox_h: int,
    prev_mid_y: int,
    prev_base_y: int,
    curr_top_y: int,
    curr_mid_y: int,
    curr_base_y: int,
    unit_height: float,
) -> bool:
    """Return True if >= 70% of candidate word ink connects across prev_base_y to row i-1."""
    img_h, img_w = deskew_binary.shape[:2]
    pad_x = max(8, int(0.25 * unit_height))
    sx1 = max(0, bbox_x - pad_x)
    sx2 = min(img_w, bbox_x + bbox_w + pad_x)
    sy1 = max(0, prev_mid_y)
    sy2 = min(img_h, max(bbox_y + bbox_h, curr_base_y + int(0.10 * unit_height)))
    if sy2 <= sy1 or sx2 <= sx1 or prev_base_y <= sy1:
        return False

    slice_bin = (deskew_binary[sy1:sy2, sx1:sx2] > 0).astype(np.uint8) * 255

    # Suppress horizontal ruling lines while preserving vertical/diagonal stroke bridges
    line_half = max(2, int(0.05 * unit_height))
    bridge_reach = line_half + max(4, int(0.06 * unit_height))
    sh, sw = slice_bin.shape
    for gy in (prev_base_y, curr_top_y, curr_mid_y, curr_base_y):
        ry = gy - sy1
        if ry + line_half < 0 or ry - line_half >= sh:
            continue
        by1 = max(0, ry - line_half)
        by2 = min(sh, ry + line_half + 1)
        above_y1 = max(0, ry - bridge_reach)
        above_y2 = max(0, ry - line_half)
        below_y1 = min(sh, ry + line_half + 1)
        below_y2 = min(sh, ry + bridge_reach + 1)

        if above_y2 > above_y1 and below_y2 > below_y1:
            has_above = np.any(slice_bin[above_y1:above_y2, :] > 0, axis=0)
            has_below = np.any(slice_bin[below_y1:below_y2, :] > 0, axis=0)
            # Dilate bridge columns by 2px horizontally to tolerate slanted strokes
            bridge_mask = (has_above & has_below).astype(np.uint8)[None, :]
            bridge = cv2.dilate(bridge_mask, np.ones((1, 5), np.uint8))[0] > 0
            slice_bin[by1:by2, ~bridge] = 0
        else:
            slice_bin[by1:by2, :] = 0

    n_cc, labels, _, _ = cv2.connectedComponentsWithStats(slice_bin)
    if n_cc <= 1:
        return False

    # Labels present inside line i-1's core zone (above prev_base_y)
    prev_core_end = max(1, (prev_base_y - sy1) - max(2, int(0.05 * unit_height)))
    above_labels = set(np.unique(labels[:prev_core_end, :])) - {0}
    if not above_labels:
        return False

    # Candidate word mask in slice coordinates
    cy1 = max(0, bbox_y - sy1)
    cy2 = min(sh, bbox_y + bbox_h - sy1)
    cx1 = max(0, bbox_x - sx1)
    cx2 = min(sw, bbox_x + bbox_w - sx1)
    cand_labels = labels[cy1:cy2, cx1:cx2]
    cand_ink = cand_labels > 0
    total_cand_ink = int(np.sum(cand_ink))
    if total_cand_ink == 0:
        return False

    connected_ink = int(np.sum(np.isin(cand_labels, list(above_labels))))
    return (connected_ink / total_cand_ink) >= 0.70


def _make_word_from_span(
    proj_mask: np.ndarray,
    deskew: DeskewResult,
    band_top: int,
    band_bottom: int,
    top_y: int,
    mid_y: int,
    base_y: int,
    x_start: int,
    x_end: int,
    word_index: int,
    unit_height: float,
    img_w: int,
    img_h: int,
    v_margin_mask: np.ndarray | None = None,
) -> Optional[WordSegment]:
    """Build a filtered WordSegment for a horizontal span [x_start, x_end) on a line."""
    word_ink = proj_mask[:, x_start:x_end]
    ys, xs = np.where(word_ink > 0)
    if len(xs) == 0:
        return None

    bbox_x = int(x_start + np.min(xs))
    bbox_y = int(band_top + np.min(ys))
    bbox_w = int(np.max(xs) - np.min(xs) + 1)
    bbox_h = int(np.max(ys) - np.min(ys) + 1)
    ink_pixel_count = len(xs)

    if bbox_w > int(img_w * 0.85) or (bbox_w / max(1, bbox_h) > 12.0):
        return None

    min_w = max(10, int(0.12 * unit_height))
    min_h = max(8, int(0.10 * unit_height))
    min_area = max(20, int(0.06 * (unit_height**2)))
    if bbox_w < min_w or bbox_h < min_h or ink_pixel_count < min_area:
        return None

    core_y1 = max(0, mid_y - band_top - int(0.05 * unit_height))
    core_y2 = min(proj_mask.shape[0], base_y - band_top + int(0.05 * unit_height))
    if core_y2 > core_y1:
        if np.sum(word_ink[core_y1:core_y2, :] > 0) < max(12, int(0.03 * (unit_height**2))):
            return None

    bbox_x = max(0, min(img_w - 1, bbox_x))
    bbox_y = max(0, min(img_h - 1, bbox_y))
    bbox_w = max(1, min(img_w - bbox_x, bbox_w))
    bbox_h = max(1, min(img_h - bbox_y, bbox_h))

    gray_crop = deskew.gray[bbox_y : bbox_y + bbox_h, bbox_x : bbox_x + bbox_w]
    binary_crop = deskew.binary[bbox_y : bbox_y + bbox_h, bbox_x : bbox_x + bbox_w]

    # Recompute intra-word gaps within this span
    ink_threshold = max(3, int(0.05 * unit_height))
    min_run_width = max(2, int(0.04 * unit_height))
    sub_proj = np.sum(proj_mask[:, bbox_x : bbox_x + bbox_w] > 0, axis=0)
    sub_runs = _find_ink_runs(sub_proj, ink_threshold=ink_threshold, min_run_width=min_run_width)
    raw_intra = [sub_runs[idx + 1][0] - sub_runs[idx][1] for idx in range(len(sub_runs) - 1)]
    norm_intra = [round(g / unit_height, 3) for g in raw_intra]

    core_x_span: Optional[Tuple[int, int]] = None
    if core_y2 > core_y1:
        _, core_xs = np.where(word_ink[core_y1:core_y2, :] > 0)
        if len(core_xs) > 0:
            core_x_span = (int(x_start + np.min(core_xs)), int(x_start + np.max(core_xs) + 1))

    return WordSegment(
        word_index=word_index,
        bbox=(bbox_x, bbox_y, bbox_w, bbox_h),
        gray_crop=gray_crop,
        binary_crop=binary_crop,
        intra_word_gaps=norm_intra,
        raw_intra_word_gaps=raw_intra,
        core_x_span=core_x_span,
    )


def _find_best_tight_split_x(
    proj_mask: np.ndarray,
    word: WordSegment,
    unit_height: float,
    median_word_w: float,
    num_total_words: int,
) -> Optional[Tuple[int, float]]:
    """Find an interior gap or deep valley inside an abnormally wide word to split merged words.

    Returns (split_x_canvas, score) or None.
    """
    bx, _, bw, _ = word.bbox
    if num_total_words >= 2:
        min_candidate_w = max(2.2 * unit_height, 1.45 * median_word_w)
    else:
        min_candidate_w = 3.2 * unit_height

    if bw < min_candidate_w:
        return None

    ink_threshold = max(3, int(0.05 * unit_height))
    min_run_width = max(2, int(0.04 * unit_height))
    min_side_w = max(16, int(0.45 * unit_height))

    sub_proj = np.sum(proj_mask[:, bx : bx + bw] > 0, axis=0)
    runs = _find_ink_runs(sub_proj, ink_threshold=ink_threshold, min_run_width=min_run_width)

    # Pass A: clear gaps (proj <= ink_threshold) inside [min_side_w .. bw - min_side_w]
    interior_gaps: List[Tuple[int, int, int]] = []
    all_non_fissure: List[int] = []
    min_fissure = max(3, int(0.05 * unit_height))
    for idx in range(len(runs) - 1):
        g_start = runs[idx][1]
        g_end = runs[idx + 1][0]
        g_w = g_end - g_start
        if g_w >= min_fissure:
            all_non_fissure.append(g_w)
        if g_start >= min_side_w and (bw - g_end) >= min_side_w:
            interior_gaps.append((g_start, g_end, g_w))

    min_tight_gap = max(14, int(0.20 * unit_height))
    if interior_gaps:
        widest = max(interior_gaps, key=lambda g: g[2])
        others = [g for g in all_non_fissure if g != widest[2]]
        # Keep duplicate widest widths if multiple equal gaps exist
        if all_non_fissure.count(widest[2]) > 1:
            others.append(widest[2])
        med_other = float(np.median(others)) if others else 0.0
        if widest[2] >= min_tight_gap and (med_other <= 0 or widest[2] >= 2.0 * med_other):
            split_x = bx + (widest[0] + widest[1]) // 2
            return split_x, widest[2] / unit_height

    # Pass B: low-ink valleys (e.g. a thin cursive exit tail touching the next word)
    if num_total_words >= 2 and bw < max(2.6 * unit_height, 1.55 * median_word_w):
        return None

    valley_thresh = max(ink_threshold + 2, int(0.08 * unit_height))
    valley_runs = _find_ink_runs(
        (sub_proj <= valley_thresh).astype(np.int32) * 2,
        ink_threshold=1,
        min_run_width=max(4, int(0.05 * unit_height)),
    )
    interior_valleys = [
        (vs, ve, ve - vs) for vs, ve in valley_runs if vs >= min_side_w and (bw - ve) >= min_side_w
    ]
    if not interior_valleys:
        return None

    widest_v = max(interior_valleys, key=lambda v: v[2])
    other_vs = [ve - vs for vs, ve in valley_runs if (vs, ve, ve - vs) != widest_v]
    med_v = float(np.median(other_vs)) if other_vs else 0.0
    min_valley_w = max(14, int(0.22 * unit_height))
    if widest_v[2] >= min_valley_w and (med_v <= 0 or widest_v[2] >= 2.0 * med_v):
        split_x = bx + (widest_v[0] + widest_v[1]) // 2
        return split_x, (widest_v[2] / unit_height) * 0.8

    return None


MIN_WORD_GAP_RATIO = 0.42
MAX_WORD_GAP_RATIO = 0.95
DEFAULT_WORD_GAP_RATIO = 0.60


@dataclass
class _CoreGroup:
    """An ordered horizontal cluster of core-zone connected components + attached diacritics."""

    core_x1: int
    core_x2: int
    full_x1: int
    full_x2: int
    full_y1: int
    full_y2: int
    component_labels: List[int] = field(default_factory=list)


@dataclass
class _RowState:
    """Intermediate per-row state produced by Pass 1 for Pass 2 word clustering."""

    line_index: int
    band_top: int
    band_bottom: int
    top_y: int
    mid_y: int
    base_y: int
    unit_height: float
    proj_mask: np.ndarray
    core_groups: List[_CoreGroup]
    cc_labels: Optional[np.ndarray]


def _word_gap_px(w1: WordSegment, w2: WordSegment) -> int:
    """Compute pixel gap between consecutive words using core_x_span when available."""
    if w1.core_x_span is not None and w2.core_x_span is not None:
        return max(0, w2.core_x_span[0] - w1.core_x_span[1])
    return max(0, w2.bbox[0] - (w1.bbox[0] + w1.bbox[2]))


def _suppress_color_rulings(
    proj_mask: np.ndarray,
    band_color: Optional[np.ndarray],
    band_gray: np.ndarray,
) -> np.ndarray:
    """Zero light chromatic blue/red ruling pixels in proj_mask while preserving dark ink."""
    if band_color is None or band_color.ndim != 3 or band_color.shape[:2] != proj_mask.shape[:2]:
        return proj_mask
    h = proj_mask.shape[0]
    v_ksize = max(9, int(h * 0.08))
    if v_ksize % 2 == 0:
        v_ksize += 1
    v_kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (1, v_ksize))

    b_ch, g_ch, r_ch = cv2.split(band_color)
    red_diff = cv2.subtract(r_ch, cv2.max(g_ch, b_ch))
    red_prom = cv2.subtract(red_diff, cv2.morphologyEx(red_diff, cv2.MORPH_OPEN, v_kernel))

    blue_diff = cv2.subtract(b_ch, cv2.max(r_ch, g_ch))
    blue_prom = cv2.subtract(blue_diff, cv2.morphologyEx(blue_diff, cv2.MORPH_OPEN, v_kernel))

    chromatic_ruling = (red_prom >= 12) | (blue_prom >= 12)
    light_pixels = band_gray > 75
    out = proj_mask.copy()
    out[chromatic_ruling & light_pixels] = 0
    return out


def _erase_ruling_strip_preserving_bridges(
    proj_mask: np.ndarray,
    band_top: int,
    guidelines: Sequence[int],
    unit_height: float,
) -> np.ndarray:
    """Erase horizontal ruling strips around guidelines while keeping crossing stroke bridges."""
    out = proj_mask.copy()
    sh = out.shape[0]
    line_half = max(3, int(0.06 * unit_height))
    bridge_reach = line_half + max(4, int(0.06 * unit_height))

    for gy in guidelines:
        rel_y = gy - band_top
        if rel_y + line_half < 0 or rel_y - line_half >= sh:
            continue
        by1 = max(0, rel_y - line_half)
        by2 = min(sh, rel_y + line_half + 1)
        above_y1 = max(0, rel_y - bridge_reach)
        above_y2 = max(0, rel_y - line_half)
        below_y1 = min(sh, rel_y + line_half + 1)
        below_y2 = min(sh, rel_y + bridge_reach + 1)

        if above_y2 > above_y1 and below_y2 > below_y1:
            has_above = np.any(out[above_y1:above_y2, :] > 0, axis=0)
            has_below = np.any(out[below_y1:below_y2, :] > 0, axis=0)
            bridge_mask = (has_above & has_below).astype(np.uint8)[None, :]
            bridge = cv2.dilate(bridge_mask, np.ones((1, 5), np.uint8))[0] > 0

            # Also preserve shallowly sloping or thick ligatures inside the ruling strip
            # whose vertical ink height clearly exceeds the thin printed ruling thickness.
            strip_col_h = np.sum(out[by1:by2, :] > 0, axis=0)
            nonzero_cols = strip_col_h[strip_col_h > 0]
            if len(nonzero_cols) > int(0.25 * out.shape[1]):
                ruling_h = int(np.median(nonzero_cols))
                thick_bridge = strip_col_h >= max(5, ruling_h + 2)
                bridge = bridge | thick_bridge

            out[by1:by2, ~bridge] = 0
        else:
            out[by1:by2, :] = 0
    return out


def _extract_line_core_groups(
    proj_mask: np.ndarray,
    band_top: int,
    top_y: int,
    mid_y: int,
    base_y: int,
    unit_height: float,
    img_w: int,
    deskew_binary: Optional[np.ndarray] = None,
    prev_mid_y: Optional[int] = None,
    prev_base_y: Optional[int] = None,
) -> tuple[List[_CoreGroup], np.ndarray]:
    """Extract ordered core-zone component groups and attach nearby floating diacritics."""
    band_h, _ = proj_mask.shape[:2]
    n_cc, labels, stats, _ = cv2.connectedComponentsWithStats((proj_mask > 0).astype(np.uint8))
    if n_cc <= 1:
        return [], labels

    core_y1 = max(0, mid_y - band_top - int(0.15 * unit_height))
    core_y2 = min(band_h, base_y - band_top + int(0.15 * unit_height))
    min_speck = max(6, int(0.004 * (unit_height**2)))
    min_core_px = max(6, int(0.01 * (unit_height**2)))
    max_diacritic_area = max(40, int(0.15 * (unit_height**2)))
    check_descender_bleed = (
        deskew_binary is not None and prev_mid_y is not None and prev_base_y is not None
    )

    core_items: List[_CoreGroup] = []
    floating_items: List[tuple[int, int, int, int, int]] = []  # (label, x1, x2, y1, y2)

    for lbl in range(1, n_cc):
        x = int(stats[lbl, cv2.CC_STAT_LEFT])
        y = int(stats[lbl, cv2.CC_STAT_TOP])
        w = int(stats[lbl, cv2.CC_STAT_WIDTH])
        h = int(stats[lbl, cv2.CC_STAT_HEIGHT])
        area = int(stats[lbl, cv2.CC_STAT_AREA])

        if area < min_speck:
            continue
        if w > int(img_w * 0.85) or (w / max(1, h) > 12.0):
            continue

        comp_sub = labels[y : y + h, x : x + w] == lbl
        cy1 = max(y, core_y1)
        cy2 = min(y + h, core_y2)
        core_px = 0
        core_xs = np.array([], dtype=np.int64)
        if cy2 > cy1:
            core_slice = comp_sub[cy1 - y : cy2 - y, :]
            _, core_xs = np.where(core_slice)
            core_px = int(len(core_xs))

        if core_px >= min_core_px:
            if check_descender_bleed and _is_descender_bleed_from_above(
                deskew_binary=deskew_binary,  # type: ignore[arg-type]
                bbox_x=x,
                bbox_y=band_top + y,
                bbox_w=w,
                bbox_h=h,
                prev_mid_y=prev_mid_y,  # type: ignore[arg-type]
                prev_base_y=prev_base_y,  # type: ignore[arg-type]
                curr_top_y=top_y,
                curr_mid_y=mid_y,
                curr_base_y=base_y,
                unit_height=unit_height,
            ):
                continue
            cx1 = int(x + np.min(core_xs))
            cx2 = int(x + np.max(core_xs) + 1)
            core_items.append(
                _CoreGroup(
                    core_x1=cx1,
                    core_x2=cx2,
                    full_x1=x,
                    full_x2=x + w,
                    full_y1=y,
                    full_y2=y + h,
                    component_labels=[lbl],
                )
            )
        elif area <= max_diacritic_area:
            floating_items.append((lbl, x, x + w, y, y + h))

    if not core_items:
        return [], labels

    # Sort by core-zone left edge and merge horizontally overlapping core components
    core_items.sort(key=lambda g: (g.core_x1, g.core_x2))
    overlap_tol = max(2, int(0.03 * unit_height))
    merged_groups: List[_CoreGroup] = [core_items[0]]
    for item in core_items[1:]:
        prev = merged_groups[-1]
        if item.core_x1 <= prev.core_x2 + overlap_tol:
            prev.core_x2 = max(prev.core_x2, item.core_x2)
            prev.full_x1 = min(prev.full_x1, item.full_x1)
            prev.full_x2 = max(prev.full_x2, item.full_x2)
            prev.full_y1 = min(prev.full_y1, item.full_y1)
            prev.full_y2 = max(prev.full_y2, item.full_y2)
            prev.component_labels.extend(item.component_labels)
        else:
            merged_groups.append(item)

    # Attach floating diacritics (i-dots, t-bars) to nearest horizontally compatible group
    max_attach_dist = max(10, int(0.30 * unit_height))
    for lbl, fx1, fx2, fy1, fy2 in floating_items:
        best_grp: Optional[_CoreGroup] = None
        best_dist = max_attach_dist + 1
        for grp in merged_groups:
            if fx2 >= grp.full_x1 and fx1 <= grp.full_x2:
                dist = 0
            else:
                dist = min(abs(fx1 - grp.full_x2), abs(grp.full_x1 - fx2))
            if dist < best_dist:
                best_dist = dist
                best_grp = grp
        if best_grp is not None and best_dist <= max_attach_dist:
            best_grp.full_x1 = min(best_grp.full_x1, fx1)
            best_grp.full_x2 = max(best_grp.full_x2, fx2)
            best_grp.full_y1 = min(best_grp.full_y1, fy1)
            best_grp.full_y2 = max(best_grp.full_y2, fy2)
            best_grp.component_labels.append(lbl)

    return merged_groups, labels


def _compute_worksheet_split_threshold(all_norm_gaps: Sequence[float]) -> float:
    """Compute a worksheet-wide 1D bimodal threshold separating intra-word vs inter-word gaps."""
    non_fissure = sorted(g for g in all_norm_gaps if g >= 0.08)
    if not non_fissure:
        return DEFAULT_WORD_GAP_RATIO
    if len(non_fissure) == 1:
        return (
            MIN_WORD_GAP_RATIO if non_fissure[0] >= MIN_WORD_GAP_RATIO else DEFAULT_WORD_GAP_RATIO
        )
    if non_fissure[0] >= MIN_WORD_GAP_RATIO:
        return MIN_WORD_GAP_RATIO
    if non_fissure[-1] < MIN_WORD_GAP_RATIO:
        return DEFAULT_WORD_GAP_RATIO

    vals = np.asarray(non_fissure, dtype=np.float64)
    best_var = float("inf")
    best_split_idx = -1
    for split_idx in range(1, len(vals)):
        low = vals[:split_idx]
        high = vals[split_idx:]
        within_var = float(np.var(low) * len(low) + np.var(high) * len(high))
        if within_var < best_var:
            best_var = within_var
            best_split_idx = split_idx

    if best_split_idx > 0:
        low_cluster = vals[:best_split_idx]
        high_cluster = vals[best_split_idx:]
        low_mean = float(np.mean(low_cluster))
        high_mean = float(np.mean(high_cluster))

        if high_mean >= 1.6 * max(low_mean, 0.12) and high_mean >= MIN_WORD_GAP_RATIO:
            midpoint = 0.5 * (float(low_cluster[-1]) + float(high_cluster[0]))
            return float(max(MIN_WORD_GAP_RATIO, min(MAX_WORD_GAP_RATIO, midpoint)))

    return DEFAULT_WORD_GAP_RATIO


def _create_word_segment_from_cluster(
    cluster: List[_CoreGroup],
    cluster_intra_gaps: List[int],
    row: _RowState,
    deskew: DeskewResult,
    word_index: int,
    img_w: int,
    img_h: int,
) -> Optional[WordSegment]:
    """Build and filter a WordSegment from a cluster of same-line _CoreGroups."""
    if row.cc_labels is None:
        return None
    member_labels = [lbl for grp in cluster for lbl in grp.component_labels]
    if not member_labels:
        return None

    band_height = row.band_bottom - row.band_top
    cl_x1 = min(grp.full_x1 for grp in cluster)
    cl_x2 = max(grp.full_x2 for grp in cluster)
    cl_y1 = min(grp.full_y1 for grp in cluster)
    cl_y2 = max(grp.full_y2 for grp in cluster)

    sub_labels = row.cc_labels[cl_y1:cl_y2, cl_x1:cl_x2]
    word_sub_mask = np.isin(sub_labels, member_labels)
    ys_local, xs_local = np.where(word_sub_mask)
    if len(xs_local) == 0:
        return None

    ys = ys_local + cl_y1
    xs = xs_local + cl_x1
    bbox_x = int(np.min(xs))
    bbox_y = int(row.band_top + np.min(ys))
    bbox_w = int(np.max(xs) - np.min(xs) + 1)
    bbox_h = int(np.max(ys) - np.min(ys) + 1)
    ink_pixel_count = int(len(xs))

    # Build per-word band mask containing only this word's component labels
    word_ink = np.zeros((band_height, bbox_w), dtype=np.uint8)
    word_ink[ys, xs - bbox_x] = 255

    # 1. Filter out full-width line artifacts (uncut ruling remnants or borders)
    if bbox_w > int(img_w * 0.85) or (bbox_w / max(1, bbox_h) > 12.0):
        return None

    # 2. Filter out straight vertical margins, preserving tall cursive letters.
    if (bbox_h / max(1, bbox_w) > 3.0) and (bbox_h > int(0.65 * band_height)):
        row_counts = np.bincount(ys)
        ink_rows = np.flatnonzero(row_counts)
        row_centers = np.bincount(ys, weights=xs)[ink_rows] / row_counts[ink_rows]
        straight_centers = np.polyval(np.polyfit(ink_rows, row_centers, 1), ink_rows)
        curvature = float(np.sqrt(np.mean((row_centers - straight_centers) ** 2)))
        if curvature < max(2.0, 0.04 * row.unit_height):
            return None

    # 3. Filter out low-density noise clouds across blank lines
    density = ink_pixel_count / max(1, bbox_w * bbox_h)
    if bbox_w > int(0.5 * row.unit_height) and density < 0.08:
        return None

    # 4. Filter out tiny dust / noise specks
    min_w = max(10, int(0.12 * row.unit_height))
    min_h = max(8, int(0.10 * row.unit_height))
    min_area = max(20, int(0.06 * (row.unit_height**2)))
    if bbox_w < min_w or bbox_h < min_h or ink_pixel_count < min_area:
        return None

    # 5. Filter out outer image border noise (shadows/table edges touching extremities)
    if bbox_y < int(0.015 * img_h) or (bbox_y + bbox_h) > int(0.985 * img_h):
        return None
    if bbox_x < int(0.01 * img_w) or (bbox_x + bbox_w) > int(0.99 * img_w):
        return None

    # 6. Candidate must intersect the ruling line's core zone.
    core_y1 = max(0, row.mid_y - row.band_top - int(0.05 * row.unit_height))
    core_y2 = min(row.proj_mask.shape[0], row.base_y - row.band_top + int(0.05 * row.unit_height))
    if core_y2 > core_y1:
        core_ink = np.sum(word_ink[core_y1:core_y2, :] > 0)
        if core_ink < max(12, int(0.03 * (row.unit_height**2))):
            return None

    # 6b. Reject descender tails or upper-zone overhangs entering from above midline
    # without substantive body ink reaching the lower core zone of this ruling line.
    upper_y1 = max(0, row.top_y - row.band_top - int(0.05 * row.unit_height))
    upper_y2 = max(upper_y1, row.mid_y - row.band_top - int(0.05 * row.unit_height))
    lower_y1 = max(0, row.mid_y - row.band_top + int(0.35 * row.unit_height))
    lower_y2 = min(row.proj_mask.shape[0], row.base_y - row.band_top + int(0.10 * row.unit_height))
    if upper_y2 > upper_y1 and lower_y2 > lower_y1:
        upper_ink = int(np.sum(word_ink[upper_y1:upper_y2, :] > 0))
        lower_core_ink = int(np.sum(word_ink[lower_y1:lower_y2, :] > 0))
        min_upper_ink = max(12, int(0.03 * (row.unit_height**2)))
        min_lower_ink = max(8, int(0.015 * (row.unit_height**2)))
        if upper_ink >= min_upper_ink and (
            lower_core_ink < min_lower_ink or lower_core_ink < 0.15 * upper_ink
        ):
            return None

    # 6c. Reject deep descenders physically connected across prev_base_y to row i-1
    if row.line_index > 0 and _is_descender_bleed_from_above(
        deskew_binary=deskew.binary,
        bbox_x=bbox_x,
        bbox_y=bbox_y,
        bbox_w=bbox_w,
        bbox_h=bbox_h,
        prev_mid_y=deskew.midline_y[row.line_index - 1],
        prev_base_y=deskew.baseline_y[row.line_index - 1],
        curr_top_y=row.top_y,
        curr_mid_y=row.mid_y,
        curr_base_y=row.base_y,
        unit_height=row.unit_height,
    ):
        return None

    # Safe boundary clamping
    bbox_x = max(0, min(img_w - 1, bbox_x))
    bbox_y = max(0, min(img_h - 1, bbox_y))
    bbox_w = max(1, min(img_w - bbox_x, bbox_w))
    bbox_h = max(1, min(img_h - bbox_y, bbox_h))

    gray_crop = deskew.gray[bbox_y : bbox_y + bbox_h, bbox_x : bbox_x + bbox_w]
    binary_crop = deskew.binary[bbox_y : bbox_y + bbox_h, bbox_x : bbox_x + bbox_w]

    # 7. Filter out faint ghost text (bleed-through from reverse side of paper)
    if np.any(binary_crop > 0):
        mean_ink_gray = float(np.mean(gray_crop[binary_crop > 0]))
        if mean_ink_gray > 125 and ink_pixel_count < int(0.15 * (row.unit_height**2)):
            return None

    intra_gaps = [g for g in cluster_intra_gaps if g > 0]
    if not intra_gaps:
        ink_threshold = max(5, int(0.10 * row.unit_height))
        min_run_width = max(2, int(0.04 * row.unit_height))
        sub_proj = np.sum(word_ink > 0, axis=0)
        sub_runs = _find_ink_runs(
            sub_proj, ink_threshold=ink_threshold, min_run_width=min_run_width
        )
        intra_gaps = [
            sub_runs[idx + 1][0] - sub_runs[idx][1]
            for idx in range(len(sub_runs) - 1)
            if sub_runs[idx + 1][0] - sub_runs[idx][1] > 0
        ]

    norm_intra = [round(g / row.unit_height, 3) for g in intra_gaps]
    return WordSegment(
        word_index=word_index,
        bbox=(bbox_x, bbox_y, bbox_w, bbox_h),
        gray_crop=gray_crop,
        binary_crop=binary_crop,
        intra_word_gaps=norm_intra,
        raw_intra_word_gaps=intra_gaps,
        core_x_span=(cluster[0].core_x1, cluster[-1].core_x2),
    )


def segment_lines_and_words(
    deskew: DeskewResult,
    expected_word_count: Optional[int] = None,
    word_gap_multiplier: float = 2.5,
    validate_script: bool = True,
    validate_guidelines: bool = True,
    target_words: Optional[Sequence[str]] = None,
    transcribe_fn: Optional[Callable[[np.ndarray, Optional[np.ndarray]], str]] = None,
) -> SegmentationResult:
    """Segment deskewed worksheet image into text lines and word crops.

    Parameters
    ----------
    deskew : DeskewResult
        Output of the guide-line detection and deskew stage.
    expected_word_count : int, optional
        Expected number of words from activity target text. If provided,
        triggers the Post-Segmentation Gate (§5.3).
    word_gap_multiplier : float, default=2.5
        Retained for API compatibility; gap classification uses bimodal worksheet thresholding.
    validate_script : bool, default=True
        Whether to enforce cursive connectivity validation (§5.4).
    validate_guidelines : bool, default=True
        Whether to enforce guideline presence and off-guidelines validation (§5.0, §5.2b).
    target_words : Sequence[str], optional
        Target prompt words (sets expected_word_count when omitted).
    transcribe_fn : Callable, optional
        Optional handwriting transcription callback for downstream reconciliation.

    Returns
    -------
    SegmentationResult
        Lines, words, bounding boxes, crops, and gap metrics.

    Raises
    ------
    PostSegmentationRejection
        If post-segmentation gate fails.
    """
    if expected_word_count is None and target_words:
        expected_word_count = len(target_words)

    img_h, img_w = deskew.binary.shape
    n_rulings = len(deskew.baseline_y)

    # §5.0 Guideline Presence Gate:
    # If no 3-line penmanship rulings were detected on the page, check whether handwriting exists.
    # If cursive handwriting was submitted on unruled or plain paper,
    # reject with QUALITY_GATE_NO_GUIDELINES.
    if validate_guidelines and n_rulings == 0:
        inner_binary = deskew.binary[
            int(0.02 * img_h) : int(0.98 * img_h),
            int(0.02 * img_w) : int(0.98 * img_w),
        ]
        ink_cleaned = cv2.morphologyEx(
            inner_binary,
            cv2.MORPH_OPEN,
            cv2.getStructuringElement(cv2.MORPH_RECT, (2, 2)),
        )
        total_ink_pixels = int(np.sum(ink_cleaned > 0))
        if total_ink_pixels >= 250:
            raise PostSegmentationRejection(
                code="QUALITY_GATE_NO_GUIDELINES",
                message=(
                    "No 3-line penmanship guidelines detected on the worksheet. "
                    "WriteWise requires standard 3-line ruled paper (topline, midline, baseline) "
                    "to evaluate letter sizing and alignment."
                ),
                detected_words=0,
                expected_words=expected_word_count or 0,
            )

    line_segments: List[LineSegment] = []
    line_proj_masks: dict[int, np.ndarray] = {}
    total_words = 0

    # Detect and mask vertical margin lines (common on notebook/worksheet pages).
    # Require the line to span well beyond a single writing line so tall ascenders
    # or vertical stems on short canvases are never mistaken for page margins.
    med_line_h = (
        float(np.median([b - t for t, b in zip(deskew.topline_y, deskew.baseline_y)]))
        if n_rulings > 0
        else 0.0
    )
    min_v_margin_len = max(120, int(img_h * 0.25), int(1.8 * med_line_h))
    v_margin_mask = np.zeros((img_h, img_w), dtype=np.uint8)
    v_lines = cv2.HoughLinesP(
        deskew.binary,
        rho=1,
        theta=np.pi / 180,
        threshold=max(30, int(img_h * 0.10)),
        minLineLength=min_v_margin_len,
        maxLineGap=max(15, int(img_h * 0.05)),
    )
    if v_lines is not None:
        for line in v_lines:
            x1, y1, x2, y2 = line.flatten()
            angle = abs(np.degrees(np.arctan2(y2 - y1, x2 - x1)))
            if 75 <= angle <= 105:
                mean_x = (x1 + x2) / 2
                # Standard margin lines are near the left (or right) edges of the paper
                if mean_x < 0.35 * img_w or mean_x > 0.65 * img_w:
                    line_th = max(5, int(img_w * 0.022))
                    cv2.line(v_margin_mask, (x1, y1), (x2, y2), 255, thickness=line_th)
        if np.any(v_margin_mask):
            dilate_w = max(3, int(img_w * 0.010))
            v_margin_mask = cv2.dilate(
                v_margin_mask, cv2.getStructuringElement(cv2.MORPH_RECT, (dilate_w, 1))
            )

    has_color = deskew.color is not None and deskew.color.shape[:2] == deskew.binary.shape[:2]

    # Pass 1: Clean each line's projection mask, extract core-zone component groups,
    # and pool normalized inter-group core gaps across the entire worksheet.
    row_states: List[_RowState] = []
    all_worksheet_norm_gaps: List[float] = []

    for i in range(n_rulings):
        top_y = deskew.topline_y[i]
        mid_y = deskew.midline_y[i]
        base_y = deskew.baseline_y[i]

        unit_height = max(1.0, float(base_y - mid_y))
        line_height = max(1, base_y - top_y)

        # §5.1: Row band calculation with ascender/descender margin
        ascender_pad = int(0.40 * line_height)
        descender_pad = int(max(0.60 * line_height, 0.85 * unit_height))

        band_top = max(0, top_y - ascender_pad)
        band_bottom = min(img_h, base_y + descender_pad)

        # Bound by adjacent lines if present
        if i > 0:
            prev_base = deskew.baseline_y[i - 1]
            band_top = max(band_top, (prev_base + top_y) // 2)
        if i < n_rulings - 1:
            next_mid = deskew.midline_y[i + 1]
            next_top = deskew.topline_y[i + 1]
            if next_top > base_y:
                # Allow descender margin to reach toward next_mid rather than prematurely
                # truncating midway through the blank inter-ruling gap.
                max_descender_reach = min(next_mid, base_y + descender_pad)
                band_bottom = min(band_bottom, max_descender_reach)
            else:
                # Continuous paper: descenders reach into next row's upper zone up to next_mid
                band_bottom = min(band_bottom, next_mid)

        if band_bottom <= band_top:
            continue

        proj_mask = deskew.binary[band_top:band_bottom, :].copy()

        # Suppress extreme border extremities (shadows/page edges touching image margins)
        proj_mask[:, : int(0.01 * img_w)] = 0
        proj_mask[:, int(0.99 * img_w) :] = 0

        # Suppress vertical margin lines
        if np.any(v_margin_mask):
            proj_mask[v_margin_mask[band_top:band_bottom, :] > 0] = 0

        # Color-aware ruling suppression + bridge-preserving ruling strip erasure
        band_color = deskew.color[band_top:band_bottom, :] if has_color else None
        band_gray = deskew.gray[band_top:band_bottom, :]
        proj_mask = _suppress_color_rulings(proj_mask, band_color, band_gray)
        proj_mask = _erase_ruling_strip_preserving_bridges(
            proj_mask, band_top, (top_y, mid_y, base_y), unit_height
        )

        # Suppress wide, thin horizontal ruling remnants that survive row slicing,
        # without erasing tall letter bodies or cursive baseline ligatures.
        h_len = max(120, int(img_w * 0.22))
        h_lines = cv2.morphologyEx(
            proj_mask, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (h_len, 1))
        )
        if np.any(h_lines):
            max_ruling_h = max(5, int(unit_height * 0.20))
            tall_ink = cv2.morphologyEx(
                proj_mask,
                cv2.MORPH_OPEN,
                cv2.getStructuringElement(cv2.MORPH_RECT, (1, max_ruling_h)),
            )
            thin_h_lines = cv2.bitwise_and(h_lines, cv2.bitwise_not(tall_ink))
            if np.any(thin_h_lines):
                dilate_v = max(4, int(unit_height * 0.08))
                if dilate_v % 2 == 0:
                    dilate_v += 1
                h_lines_dil = cv2.dilate(
                    thin_h_lines, cv2.getStructuringElement(cv2.MORPH_RECT, (1, dilate_v))
                )
                proj_mask[h_lines_dil > 0] = 0

        # Clean small speckle noise (paper grain / shadow dust)
        k_speck = max(1, int(0.02 * unit_height))
        if k_speck >= 2:
            proj_mask = cv2.morphologyEx(
                proj_mask,
                cv2.MORPH_OPEN,
                cv2.getStructuringElement(cv2.MORPH_RECT, (k_speck, k_speck)),
            )

        # Minimum line ink: Skip empty ruling rows early
        min_line_ink = max(40, int(0.12 * (unit_height**2)))
        if np.sum(proj_mask > 0) < min_line_ink:
            row_states.append(
                _RowState(
                    line_index=i,
                    band_top=band_top,
                    band_bottom=band_bottom,
                    top_y=top_y,
                    mid_y=mid_y,
                    base_y=base_y,
                    unit_height=unit_height,
                    proj_mask=proj_mask,
                    core_groups=[],
                    cc_labels=None,
                )
            )
            continue

        core_groups, cc_labels = _extract_line_core_groups(
            proj_mask=proj_mask,
            band_top=band_top,
            top_y=top_y,
            mid_y=mid_y,
            base_y=base_y,
            unit_height=unit_height,
            img_w=img_w,
            deskew_binary=deskew.binary if i > 0 else None,
            prev_mid_y=deskew.midline_y[i - 1] if i > 0 else None,
            prev_base_y=deskew.baseline_y[i - 1] if i > 0 else None,
        )
        for k in range(len(core_groups) - 1):
            gap_px = core_groups[k + 1].core_x1 - core_groups[k].core_x2
            if gap_px > 0:
                all_worksheet_norm_gaps.append(gap_px / unit_height)

        row_states.append(
            _RowState(
                line_index=i,
                band_top=band_top,
                band_bottom=band_bottom,
                top_y=top_y,
                mid_y=mid_y,
                base_y=base_y,
                unit_height=unit_height,
                proj_mask=proj_mask,
                core_groups=core_groups,
                cc_labels=cc_labels,
            )
        )

    split_threshold_ratio = _compute_worksheet_split_threshold(all_worksheet_norm_gaps)

    # Pass 2: Group consecutive _CoreGroup items into words using split_threshold_ratio
    for row in row_states:
        if not row.core_groups or row.cc_labels is None:
            line_segments.append(
                LineSegment(
                    line_index=row.line_index,
                    row_band=(row.band_top, row.band_bottom),
                    topline_y=row.top_y,
                    midline_y=row.mid_y,
                    baseline_y=row.base_y,
                    words=[],
                    word_gaps=[],
                    raw_word_gaps=[],
                    intra_word_gaps=[],
                )
            )
            continue

        clusters: List[Tuple[List[_CoreGroup], List[int]]] = []
        cur_cluster: List[_CoreGroup] = [row.core_groups[0]]
        cur_intra_gaps: List[int] = []
        for k in range(len(row.core_groups) - 1):
            gap_px = row.core_groups[k + 1].core_x1 - row.core_groups[k].core_x2
            gap_norm = gap_px / row.unit_height
            if gap_norm < split_threshold_ratio or gap_px < 12:
                cur_cluster.append(row.core_groups[k + 1])
                if gap_px > 0:
                    cur_intra_gaps.append(gap_px)
            else:
                clusters.append((cur_cluster, cur_intra_gaps))
                cur_cluster = [row.core_groups[k + 1]]
                cur_intra_gaps = []
        clusters.append((cur_cluster, cur_intra_gaps))

        words_in_line: List[WordSegment] = []
        line_word_gaps: List[float] = []
        line_raw_word_gaps: List[int] = []
        line_all_intra_gaps: List[float] = []

        for cluster, cluster_intra_gaps in clusters:
            word_seg = _create_word_segment_from_cluster(
                cluster=cluster,
                cluster_intra_gaps=cluster_intra_gaps,
                row=row,
                deskew=deskew,
                word_index=total_words + len(words_in_line),
                img_w=img_w,
                img_h=img_h,
            )
            if word_seg is not None:
                line_all_intra_gaps.extend(word_seg.intra_word_gaps)
                words_in_line.append(word_seg)

        # Compute word-to-word gaps strictly between consecutive surviving words so
        # filtered trailing or interior artifacts never leave orphan/truncated gaps.
        for idx in range(len(words_in_line) - 1):
            raw_gap = _word_gap_px(words_in_line[idx], words_in_line[idx + 1])
            line_raw_word_gaps.append(raw_gap)
            line_word_gaps.append(round(raw_gap / row.unit_height, 3))

        line_segments.append(
            LineSegment(
                line_index=row.line_index,
                row_band=(row.band_top, row.band_bottom),
                topline_y=row.top_y,
                midline_y=row.mid_y,
                baseline_y=row.base_y,
                words=words_in_line,
                word_gaps=line_word_gaps,
                raw_word_gaps=line_raw_word_gaps,
                intra_word_gaps=line_all_intra_gaps,
            )
        )
        line_proj_masks[row.line_index] = row.proj_mask
        total_words += len(words_in_line)

    # §5.2c Over-split narrow-piece merge pass when expected_word_count indicates over-segmentation
    if expected_word_count is not None and total_words > expected_word_count:
        while total_words > expected_word_count:
            best_merge: Optional[Tuple[LineSegment, int, float]] = None
            for seg in line_segments:
                u_h = max(1.0, float(seg.baseline_y - seg.midline_y))
                for idx in range(len(seg.words) - 1):
                    w1, w2 = seg.words[idx], seg.words[idx + 1]
                    gap_px = _word_gap_px(w1, w2)
                    g_norm = gap_px / u_h
                    narrow_piece = min(w1.bbox[2], w2.bbox[2]) < (1.10 * u_h)
                    if g_norm <= 0.65 and narrow_piece:
                        score = 1.0 - g_norm
                        if best_merge is None or score > best_merge[2]:
                            best_merge = (seg, idx, score)
            if best_merge is None:
                break
            target_seg, m_idx, _ = best_merge
            u_h = max(1.0, float(target_seg.baseline_y - target_seg.midline_y))
            wl, wr = target_seg.words[m_idx], target_seg.words[m_idx + 1]
            lx, ly, lw, lh = wl.bbox
            rx, ry, rw, rh = wr.bbox
            mx1, my1 = min(lx, rx), min(ly, ry)
            mx2, my2 = max(lx + lw, rx + rw), max(ly + lh, ry + rh)
            mbw, mbh = max(1, mx2 - mx1), max(1, my2 - my1)
            absorbed = _word_gap_px(wl, wr)
            raw_intra = list(wl.raw_intra_word_gaps) + [absorbed] + list(wr.raw_intra_word_gaps)
            merged_core_span = (
                (
                    min(wl.core_x_span[0], wr.core_x_span[0]),
                    max(wl.core_x_span[1], wr.core_x_span[1]),
                )
                if wl.core_x_span is not None and wr.core_x_span is not None
                else None
            )
            merged_word = WordSegment(
                word_index=wl.word_index,
                bbox=(mx1, my1, mbw, mbh),
                gray_crop=deskew.gray[my1 : my1 + mbh, mx1 : mx1 + mbw],
                binary_crop=deskew.binary[my1 : my1 + mbh, mx1 : mx1 + mbw],
                intra_word_gaps=[round(g / u_h, 3) for g in raw_intra],
                raw_intra_word_gaps=raw_intra,
                core_x_span=merged_core_span,
            )
            target_seg.words[m_idx : m_idx + 2] = [merged_word]
            target_seg.raw_word_gaps = [
                _word_gap_px(target_seg.words[k], target_seg.words[k + 1])
                for k in range(len(target_seg.words) - 1)
            ]
            target_seg.word_gaps = [round(g / u_h, 3) for g in target_seg.raw_word_gaps]
            target_seg.intra_word_gaps = [
                ig for w_item in target_seg.words for ig in w_item.intra_word_gaps
            ]
            running_idx = 0
            for seg in line_segments:
                for w_item in seg.words:
                    w_item.word_index = running_idx
                    running_idx += 1
            total_words = running_idx

    # §5.2c Secondary tight-word split pass when expected_word_count indicates merged words
    if expected_word_count is not None and 0 < total_words < expected_word_count:
        while total_words < expected_word_count:
            all_widths = [w.bbox[2] for seg in line_segments for w in seg.words]
            if not all_widths:
                break
            median_w = float(np.median(all_widths))
            best_candidate: Optional[Tuple[LineSegment, int, int, float]] = None

            for seg in line_segments:
                pm = line_proj_masks.get(seg.line_index)
                if pm is None:
                    continue
                u_h = max(1.0, float(seg.baseline_y - seg.midline_y))
                for w_idx, w_seg in enumerate(seg.words):
                    found = _find_best_tight_split_x(
                        proj_mask=pm,
                        word=w_seg,
                        unit_height=u_h,
                        median_word_w=median_w,
                        num_total_words=total_words,
                    )
                    if found is not None:
                        split_x, score = found
                        if best_candidate is None or score > best_candidate[3]:
                            best_candidate = (seg, w_idx, split_x, score)

            if best_candidate is None:
                break

            target_seg, w_idx, split_x, _ = best_candidate
            pm = line_proj_masks[target_seg.line_index]
            u_h = max(1.0, float(target_seg.baseline_y - target_seg.midline_y))
            orig_word = target_seg.words[w_idx]
            ox, _, ow, _ = orig_word.bbox
            left_word = _make_word_from_span(
                proj_mask=pm,
                deskew=deskew,
                band_top=target_seg.row_band[0],
                band_bottom=target_seg.row_band[1],
                top_y=target_seg.topline_y,
                mid_y=target_seg.midline_y,
                base_y=target_seg.baseline_y,
                x_start=ox,
                x_end=split_x,
                word_index=orig_word.word_index,
                unit_height=u_h,
                img_w=img_w,
                img_h=img_h,
            )
            right_word = _make_word_from_span(
                proj_mask=pm,
                deskew=deskew,
                band_top=target_seg.row_band[0],
                band_bottom=target_seg.row_band[1],
                top_y=target_seg.topline_y,
                mid_y=target_seg.midline_y,
                base_y=target_seg.baseline_y,
                x_start=split_x,
                x_end=ox + ow,
                word_index=orig_word.word_index + 1,
                unit_height=u_h,
                img_w=img_w,
                img_h=img_h,
            )
            if left_word is None or right_word is None:
                break

            target_seg.words[w_idx : w_idx + 1] = [left_word, right_word]
            target_seg.raw_word_gaps = [
                _word_gap_px(target_seg.words[k], target_seg.words[k + 1])
                for k in range(len(target_seg.words) - 1)
            ]
            target_seg.word_gaps = [round(g / u_h, 3) for g in target_seg.raw_word_gaps]
            target_seg.intra_word_gaps = [
                ig for w_item in target_seg.words for ig in w_item.intra_word_gaps
            ]

            running_idx = 0
            for seg in line_segments:
                for w_item in seg.words:
                    w_item.word_index = running_idx
                    running_idx += 1
            total_words = running_idx

    # §5.2b Off-guidelines placement check:
    # If guidelines exist but insufficient words were found inside them, check whether handwriting
    # ink was placed outside the ruling bands (e.g. in margins, headers, or blank white space).
    if validate_guidelines and n_rulings > 0:
        min_expected = (
            math.ceil(expected_word_count * 0.5)
            if (expected_word_count and expected_word_count > 0)
            else 1
        )
        if total_words < min_expected:
            bands_mask = np.zeros((img_h, img_w), dtype=np.uint8)
            for seg in line_segments:
                b_top, b_bottom = seg.row_band
                bands_mask[b_top:b_bottom, :] = 255

            inner_mask = np.zeros((img_h, img_w), dtype=np.uint8)
            inner_mask[
                int(0.02 * img_h) : int(0.98 * img_h),
                int(0.02 * img_w) : int(0.98 * img_w),
            ] = 255

            cleaned_binary = cv2.morphologyEx(
                deskew.binary,
                cv2.MORPH_OPEN,
                cv2.getStructuringElement(cv2.MORPH_RECT, (2, 2)),
            )

            # Suppress ruling line horizontal remnants so printed lines don't inflate outside ink
            h_len = max(35, int(img_w * 0.05))
            h_rulings = cv2.morphologyEx(
                cleaned_binary,
                cv2.MORPH_OPEN,
                cv2.getStructuringElement(cv2.MORPH_RECT, (h_len, 1)),
            )
            stroke_only = cleaned_binary.copy()
            if np.any(h_rulings):
                stroke_only[h_rulings > 0] = 0

            outside_ink = int(np.sum((stroke_only > 0) & (inner_mask > 0) & (bands_mask == 0)))
            inside_ink = int(np.sum((stroke_only > 0) & (inner_mask > 0) & (bands_mask > 0)))
            total_stroke_ink = outside_ink + inside_ink

            if (
                outside_ink >= 400
                and total_stroke_ink > 0
                and (outside_ink / total_stroke_ink >= 0.65)
            ):
                raise PostSegmentationRejection(
                    code="QUALITY_GATE_OFF_GUIDELINES",
                    message=(
                        "Handwriting was detected outside the 3-line guidelines. "
                        "Please write inside the ruled penmanship lines."
                    ),
                    detected_words=total_words,
                    expected_words=expected_word_count or 0,
                )

    # §5.3: Post-segmentation gate check
    if expected_word_count is not None:
        validate_segmentation(
            detected_words=total_words,
            expected_words=expected_word_count,
        )

    # §5.4: Post-segmentation script check (print vs. cursive)
    if validate_script and total_words > 0:
        all_guidelines = (
            deskew.topline_y + deskew.midline_y + deskew.baseline_y if deskew is not None else None
        )
        validate_cursive_script(
            lines=line_segments,
            detected_words=total_words,
            expected_words=expected_word_count,
            all_guideline_ys=all_guidelines,
        )

    return SegmentationResult(
        lines=line_segments,
        total_word_count=total_words,
    )
