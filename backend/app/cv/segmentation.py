"""CV Pipeline §5: Segmentation — Line segmentation, Word segmentation, and Post-Segmentation Gate.

- §5.1 Line Segmentation: Row bands derived from deskewed guide lines (topline to baseline).
- §5.2 Word Segmentation: Column-gap projection profile per line with dynamic
  median-gap thresholding.
- §5.3 Post-Segmentation Gate: Compares detected word count against activity expected word count.
"""

import math
from dataclasses import dataclass, field
from typing import List, Optional, Sequence, Tuple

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


@dataclass
class WordSegment:
    """A single segmented word and its crops."""

    word_index: int
    bbox: Tuple[int, int, int, int]  # (x, y, w, h) in deskewed image coordinates
    gray_crop: np.ndarray  # Grayscale crop for CNN inference (§7)
    binary_crop: np.ndarray  # Binarized crop for feature extraction (§6)
    intra_word_gaps: List[float] = field(default_factory=list)  # Normalized to guideline unit
    raw_intra_word_gaps: List[int] = field(default_factory=list)  # Pixel widths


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

    return WordSegment(
        word_index=word_index,
        bbox=(bbox_x, bbox_y, bbox_w, bbox_h),
        gray_crop=gray_crop,
        binary_crop=binary_crop,
        intra_word_gaps=norm_intra,
        raw_intra_word_gaps=raw_intra,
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


def segment_lines_and_words(
    deskew: DeskewResult,
    expected_word_count: Optional[int] = None,
    word_gap_multiplier: float = 2.5,
    validate_script: bool = True,
    validate_guidelines: bool = True,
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
        Multiplier on median column-gap width to differentiate word boundaries
        from intra-word (letter) gaps (§5.2).
    validate_script : bool, default=True
        Whether to enforce cursive connectivity validation (§5.4).
    validate_guidelines : bool, default=True
        Whether to enforce guideline presence and off-guidelines validation (§5.0, §5.2b).

    Returns
    -------
    SegmentationResult
        Lines, words, bounding boxes, crops, and gap metrics.

    Raises
    ------
    PostSegmentationRejection
        If post-segmentation gate fails.
    """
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

    # Detect and mask vertical margin lines (common on notebook/worksheet pages)
    v_margin_mask = np.zeros((img_h, img_w), dtype=np.uint8)
    v_lines = cv2.HoughLinesP(
        deskew.binary,
        rho=1,
        theta=np.pi / 180,
        threshold=max(30, int(img_h * 0.10)),
        minLineLength=max(50, int(img_h * 0.15)),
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

        band_binary = deskew.binary[band_top:band_bottom, :].copy()
        band_height = band_bottom - band_top

        # §5.2: Create a projection mask by ignoring the continuous horizontal guide line rows
        proj_mask = band_binary.copy()

        # Suppress extreme border extremities (shadows/page edges touching image margins)
        proj_mask[:, : int(0.01 * img_w)] = 0
        proj_mask[:, int(0.99 * img_w) :] = 0

        # Suppress vertical margin lines
        if np.any(v_margin_mask):
            proj_mask[v_margin_mask[band_top:band_bottom, :] > 0] = 0

        line_mask_half = max(3, int(0.06 * unit_height))
        for gy in (top_y, mid_y, base_y):
            rel_y = gy - band_top
            y_min_line = max(0, rel_y - line_mask_half)
            y_max_line = min(proj_mask.shape[0], rel_y + line_mask_half + 1)
            if y_min_line < proj_mask.shape[0] and y_max_line > 0:
                proj_mask[y_min_line:y_max_line, :] = 0

        # Suppress wide, thin horizontal ruling remnants that survive row slicing,
        # without erasing tall letter bodies or wide strokes.
        h_len = max(35, int(unit_height * 0.65))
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
            line_segments.append(
                LineSegment(
                    line_index=i,
                    row_band=(band_top, band_bottom),
                    topline_y=top_y,
                    midline_y=mid_y,
                    baseline_y=base_y,
                    words=[],
                    word_gaps=[],
                    raw_word_gaps=[],
                    intra_word_gaps=[],
                )
            )
            continue

        # Vertical ink projection across columns
        proj = np.sum(proj_mask > 0, axis=0)

        ink_threshold = max(3, int(0.05 * unit_height))
        min_run_width = max(2, int(0.04 * unit_height))
        ink_runs = _find_ink_runs(proj, ink_threshold=ink_threshold, min_run_width=min_run_width)

        if not ink_runs:
            line_segments.append(
                LineSegment(
                    line_index=i,
                    row_band=(band_top, band_bottom),
                    topline_y=top_y,
                    midline_y=mid_y,
                    baseline_y=base_y,
                    words=[],
                    word_gaps=[],
                    raw_word_gaps=[],
                    intra_word_gaps=[],
                )
            )
            continue

        # Extract gaps between consecutive ink runs
        gaps: List[Tuple[int, int, int]] = []  # (gap_start, gap_end, width)
        for idx in range(len(ink_runs) - 1):
            g_start = ink_runs[idx][1]
            g_end = ink_runs[idx + 1][0]
            g_width = g_end - g_start
            gaps.append((g_start, g_end, g_width))

        # Classify gaps into word boundaries vs intra-word gaps (§5.2)
        word_boundaries: List[int] = []
        # In cursive penmanship, word gaps are at least ~0.70x guideline unit height,
        # whereas intra-word letter connectors and ligatures are <= 0.55x.
        min_word_gap = max(35.0, 0.70 * unit_height)
        if gaps:
            gap_widths = [g[2] for g in gaps]
            # Exclude tiny noise fissures (< 0.08 * unit_height) when
            # computing median intra-word gap
            min_fissure = max(4, int(0.08 * unit_height))
            non_fissure_gaps = [w for w in gap_widths if w >= min_fissure]

            # Intra-word reference gap (gaps smaller than the minimum word gap)
            intra_candidates = [w for w in non_fissure_gaps if w < min_word_gap]
            if intra_candidates:
                baseline_intra_gap = float(np.median(intra_candidates))
                split_threshold = max(word_gap_multiplier * baseline_intra_gap, min_word_gap)
            else:
                # When no small intra-word gaps exist (e.g. cursive words with continuous
                # ligatures), any gap that meets or exceeds min_word_gap is a word boundary.
                split_threshold = min_word_gap

            # Candidate word boundaries must exceed both split_threshold and min_word_gap
            candidate_indices = [
                g_idx for g_idx, g_width in enumerate(gap_widths) if g_width >= split_threshold
            ]

            # If expected_word_count is known and this is a single active line,
            # constrain to at most expected_word_count - 1 widest boundaries
            if expected_word_count and expected_word_count > 1 and n_rulings == 1:
                max_boundaries = expected_word_count - 1
                if len(candidate_indices) > max_boundaries:
                    sorted_by_width = sorted(
                        candidate_indices, key=lambda idx: gap_widths[idx], reverse=True
                    )
                    candidate_indices = sorted(sorted_by_width[:max_boundaries])

            word_boundaries = candidate_indices

        # Group ink runs into words
        words_in_line: List[WordSegment] = []
        line_word_gaps: List[float] = []
        line_raw_word_gaps: List[int] = []
        line_all_intra_gaps: List[float] = []

        current_word_runs = [ink_runs[0]]
        current_word_intra_gaps: List[int] = []

        def _create_word_segment(
            runs: List[Tuple[int, int]], intra_gaps: List[int]
        ) -> Optional[WordSegment]:
            word_x1 = runs[0][0]
            word_x2 = runs[-1][1]

            # Find tight ink bounding box using proj_mask ink
            word_ink = proj_mask[:, word_x1:word_x2]
            ys, xs = np.where(word_ink > 0)
            if len(xs) > 0:
                bbox_x = int(word_x1 + np.min(xs))
                bbox_y = int(band_top + np.min(ys))
                bbox_w = int(np.max(xs) - np.min(xs) + 1)
                bbox_h = int(np.max(ys) - np.min(ys) + 1)
                ink_pixel_count = len(xs)
            else:
                bbox_x = int(word_x1)
                bbox_y = int(band_top)
                bbox_w = int(word_x2 - word_x1)
                bbox_h = int(band_bottom - band_top)
                ink_pixel_count = 0

            # 1. Filter out full-width line artifacts (uncut ruling remnants or borders)
            if bbox_w > int(img_w * 0.85) or (bbox_w / max(1, bbox_h) > 12.0):
                return None

            # 2. Filter out straight vertical margins, preserving tall cursive letters.
            # Aspect ratio alone also matches letters with ascenders and descenders (e.g. f).
            if (bbox_h / max(1, bbox_w) > 3.0) and (bbox_h > int(0.65 * band_height)):
                row_counts = np.bincount(ys)
                ink_rows = np.flatnonzero(row_counts)
                row_centers = np.bincount(ys, weights=xs)[ink_rows] / row_counts[ink_rows]
                # Remove linear tilt: a margin remains straight even in an angled photo.
                straight_centers = np.polyval(np.polyfit(ink_rows, row_centers, 1), ink_rows)
                curvature = float(np.sqrt(np.mean((row_centers - straight_centers) ** 2)))
                if curvature < max(2.0, 0.04 * unit_height):
                    return None

            # 3. Filter out low-density noise clouds across blank lines
            density = ink_pixel_count / max(1, bbox_w * bbox_h)
            if bbox_w > int(0.5 * unit_height) and density < 0.08:
                return None

            # 4. Filter out tiny dust / noise specks
            min_w = max(10, int(0.12 * unit_height))
            min_h = max(8, int(0.10 * unit_height))
            min_area = max(20, int(0.06 * (unit_height**2)))
            if bbox_w < min_w or bbox_h < min_h or ink_pixel_count < min_area:
                return None

            # 5. Filter out outer image border noise (shadows/table edges touching extremities)
            if bbox_y < int(0.015 * img_h) or (bbox_y + bbox_h) > int(0.985 * img_h):
                return None
            if bbox_x < int(0.01 * img_w) or (bbox_x + bbox_w) > int(0.99 * img_w):
                return None

            # 6. Candidate must intersect the ruling line's core zone.
            # Every valid cursive word has letter bodies resting in the core zone.
            # Stray ascenders or descender tails lack body ink in this line's core zone.
            core_y1 = max(0, mid_y - band_top - int(0.05 * unit_height))
            core_y2 = min(proj_mask.shape[0], base_y - band_top + int(0.05 * unit_height))
            if core_y2 > core_y1:
                core_ink = np.sum(word_ink[core_y1:core_y2, :] > 0)
                if core_ink < max(12, int(0.03 * (unit_height**2))):
                    return None

            # 6b. Reject descender tails or upper-zone overhangs entering from above midline
            # without substantive body ink reaching the lower core zone of this ruling line.
            upper_y1 = max(0, top_y - band_top - int(0.05 * unit_height))
            upper_y2 = max(upper_y1, mid_y - band_top - int(0.05 * unit_height))
            lower_y1 = max(0, mid_y - band_top + int(0.35 * unit_height))
            lower_y2 = min(proj_mask.shape[0], base_y - band_top + int(0.10 * unit_height))
            if upper_y2 > upper_y1 and lower_y2 > lower_y1:
                upper_ink = int(np.sum(word_ink[upper_y1:upper_y2, :] > 0))
                lower_core_ink = int(np.sum(word_ink[lower_y1:lower_y2, :] > 0))
                min_upper_ink = max(12, int(0.03 * (unit_height**2)))
                min_lower_ink = max(8, int(0.015 * (unit_height**2)))
                if upper_ink >= min_upper_ink and (
                    lower_core_ink < min_lower_ink or lower_core_ink < 0.15 * upper_ink
                ):
                    return None

            # 6c. Reject deep descenders physically connected across prev_base_y to row i-1
            if i > 0 and _is_descender_bleed_from_above(
                deskew_binary=deskew.binary,
                bbox_x=bbox_x,
                bbox_y=bbox_y,
                bbox_w=bbox_w,
                bbox_h=bbox_h,
                prev_mid_y=deskew.midline_y[i - 1],
                prev_base_y=deskew.baseline_y[i - 1],
                curr_top_y=top_y,
                curr_mid_y=mid_y,
                curr_base_y=base_y,
                unit_height=unit_height,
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
                if mean_ink_gray > 125 and ink_pixel_count < int(0.15 * (unit_height**2)):
                    return None

            norm_intra = [round(g / unit_height, 3) for g in intra_gaps]
            return WordSegment(
                word_index=total_words + len(words_in_line),
                bbox=(bbox_x, bbox_y, bbox_w, bbox_h),
                gray_crop=gray_crop,
                binary_crop=binary_crop,
                intra_word_gaps=norm_intra,
                raw_intra_word_gaps=intra_gaps,
            )

        for g_idx, (g_start, g_end, g_width) in enumerate(gaps):
            if g_idx in word_boundaries:
                # Finish current word
                word_seg = _create_word_segment(current_word_runs, current_word_intra_gaps)
                if word_seg is not None:
                    line_all_intra_gaps.extend(word_seg.intra_word_gaps)
                    words_in_line.append(word_seg)

                # Start next word
                current_word_runs = [ink_runs[g_idx + 1]]
                current_word_intra_gaps = []
            else:
                current_word_runs.append(ink_runs[g_idx + 1])
                current_word_intra_gaps.append(g_width)

        # Add the final word in the line
        if current_word_runs:
            word_seg = _create_word_segment(current_word_runs, current_word_intra_gaps)
            if word_seg is not None:
                line_all_intra_gaps.extend(word_seg.intra_word_gaps)
                words_in_line.append(word_seg)

        # Compute word-to-word gaps strictly between consecutive surviving words so
        # filtered trailing or interior artifacts never leave orphan/truncated gaps.
        for idx in range(len(words_in_line) - 1):
            w1_bbox = words_in_line[idx].bbox
            w2_bbox = words_in_line[idx + 1].bbox
            raw_gap = max(0, w2_bbox[0] - (w1_bbox[0] + w1_bbox[2]))
            line_raw_word_gaps.append(raw_gap)
            line_word_gaps.append(round(raw_gap / unit_height, 3))

        line_segments.append(
            LineSegment(
                line_index=i,
                row_band=(band_top, band_bottom),
                topline_y=top_y,
                midline_y=mid_y,
                baseline_y=base_y,
                words=words_in_line,
                word_gaps=line_word_gaps,
                raw_word_gaps=line_raw_word_gaps,
                intra_word_gaps=line_all_intra_gaps,
            )
        )
        line_proj_masks[i] = proj_mask
        total_words += len(words_in_line)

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
                max(
                    0,
                    target_seg.words[k + 1].bbox[0]
                    - (target_seg.words[k].bbox[0] + target_seg.words[k].bbox[2]),
                )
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
