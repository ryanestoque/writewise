"""Unit tests for target-aware bidirectional word reconciliation (CV_PIPELINE §5.2c)."""

import cv2
import numpy as np
import pytest

from app.cv.guide_lines import DeskewResult
from app.cv.segmentation import PostSegmentationRejection, segment_lines_and_words


def _draw_word(
    binary: np.ndarray, x1: int, x2: int, mid_y: int, base_y: int, step: int = 20
) -> None:
    for x in range(x1, max(x1 + 1, x2 - 8), step):
        cv2.rectangle(binary, (x, mid_y + 8), (min(x2, x + 12), base_y - 4), 255, thickness=-1)
    cv2.line(binary, (x1, base_y - 10), (x2, base_y - 10), 255, thickness=4)


def test_pass_a_merges_detached_capital_on_multiline_worksheet():
    """Detached capital 'T' + 'he' on line 1 merges back to 'The' on a multi-line worksheet."""
    h, w = 900, 1400
    binary = np.zeros((h, w), dtype=np.uint8)

    # Line 0 (unit_h = 80): top=100, mid=180, base=260 -> "The" (split as 'T' + 'he') + "fox"
    # Detached 'T': x=100..145 (45px < 1.1*80), gap=44px (0.55*unit_h), 'he': x=189..300
    _draw_word(binary, 100, 145, 180, 260)
    _draw_word(binary, 189, 300, 180, 260)
    # Normal space (~110px) then 'fox'
    _draw_word(binary, 410, 560, 180, 260)

    # Line 1 (unit_h = 80): top=380, mid=460, base=540 -> "jumps" + "high"
    _draw_word(binary, 100, 340, 460, 540)
    _draw_word(binary, 450, 660, 460, 540)

    deskew = DeskewResult(
        gray=255 - binary,
        denoised=255 - binary,
        binary=binary,
        topline_y=[100, 380],
        midline_y=[180, 460],
        baseline_y=[260, 540],
    )

    result = segment_lines_and_words(
        deskew,
        target_words=["The", "fox", "jumps", "high"],
        validate_script=False,
    )
    assert result.total_word_count == 4
    assert len(result.lines[0].words) == 2
    assert len(result.lines[1].words) == 2
    # Merged 'The' spans x=100..300
    assert result.lines[0].words[0].bbox[0] <= 105
    assert result.lines[0].words[0].bbox[0] + result.lines[0].words[0].bbox[2] >= 295


def test_pass_b_splits_merged_short_words_not_wide_single_word():
    """On 'I am happy', merged 'I'+'am' splits instead of splitting the wide word 'happy'."""
    h, w = 600, 1600
    top_y, mid_y, base_y = 140, 240, 340  # unit_height = 100
    binary = np.zeros((h, w), dtype=np.uint8)

    # Merged "I am": 'I' at x=120..165 (45px), tight 22px gap, 'am' at x=187..365 (178px)
    _draw_word(binary, 120, 165, mid_y, base_y)
    _draw_word(binary, 187, 365, mid_y, base_y)

    # Single wide word "happy": x=490..870 (380px, solid continuous strokes, no valley)
    _draw_word(binary, 490, 870, mid_y, base_y, step=18)

    deskew = DeskewResult(
        gray=255 - binary,
        denoised=255 - binary,
        binary=binary,
        topline_y=[top_y],
        midline_y=[mid_y],
        baseline_y=[base_y],
    )

    result = segment_lines_and_words(
        deskew,
        target_words=["I", "am", "happy"],
        validate_script=False,
    )
    assert result.total_word_count == 3
    w0, w1, w2 = result.lines[0].words
    assert w0.bbox[2] < 80
    assert 130 <= w1.bbox[2] <= 220
    assert w2.bbox[2] >= 350


def test_anti_force_fit_rejects_incomplete_worksheet_without_valleys():
    """2 solid words written for a 5-word prompt must still raise SEGMENTATION_COUNT_MISMATCH."""
    h, w = 600, 1600
    top_y, mid_y, base_y = 140, 240, 340  # unit_height = 100
    binary = np.zeros((h, w), dtype=np.uint8)

    # Only 2 solid continuous words (no internal valleys)
    _draw_word(binary, 120, 360, mid_y, base_y, step=14)
    _draw_word(binary, 500, 740, mid_y, base_y, step=14)

    deskew = DeskewResult(
        gray=255 - binary,
        denoised=255 - binary,
        binary=binary,
        topline_y=[top_y],
        midline_y=[mid_y],
        baseline_y=[base_y],
    )

    with pytest.raises(PostSegmentationRejection) as exc_info:
        segment_lines_and_words(
            deskew,
            target_words=["the", "quick", "brown", "fox", "jumps"],
            validate_script=False,
        )
    assert exc_info.value.code == "SEGMENTATION_COUNT_MISMATCH"
    assert exc_info.value.detected_words == 2


def test_anti_force_fit_rejects_extra_clearly_separated_words():
    """8 well-spaced words for a 4-word prompt must not be force-merged; must reject."""
    h, w = 900, 1800
    binary = np.zeros((h, w), dtype=np.uint8)

    # 4 well-spaced words on line 0, 4 well-spaced words on line 1 (gap=130px > 0.85*80)
    for row_mid, row_base in ((180, 260), (460, 540)):
        for k in range(4):
            sx = 100 + k * 330
            _draw_word(binary, sx, sx + 200, row_mid, row_base)

    deskew = DeskewResult(
        gray=255 - binary,
        denoised=255 - binary,
        binary=binary,
        topline_y=[100, 380],
        midline_y=[180, 460],
        baseline_y=[260, 540],
    )

    with pytest.raises(PostSegmentationRejection) as exc_info:
        segment_lines_and_words(
            deskew,
            target_words=["the", "quick", "brown", "fox"],
            validate_script=False,
        )
    assert exc_info.value.code == "SEGMENTATION_COUNT_MISMATCH"
    assert exc_info.value.detected_words == 8


def test_pass_a_never_merges_words_across_lines():
    """Narrow words on row 0 and row 1 must never be merged across lines even when count is over."""
    h, w = 900, 1400
    binary = np.zeros((h, w), dtype=np.uint8)

    # Row 0 (unit_h = 80): narrow fragment x=100..155
    _draw_word(binary, 100, 155, 180, 260)
    # Row 1 (unit_h = 80): narrow fragment immediately adjacent in x at x=165..225
    _draw_word(binary, 165, 225, 460, 540)

    deskew = DeskewResult(
        gray=255 - binary,
        denoised=255 - binary,
        binary=binary,
        topline_y=[100, 380],
        midline_y=[180, 460],
        baseline_y=[260, 540],
    )

    with pytest.raises(PostSegmentationRejection) as exc_info:
        segment_lines_and_words(
            deskew,
            target_words=["The"],
            validate_script=False,
        )
    assert exc_info.value.code == "SEGMENTATION_COUNT_MISMATCH"
    assert exc_info.value.detected_words == 2


def test_pass_b_splits_low_ink_ligature_valley_without_zero_gap():
    """Two short words connected by a thin ligature bridge split at the low-ink valley."""
    h, w = 600, 1400
    top_y, mid_y, base_y = 140, 240, 340  # unit_height = 100
    binary = np.zeros((h, w), dtype=np.uint8)

    # Word 1 ('an') x=120..260 and Word 2 ('ox') x=280..420 with solid internal stems (step=14)
    # joined across x=260..280 by a 6px-thick ligature bridge (7px tall > ink_threshold=5).
    _draw_word(binary, 120, 260, mid_y, base_y, step=14)
    _draw_word(binary, 280, 420, mid_y, base_y, step=14)
    cv2.line(binary, (256, base_y - 12), (284, base_y - 12), 255, thickness=6)

    # Normal separate word ('cat') x=560..760
    _draw_word(binary, 560, 760, mid_y, base_y, step=14)

    deskew = DeskewResult(
        gray=255 - binary,
        denoised=255 - binary,
        binary=binary,
        topline_y=[top_y],
        midline_y=[mid_y],
        baseline_y=[base_y],
    )

    result = segment_lines_and_words(
        deskew,
        target_words=["an", "ox", "cat"],
        validate_script=False,
    )
    assert result.total_word_count == 3
    w0, w1, w2 = result.lines[0].words
    assert 125 <= w0.bbox[2] <= 165
    assert 125 <= w1.bbox[2] <= 165
    assert w2.bbox[2] >= 180


def test_pass_a_tight_spacing_merges_detached_capital_without_merging_tight_words():
    """With tight ~0.48*unit_h word spacing, detached 'T'+'he' merges while word spaces hold."""
    h, w = 600, 1600
    top_y, mid_y, base_y = 140, 240, 340  # unit_height = 100
    binary = np.zeros((h, w), dtype=np.uint8)

    # Detached 'T' (x=100..145) + 45px core gap + 'he' (x=195..310) -> merged 'The' (~210px)
    _draw_word(binary, 100, 145, mid_y, base_y)
    _draw_word(binary, 195, 310, mid_y, base_y)
    # Remaining words separated by tight ~48px (0.48 * unit_height) core gaps
    _draw_word(binary, 363, 563, mid_y, base_y)
    _draw_word(binary, 616, 816, mid_y, base_y)
    _draw_word(binary, 869, 1069, mid_y, base_y)

    deskew = DeskewResult(
        gray=255 - binary,
        denoised=255 - binary,
        binary=binary,
        topline_y=[top_y],
        midline_y=[mid_y],
        baseline_y=[base_y],
    )

    result = segment_lines_and_words(
        deskew,
        target_words=["The", "cat", "ran", "far"],
        validate_script=False,
    )
    assert result.total_word_count == 4
    assert len(result.lines[0].words) == 4
    w0 = result.lines[0].words[0]
    assert w0.bbox[0] <= 105
    assert w0.bbox[0] + w0.bbox[2] >= 305


def test_pass_c_htr_tiebreaker_accepts_borderline_merge_when_similarity_improves():
    """When geometric passes still leave N = M + 1, Pass C accepts a merge if HTR confirms it."""
    h, w = 600, 1400
    top_y, mid_y, base_y = 140, 220, 300  # unit_height = 80
    binary = np.zeros((h, w), dtype=np.uint8)

    # 'sun' + 'shine' separated by 76px (0.95 * unit_h) -> outside Pass A's 0.85*unit_h ceiling
    # followed by 'bright' separated by 160px (2.0 * unit_h)
    _draw_word(binary, 100, 240, mid_y, base_y)
    _draw_word(binary, 316, 470, mid_y, base_y)
    _draw_word(binary, 630, 810, mid_y, base_y)

    deskew = DeskewResult(
        gray=255 - binary,
        denoised=255 - binary,
        binary=binary,
        topline_y=[top_y],
        midline_y=[mid_y],
        baseline_y=[base_y],
    )

    transcribe_calls = 0

    def fake_transcribe(gray_crop: np.ndarray, _mask: np.ndarray | None) -> str:
        nonlocal transcribe_calls
        transcribe_calls += 1
        cw = gray_crop.shape[1]
        if cw >= 320:
            return "sunshine"
        if cw <= 145:
            return "sun"
        if cw <= 165:
            return "shine"
        return "bright"

    result = segment_lines_and_words(
        deskew,
        target_words=["sunshine", "bright"],
        validate_script=False,
        transcribe_fn=fake_transcribe,
    )
    assert transcribe_calls > 0
    assert result.total_word_count == 2


def test_pass_c_does_not_merge_when_similarity_improvement_below_threshold():
    """Pass C must not merge when similarity improvement is below 0.10."""
    h, w = 600, 1400
    top_y, mid_y, base_y = 140, 220, 300  # unit_height = 80
    binary = np.zeros((h, w), dtype=np.uint8)

    # Gap 76px (0.95 * unit_h) between first two crops, 160px before third
    _draw_word(binary, 100, 240, mid_y, base_y)
    _draw_word(binary, 316, 470, mid_y, base_y)
    _draw_word(binary, 630, 810, mid_y, base_y)

    deskew = DeskewResult(
        gray=255 - binary,
        denoised=255 - binary,
        binary=binary,
        topline_y=[top_y],
        midline_y=[mid_y],
        baseline_y=[base_y],
    )

    transcribe_calls = 0

    def fake_transcribe(gray_crop: np.ndarray, _mask: np.ndarray | None) -> str:
        nonlocal transcribe_calls
        transcribe_calls += 1
        cw = gray_crop.shape[1]
        if cw >= 320:
            return "sunshine"  # merged sim = (1.0 + 1.0)/2 = 1.0
        if cw <= 145:
            return "sun"
        if cw <= 165:
            return "sunshin"  # base sim = (0.875 + 1.0)/2 = 0.9375 -> delta = 0.0625 < 0.10
        return "bright"

    result = segment_lines_and_words(
        deskew,
        target_words=["sunshine", "bright"],
        validate_script=False,
        transcribe_fn=fake_transcribe,
    )
    assert transcribe_calls > 0
    assert result.total_word_count == 3


def test_pass_c_populates_detected_text_when_mismatch_still_rejects():
    """If Pass C cannot improve similarity, PostSegmentationRejection carries detected_text."""
    h, w = 600, 1400
    top_y, mid_y, base_y = 140, 220, 300  # unit_height = 80
    binary = np.zeros((h, w), dtype=np.uint8)

    _draw_word(binary, 100, 260, mid_y, base_y)
    _draw_word(binary, 400, 560, mid_y, base_y)
    _draw_word(binary, 700, 860, mid_y, base_y)

    deskew = DeskewResult(
        gray=255 - binary,
        denoised=255 - binary,
        binary=binary,
        topline_y=[top_y],
        midline_y=[mid_y],
        baseline_y=[base_y],
    )

    calls = iter(["apple", "banana", "cherry", "apple", "banana", "cherry"])

    def fake_transcribe(_gray: np.ndarray, _mask: np.ndarray | None) -> str:
        return next(calls, "other")

    with pytest.raises(PostSegmentationRejection) as exc_info:
        segment_lines_and_words(
            deskew,
            target_words=["sunshine"],
            validate_script=False,
            transcribe_fn=fake_transcribe,
        )
    assert exc_info.value.code == "SEGMENTATION_COUNT_MISMATCH"
    assert exc_info.value.detected_text is not None
    assert "apple" in exc_info.value.detected_text


def test_pass_c_htr_tiebreaker_accepts_borderline_split_when_similarity_improves():
    """When Pass B leaves N = M - 1 on ambiguous widths, Pass C splits using HTR + priors."""
    h, w = 600, 1400
    top_y, mid_y, base_y = 140, 220, 300  # unit_height = 80
    binary = np.zeros((h, w), dtype=np.uint8)

    # Crop 0 ('a'): solid continuous 120px (x=100..220, no valley)
    _draw_word(binary, 100, 220, mid_y, base_y, step=14)
    # Crop 1 ('sun' + 'shine'): 175px total (x=400..575) joined by a thin 10px ligature bridge
    # across x=470..480 so Pass 2 keeps it as 1 crop. With target_words=["a", "sun", "shine"],
    # width-only alignment maps Crop 0 -> merged("a","sun") and Crop 1 -> "shine", so Pass B
    # cannot split Crop 0 (solid) and never targets Crop 1. Pass C rescues via HTR + priors.
    _draw_word(binary, 400, 470, mid_y, base_y, step=14)
    _draw_word(binary, 480, 575, mid_y, base_y, step=14)
    cv2.line(binary, (466, base_y - 12), (484, base_y - 12), 255, thickness=4)

    deskew = DeskewResult(
        gray=255 - binary,
        denoised=255 - binary,
        binary=binary,
        topline_y=[top_y],
        midline_y=[mid_y],
        baseline_y=[base_y],
    )

    transcribe_calls = 0

    def fake_transcribe(gray_crop: np.ndarray, _mask: np.ndarray | None) -> str:
        nonlocal transcribe_calls
        transcribe_calls += 1
        cw = gray_crop.shape[1]
        if cw <= 80:
            return "sun"
        if cw <= 108:
            return "shine"
        if cw <= 135:
            return "a"
        return "sunshine"

    result = segment_lines_and_words(
        deskew,
        target_words=["a", "sun", "shine"],
        validate_script=False,
        transcribe_fn=fake_transcribe,
    )
    assert transcribe_calls > 0
    assert result.total_word_count == 3


def test_pass_c_ignores_empty_transcriptions():
    """Empty HTR transcriptions must not fall back to width alignment or trigger merges."""
    h, w = 600, 1400
    top_y, mid_y, base_y = 140, 220, 300  # unit_height = 80
    binary = np.zeros((h, w), dtype=np.uint8)

    # Borderline 76px gap (0.95 * unit_h) between first two crops, 160px before third
    _draw_word(binary, 100, 240, mid_y, base_y)
    _draw_word(binary, 316, 470, mid_y, base_y)
    _draw_word(binary, 630, 810, mid_y, base_y)

    deskew = DeskewResult(
        gray=255 - binary,
        denoised=255 - binary,
        binary=binary,
        topline_y=[top_y],
        midline_y=[mid_y],
        baseline_y=[base_y],
    )

    transcribe_calls = 0

    def empty_transcribe(_gray: np.ndarray, _mask: np.ndarray | None) -> str:
        nonlocal transcribe_calls
        transcribe_calls += 1
        return ""

    result = segment_lines_and_words(
        deskew,
        target_words=["sunshine", "bright"],
        validate_script=False,
        transcribe_fn=empty_transcribe,
    )
    assert transcribe_calls > 0
    assert result.total_word_count == 3
