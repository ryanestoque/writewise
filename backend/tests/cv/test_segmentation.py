"""Tests for CV Pipeline §5: Line & Word Segmentation and Post-Segmentation Gate."""

import pytest

from app.cv.guide_lines import detect_and_deskew
from app.cv.preprocessing import preprocess
from app.cv.segmentation import (
    PostSegmentationRejection,
    segment_lines_and_words,
    validate_segmentation,
)
from tests.synthetic import (
    make_printed_worksheet,
    make_segmented_worksheet,
)


def test_segment_lines_and_words_structure():
    """Verify clean line bands, word counts, and bounding box extraction."""
    # 2 lines, 3 words per line, 4 letter strokes per word
    img_bytes = make_segmented_worksheet(
        num_lines=2,
        words_per_line=3,
        letters_per_word=4,
        letter_width=25,
        letter_gap=12,
        word_gap=70,
    )

    preprocessed = preprocess(img_bytes)
    deskewed = detect_and_deskew(preprocessed)

    result = segment_lines_and_words(deskewed)

    assert result.total_word_count == 6
    assert len(result.lines) == 2

    for line in result.lines:
        assert len(line.words) == 3
        assert len(line.word_gaps) == 2
        assert len(line.raw_word_gaps) == 2
        # Verify word gaps are clearly larger than intra-word gaps
        for word_gap in line.raw_word_gaps:
            assert word_gap >= 50

        for word in line.words:
            x, y, w, h = word.bbox
            assert w > 50
            assert h > 20
            assert word.gray_crop.shape == (h, w)
            assert word.binary_crop.shape == (h, w)
            # 4 letter strokes -> 3 intra-word gaps
            assert len(word.raw_intra_word_gaps) == 3
            for intra_gap in word.raw_intra_word_gaps:
                assert intra_gap < 30


def test_post_segmentation_gate_pass():
    """Post-segmentation gate succeeds when detected words match expected words."""
    img_bytes = make_segmented_worksheet(num_lines=2, words_per_line=3)
    preprocessed = preprocess(img_bytes)
    deskewed = detect_and_deskew(preprocessed)

    # Exact match
    result = segment_lines_and_words(deskewed, expected_word_count=6)
    assert result.total_word_count == 6

    # Within tolerance (expected 5 or 7 with detected 6)
    result_tolerated = segment_lines_and_words(deskewed, expected_word_count=5)
    assert result_tolerated.total_word_count == 6


def test_post_segmentation_gate_mismatch_too_few():
    """Post-segmentation gate rejects if detected words are far below expected."""
    img_bytes = make_segmented_worksheet(num_lines=1, words_per_line=2)
    preprocessed = preprocess(img_bytes)
    deskewed = detect_and_deskew(preprocessed)

    with pytest.raises(PostSegmentationRejection) as exc_info:
        segment_lines_and_words(deskewed, expected_word_count=10)

    err = exc_info.value
    assert err.code == "SEGMENTATION_COUNT_MISMATCH"
    assert err.detected_words == 2
    assert err.expected_words == 10


def test_post_segmentation_gate_mismatch_too_many():
    """Post-segmentation gate rejects if detected words are far above expected."""
    img_bytes = make_segmented_worksheet(num_lines=3, words_per_line=4)
    preprocessed = preprocess(img_bytes)
    deskewed = detect_and_deskew(preprocessed)

    with pytest.raises(PostSegmentationRejection) as exc_info:
        segment_lines_and_words(deskewed, expected_word_count=2)

    err = exc_info.value
    assert err.code == "SEGMENTATION_COUNT_MISMATCH"
    assert err.detected_words == 12
    assert err.expected_words == 2


def test_post_segmentation_gate_single_word_strict_rejection():
    """Post-segmentation gate rejects multi-word detection when 1 word is expected."""
    img_bytes = make_segmented_worksheet(num_lines=1, words_per_line=2)
    preprocessed = preprocess(img_bytes)
    deskewed = detect_and_deskew(preprocessed)

    with pytest.raises(PostSegmentationRejection) as exc_info:
        segment_lines_and_words(deskewed, expected_word_count=1)

    err = exc_info.value
    assert err.code == "SEGMENTATION_COUNT_MISMATCH"
    assert err.detected_words == 2
    assert err.expected_words == 1


def test_post_segmentation_gate_zero_words():
    """Post-segmentation gate rejects if no words detected when some were expected."""
    # 3-line ruling without any handwriting ink
    img_bytes = make_segmented_worksheet(num_lines=2, words_per_line=0)
    preprocessed = preprocess(img_bytes)
    deskewed = detect_and_deskew(preprocessed)

    # Validate end-to-end rejection on empty text
    with pytest.raises(PostSegmentationRejection) as exc_info:
        segment_lines_and_words(deskewed, expected_word_count=5)

    err = exc_info.value
    assert err.code == "SEGMENTATION_COUNT_MISMATCH"
    assert err.detected_words == 0
    assert err.expected_words == 5


def test_single_word_per_line():
    """Single word per line produces 0 word gaps and 1 WordSegment."""
    img_bytes = make_segmented_worksheet(num_lines=1, words_per_line=1, letters_per_word=3)
    preprocessed = preprocess(img_bytes)
    deskewed = detect_and_deskew(preprocessed)

    result = segment_lines_and_words(deskewed, expected_word_count=1)
    assert result.total_word_count == 1
    assert len(result.lines) == 1
    assert len(result.lines[0].words) == 1
    assert result.lines[0].word_gaps == []
    assert len(result.lines[0].words[0].intra_word_gaps) == 2


def test_empty_rulings_result():
    """When no rulings are detected, segmentation returns 0 words when unguided,
    or raises QUALITY_GATE_NO_GUIDELINES when guidelines validation is enabled.
    """
    img_bytes = make_segmented_worksheet(num_lines=1, words_per_line=1)
    preprocessed = preprocess(img_bytes)
    deskewed = detect_and_deskew(preprocessed)
    # Clear rulings
    deskewed.baseline_y = []
    deskewed.midline_y = []
    deskewed.topline_y = []

    result = segment_lines_and_words(deskewed, validate_guidelines=False)
    assert result.total_word_count == 0
    assert result.lines == []

    with pytest.raises(PostSegmentationRejection) as exc_info:
        segment_lines_and_words(deskewed, validate_guidelines=True)
    assert exc_info.value.code == "QUALITY_GATE_NO_GUIDELINES"


def test_validate_segmentation_edge_cases():
    """Test validation boundaries and no-op on non-positive expected count."""
    # Should not raise for expected <= 0
    validate_segmentation(0, 0)
    validate_segmentation(5, -1)

    # N=4 prompt ("the quick brown fox"):
    # 2 words ("the quick") must be rejected as incomplete
    with pytest.raises(PostSegmentationRejection) as exc_info:
        validate_segmentation(detected_words=2, expected_words=4)
    assert exc_info.value.code == "SEGMENTATION_COUNT_MISMATCH"
    assert exc_info.value.detected_words == 2
    assert exc_info.value.expected_words == 4

    # 3, 4, 5 words for N=4 are allowed
    validate_segmentation(3, 4)
    validate_segmentation(4, 4)
    validate_segmentation(5, 4)

    # 6+ words for N=4 must be rejected
    with pytest.raises(PostSegmentationRejection):
        validate_segmentation(6, 4)

    # N=2 prompt: 1 word must be rejected (50% incomplete)
    with pytest.raises(PostSegmentationRejection):
        validate_segmentation(1, 2)
    validate_segmentation(2, 2)
    validate_segmentation(3, 2)

    # N=10 prompt: [8, 13] allowed, outside rejected
    validate_segmentation(8, 10)
    validate_segmentation(10, 10)
    validate_segmentation(13, 10)
    with pytest.raises(PostSegmentationRejection):
        validate_segmentation(7, 10)
    with pytest.raises(PostSegmentationRejection):
        validate_segmentation(14, 10)


def test_rejects_full_width_line_artifacts():
    """A continuous line spanning the entire width must not be accepted as a word."""
    import numpy as np

    from app.cv.guide_lines import DeskewResult

    h, w = 2000, 2000
    binary = np.zeros((h, w), dtype=np.uint8)
    # Draw a line spanning across the entire width inside row band
    binary[540:560, :] = 255

    deskew = DeskewResult(
        gray=binary,
        denoised=binary,
        binary=binary,
        topline_y=[450],
        midline_y=[500],
        baseline_y=[550],
        deskew_angle=0.0,
    )

    result = segment_lines_and_words(deskew, expected_word_count=None)
    # The full-width artifact must NOT be accepted as a valid word
    assert result.total_word_count == 0


def test_segment_lines_and_words_rejects_vertical_margin_and_empty_rulings():
    """Verify empty ruling bands and vertical margin lines do not produce false words."""
    import cv2
    import numpy as np

    from app.cv.guide_lines import DeskewResult

    h, w = 3000, 2400
    binary = np.zeros((h, w), dtype=np.uint8)

    # 3 rulings (0: empty, 1: contains 1 real word + margin line, 2: empty)
    toplines = [600, 1200, 1800]
    midlines = [800, 1400, 2000]
    baselines = [1000, 1600, 2200]

    # Draw vertical red margin line at x=300 down the whole page
    cv2.line(binary, (300, 400), (300, 2400), 255, thickness=4)

    # Draw 1 real cursive-like word on ruling 1 (x=600 to 1100, y=1350 to 1600)
    for x in range(600, 1100, 15):
        cv2.line(binary, (x, 1380), (x + 10, 1590), 255, thickness=4)
    cv2.line(binary, (600, 1550), (1100, 1550), 255, thickness=4)

    deskew = DeskewResult(
        gray=binary,
        denoised=binary,
        binary=binary,
        topline_y=toplines,
        midline_y=midlines,
        baseline_y=baselines,
        deskew_angle=0.0,
    )

    result = segment_lines_and_words(deskew, expected_word_count=1)
    assert result.total_word_count == 1
    assert len(result.lines[1].words) == 1
    assert result.lines[0].words == []
    assert result.lines[2].words == []


def test_continuous_ruling_preserves_descenders_without_ghost_words():
    """On continuous ruled paper where base_y[i] == topline_y[i+1], descenders
    must remain attached to row i and must not spawn false words on empty row i+1.
    """
    import cv2
    import numpy as np

    from app.cv.guide_lines import DeskewResult

    h, w = 2000, 2000
    binary = np.zeros((h, w), dtype=np.uint8)

    # 2 continuous rulings:
    # Row 0: top=400, mid=500, base=600
    # Row 1: top=600, mid=700, base=800 (empty row)
    toplines = [400, 600]
    midlines = [500, 700]
    baselines = [600, 800]

    # Draw word 'quick' on Row 0:
    # Body between 490 and 605
    # Letter 'q' descender extends to y=685 (Row 1 ascender space, above Row 1 mid 700)
    for x in range(300, 700, 15):
        cv2.line(binary, (x, 505), (x + 8, 602), 255, thickness=4)
    # Descender stroke at x=330 down to y=685:
    cv2.line(binary, (330, 602), (330, 685), 255, thickness=4)
    # Cursive connecting stroke:
    cv2.line(binary, (300, 580), (700, 580), 255, thickness=4)

    deskew = DeskewResult(
        gray=binary,
        denoised=binary,
        binary=binary,
        topline_y=toplines,
        midline_y=midlines,
        baseline_y=baselines,
        deskew_angle=0.0,
    )

    result = segment_lines_and_words(deskew, expected_word_count=1)

    assert result.total_word_count == 1
    assert len(result.lines[0].words) == 1
    assert len(result.lines[1].words) == 0

    word = result.lines[0].words[0]
    bx, by, bw, bh = word.bbox
    # Bounding box must encompass the descender (reaching beyond y=675)
    assert by + bh >= 680


def test_printed_worksheet_rejected_with_script_code():
    """Worksheets with printed (disconnected) handwriting are rejected at post-segmentation."""
    img_bytes = make_printed_worksheet(num_lines=2, words_per_line=3)
    preprocessed = preprocess(img_bytes)
    deskewed = detect_and_deskew(preprocessed)

    with pytest.raises(PostSegmentationRejection) as exc_info:
        segment_lines_and_words(deskewed, expected_word_count=6)

    assert exc_info.value.code == "QUALITY_GATE_SCRIPT_NOT_CURSIVE"
    assert "printed rather than cursive" in exc_info.value.message


def test_printed_worksheet_with_guideline_remnants_rejected():
    """Worksheets with printed handwriting are rejected even when horizontal ruling line remnants
    survive or touch the word bounding box.
    """
    img_bytes = make_printed_worksheet(num_lines=1, words_per_line=2)
    preprocessed = preprocess(img_bytes)
    deskewed = detect_and_deskew(preprocessed)

    # Inject horizontal ruling line sliver artifact near the baseline
    base_y = deskewed.baseline_y[0]
    deskewed.binary[base_y + 4 : base_y + 8, 200:800] = 255

    with pytest.raises(PostSegmentationRejection) as exc_info:
        segment_lines_and_words(deskewed, expected_word_count=2)

    assert exc_info.value.code == "QUALITY_GATE_SCRIPT_NOT_CURSIVE"
    assert "printed rather than cursive" in exc_info.value.message


def test_cursive_worksheet_passes_script_validation():
    """Worksheets with cursive ligatures pass post-segmentation script validation."""
    img_bytes = make_segmented_worksheet(num_lines=2, words_per_line=3, with_ligatures=True)
    preprocessed = preprocess(img_bytes)
    deskewed = detect_and_deskew(preprocessed)

    result = segment_lines_and_words(deskewed, expected_word_count=6)
    assert result.total_word_count == 6


def test_cursive_intra_word_letter_gaps_not_oversegmented():
    """When cursive words have small stroke fissures and letter connector gaps (~0.5x unit height),
    they must not be split into separate words if a clear larger word gap exists.
    """
    import cv2
    import numpy as np

    from app.cv.guide_lines import DeskewResult

    h, w = 1200, 1600
    binary = np.zeros((h, w), dtype=np.uint8)
    top_y, mid_y, base_y = 300, 360, 420

    # Draw 3 guide lines
    cv2.line(binary, (50, top_y), (w - 50, top_y), 255, thickness=2)
    cv2.line(binary, (50, mid_y), (w - 50, mid_y), 255, thickness=2)
    cv2.line(binary, (50, base_y), (w - 50, base_y), 255, thickness=2)

    # Draw 2 cursive words with letter stems and realistic small fissures:
    # Word 1: stems at x=100, 145, 190 (intra-word letter gap = 30px, ~0.50x unit_h)
    # Plus tiny 2px stroke fissure at x=107 and x=152 (which collapses median_gap to ~2px)
    # Word Gap: 120px (~2.00x unit_h) -> next word starts at x=325
    # Word 2: stems at x=325, 370, 415 (intra-word letter gap = 30px, ~0.50x unit_h)
    for stem_x in [100, 145, 190, 325, 370, 415]:
        cv2.rectangle(binary, (stem_x, mid_y + 5), (stem_x + 6, base_y - 2), 255, thickness=-1)
        # 2px fissure
        cv2.rectangle(binary, (stem_x + 9, mid_y + 5), (stem_x + 15, base_y - 2), 255, thickness=-1)

    deskew = DeskewResult(
        gray=255 - binary,
        denoised=255 - binary,
        binary=binary,
        topline_y=[top_y],
        midline_y=[mid_y],
        baseline_y=[base_y],
        deskew_angle=0.0,
    )

    result = segment_lines_and_words(deskew, expected_word_count=2, validate_script=False)
    assert result.total_word_count == 2
    assert len(result.lines[0].words) == 2
    assert len(result.lines[0].word_gaps) == 1


def test_non_continuous_ruling_preserves_descenders():
    """On standard ruled paper with interline gap (next_top > base_y), descenders
    like 'g' or 'y' must not be truncated at (base_y + next_top) // 2.
    """
    import cv2
    import numpy as np

    from app.cv.guide_lines import DeskewResult

    h, w = 1200, 1200
    binary = np.zeros((h, w), dtype=np.uint8)

    # 2 rulings with interline space:
    # Row 0: top=200, mid=260, base=320 (unit_height = 60, line_height = 120)
    # Interline gap between base_y=320 and next_top=360 is 40px
    # Row 1: top=360, mid=420, base=480 (empty)
    toplines = [200, 360]
    midlines = [260, 420]
    baselines = [320, 480]

    # Draw word 'joy' on Row 0:
    # Core body between y=262 and y=318 from x=200 to x=350
    for x in range(200, 350, 10):
        cv2.line(binary, (x, 265), (x + 6, 318), 255, thickness=3)
    # Descender for 'y' extending down to y=380 (60px below baseline, past next_top 360)
    cv2.line(binary, (330, 318), (330, 380), 255, thickness=4)

    deskew = DeskewResult(
        gray=binary,
        denoised=binary,
        binary=binary,
        topline_y=toplines,
        midline_y=midlines,
        baseline_y=baselines,
        deskew_angle=0.0,
    )

    result = segment_lines_and_words(deskew, expected_word_count=1, validate_script=False)

    assert result.total_word_count == 1
    assert len(result.lines[0].words) == 1
    word = result.lines[0].words[0]
    bx, by, bw, bh = word.bbox
    # Descender reached y=380; bounding box must not be clamped at (320+360)//2 = 340
    assert (by + bh) >= 375, f"Word bbox bottom {by + bh} severed descender extending to 380"


def test_vertical_notebook_margin_suppressed_on_multi_line_page():
    """A vertical margin line (typical of school notebooks) crossing multiple rows
    must not create false-positive words on empty rows or merge into cursive words.
    """
    import cv2
    import numpy as np

    from app.cv.guide_lines import DeskewResult

    h, w = 900, 1000
    binary = np.zeros((h, w), dtype=np.uint8)

    toplines = [150, 350, 550]
    midlines = [200, 400, 600]
    baselines = [250, 450, 650]

    # Draw horizontal guidelines
    for t, m, b in zip(toplines, midlines, baselines):
        cv2.line(binary, (50, t), (w - 50, t), 255, thickness=2)
        cv2.line(binary, (50, m), (w - 50, m), 255, thickness=2)
        cv2.line(binary, (50, b), (w - 50, b), 255, thickness=2)

    # Draw a vertical notebook margin line at x ~ 120 spanning from y=50 to y=850
    # with a slight 2-degree tilt
    cv2.line(binary, (115, 50), (135, 850), 255, thickness=6)

    # Draw a single cursive word 'banana' on Row 1 (y: 350 -> 450), between x=300 and x=550
    for x in range(300, 550, 6):
        cv2.line(binary, (x, 405), (x + 4, 448), 255, thickness=3)

    deskew = DeskewResult(
        gray=255 - binary,
        denoised=255 - binary,
        binary=binary,
        topline_y=toplines,
        midline_y=midlines,
        baseline_y=baselines,
        deskew_angle=0.0,
    )

    result = segment_lines_and_words(deskew, expected_word_count=1, validate_script=False)

    assert result.total_word_count == 1
    assert len(result.lines[0].words) == 0, "Row 0 should have 0 words (margin line ignored)"
    assert len(result.lines[1].words) == 1, "Row 1 should have exactly 1 word ('banana')"
    assert len(result.lines[2].words) == 0, "Row 2 should have 0 words (margin line ignored)"

    word = result.lines[1].words[0]
    bx, by, bw, bh = word.bbox
    assert bx >= 280, f"Word bbox x={bx} erroneously included vertical margin line at x ~ 120"


@pytest.mark.parametrize("unit_height", [60, 100, 160])
def test_tall_cursive_f_is_not_discarded_as_vertical_margin(unit_height: int):
    """A narrow letter with an ascender and descender remains one complete word crop."""
    import cv2
    import numpy as np

    from app.cv.guide_lines import DeskewResult

    binary = np.zeros((2000, 2000), dtype=np.uint8)
    top = 400
    thickness = max(4, int(0.05 * unit_height))
    # One connected cursive f, with its body in row 0 and its loop below the baseline.
    stem = [
        (0.45, 0.1),
        (0.40, 0.7),
        (0.32, 1.3),
        (0.32, 2.1),
        (0.38, 2.5),
        (0.52, 2.7),
        (0.64, 2.6),
        (0.68, 2.4),
        (0.52, 2.15),
        (0.32, 1.95),
    ]
    branch = [(0.08, 1.95), (0.30, 1.65), (0.60, 1.25), (0.72, 1.1)]
    for points in (stem, branch):
        path = np.array(
            [(950 + int(x * unit_height), top + int(y * unit_height)) for x, y in points],
            dtype=np.int32,
        )
        cv2.polylines(binary, [path], False, 255, thickness=thickness)
    gray = 255 - binary
    deskew = DeskewResult(
        gray=gray,
        denoised=gray,
        binary=binary,
        topline_y=[top, top + 2 * unit_height],
        midline_y=[top + unit_height, top + 3 * unit_height],
        baseline_y=[top + 2 * unit_height, top + 4 * unit_height],
    )

    result = segment_lines_and_words(deskew, expected_word_count=1)

    assert result.total_word_count == 1
    assert len(result.lines[0].words) == 1
    assert result.lines[1].words == []
    _, y, _, height = result.lines[0].words[0].bbox
    assert y <= top + int(0.15 * unit_height)
    assert y + height >= top + int(2.65 * unit_height)


@pytest.mark.parametrize("x_shift", [0, 30])
def test_straight_tall_strokes_inside_page_are_not_words(x_shift: int):
    """Straight or tilted interior rules must remain rejected as margin artifacts."""
    import cv2
    import numpy as np

    from app.cv.guide_lines import DeskewResult

    binary = np.zeros((2000, 2000), dtype=np.uint8)
    cv2.line(binary, (1000, 330), (1000 + x_shift, 950), 255, thickness=18)
    gray = 255 - binary
    deskew = DeskewResult(
        gray=gray,
        denoised=gray,
        binary=binary,
        topline_y=[400, 600],
        midline_y=[500, 700],
        baseline_y=[600, 800],
    )

    with pytest.raises(PostSegmentationRejection) as exc_info:
        segment_lines_and_words(deskew, expected_word_count=1)

    assert exc_info.value.code == "SEGMENTATION_COUNT_MISMATCH"
    assert exc_info.value.detected_words == 0


def test_filtered_trailing_artifact_does_not_create_phantom_word_gap():
    """A trailing filtered fragment after the last valid word must not append an orphan gap."""
    import cv2
    import numpy as np

    from app.cv.guide_lines import DeskewResult

    img_h, img_w = 600, 1200
    top_y, mid_y, base_y = 100, 160, 220  # unit_height = 60
    binary = np.zeros((img_h, img_w), dtype=np.uint8)

    # Word 1: stems spanning x=100..206; Word 2: stems spanning x=300..406 (gap ~94px)
    for stem_x in (100, 125, 150, 175, 200):
        cv2.rectangle(binary, (stem_x, mid_y + 6), (stem_x + 6, base_y - 4), 255, thickness=-1)
    for stem_x in (300, 325, 350, 375, 400):
        cv2.rectangle(binary, (stem_x, mid_y + 6), (stem_x + 6, base_y - 4), 255, thickness=-1)

    # Trailing artifact past a word-boundary gap (~74px) above the core zone (filtered out).
    cv2.rectangle(binary, (480, top_y + 6), (492, mid_y - 12), 255, thickness=-1)

    gray = 255 - binary
    deskew = DeskewResult(
        gray=gray,
        denoised=gray,
        binary=binary,
        topline_y=[top_y, top_y + 200],
        midline_y=[mid_y, mid_y + 200],
        baseline_y=[base_y, base_y + 200],
    )

    result = segment_lines_and_words(deskew, expected_word_count=2, validate_script=False)
    line = result.lines[0]

    assert len(line.words) == 2
    assert len(line.word_gaps) == 1
    assert len(line.raw_word_gaps) == 1
    assert 88 <= line.raw_word_gaps[0] <= 98


def test_filtered_middle_artifact_measures_true_word_to_word_gap():
    """A filtered fragment between two words must not truncate the measured word gap."""
    import cv2
    import numpy as np

    from app.cv.guide_lines import DeskewResult

    img_h, img_w = 600, 1200
    top_y, mid_y, base_y = 100, 160, 220  # unit_height = 60
    binary = np.zeros((img_h, img_w), dtype=np.uint8)

    # Word 1 ends at x=206; Word 2 starts at x=420 -> true gap is ~214px (~3.5x unit_height)
    for stem_x in (100, 125, 150, 175, 200):
        cv2.rectangle(binary, (stem_x, mid_y + 6), (stem_x + 6, base_y - 4), 255, thickness=-1)
    for stem_x in (420, 445, 470, 495, 520):
        cv2.rectangle(binary, (stem_x, mid_y + 6), (stem_x + 6, base_y - 4), 255, thickness=-1)

    # Non-core-zone smudge right in the middle at x=305..317 (filtered out by core-zone check)
    cv2.rectangle(binary, (305, top_y + 6), (317, mid_y - 12), 255, thickness=-1)

    gray = 255 - binary
    deskew = DeskewResult(
        gray=gray,
        denoised=gray,
        binary=binary,
        topline_y=[top_y, top_y + 200],
        midline_y=[mid_y, mid_y + 200],
        baseline_y=[base_y, base_y + 200],
    )

    result = segment_lines_and_words(deskew, expected_word_count=2, validate_script=False)
    line = result.lines[0]

    assert len(line.words) == 2
    assert len(line.word_gaps) == 1
    assert 205 <= line.raw_word_gaps[0] <= 220


def test_continuous_ruling_rejects_descenders_grazing_next_midline():
    """Descenders from row i reaching slightly past row i+1's midline must not spawn
    a phantom word on skipped continuous row i+1, while real floating words on row i+1
    are still detected.
    """
    import cv2
    import numpy as np

    from app.cv.guide_lines import DeskewResult

    h, w = 1400, 1400
    binary = np.zeros((h, w), dtype=np.uint8)

    # Continuous 3-line rulings (unit_height = 80):
    # Row 0 (written): top=200, mid=280, base=360
    # Row 1 (skipped): top=360, mid=440, base=520
    toplines = [200, 360]
    midlines = [280, 440]
    baselines = [360, 520]

    # Word 'puppy' on Row 0: bodies in [280..360], 3 thick descender loops reaching y=452
    # (12px past Row 1's midline y=440, leaving Row 1's lower core [468..528] empty).
    for x in range(180, 460, 12):
        cv2.line(binary, (x, 285), (x + 6, 358), 255, thickness=4)
    cv2.line(binary, (180, 340), (460, 340), 255, thickness=4)
    for desc_x in (290, 350, 415):
        cv2.ellipse(binary, (desc_x, 404), (10, 48), 0, 0, 360, 255, 4)

    deskew = DeskewResult(
        gray=255 - binary,
        denoised=255 - binary,
        binary=binary,
        topline_y=toplines,
        midline_y=midlines,
        baseline_y=baselines,
        deskew_angle=0.0,
    )

    result = segment_lines_and_words(deskew, expected_word_count=1, validate_script=False)
    assert result.total_word_count == 1
    assert len(result.lines[0].words) == 1
    assert result.lines[1].words == []

    # Now add a real word floating ~25% above baseline on Row 1 (y=444..500, x=600..820)
    for x in range(600, 820, 12):
        cv2.line(binary, (x, 444), (x + 6, 500), 255, thickness=4)
    cv2.line(binary, (600, 488), (820, 488), 255, thickness=4)

    deskew_with_row1 = DeskewResult(
        gray=255 - binary,
        denoised=255 - binary,
        binary=binary,
        topline_y=toplines,
        midline_y=midlines,
        baseline_y=baselines,
        deskew_angle=0.0,
    )
    result2 = segment_lines_and_words(
        deskew_with_row1, expected_word_count=2, validate_script=False
    )
    assert result2.total_word_count == 2
    assert len(result2.lines[0].words) == 1
    assert len(result2.lines[1].words) == 1


def test_deep_descender_connected_to_previous_line_does_not_spawn_ghost_word():
    """A deep descender loop from row 0 reaching into row 1's core zone must not
    create a phantom second word on row 1 when it connects back to row 0's word.
    """
    import cv2
    import numpy as np

    from app.cv.guide_lines import DeskewResult

    h, w = 1400, 1400
    binary = np.zeros((h, w), dtype=np.uint8)

    # Row 0: top=200, mid=280, base=360 (unit_height = 80)
    # Row 1: top=360, mid=440, base=520
    toplines = [200, 360]
    midlines = [280, 440]
    baselines = [360, 520]

    # Word 'fox' on Row 0: x=700..940, body in [280..360]
    for x in range(700, 940, 14):
        cv2.line(binary, (x, 285), (x + 8, 358), 255, thickness=4)
    cv2.line(binary, (700, 340), (940, 340), 255, thickness=4)

    # Deep 'f' descender reaching all the way into Row 1's lower core zone (y=495)
    cv2.line(binary, (730, 355), (725, 495), 255, thickness=4)
    cv2.ellipse(binary, (740, 470), (15, 25), 0, 0, 360, 255, 4)

    deskew = DeskewResult(
        gray=255 - binary,
        denoised=255 - binary,
        binary=binary,
        topline_y=toplines,
        midline_y=midlines,
        baseline_y=baselines,
        deskew_angle=0.0,
    )

    result = segment_lines_and_words(deskew, expected_word_count=1, validate_script=False)
    assert result.total_word_count == 1
    assert len(result.lines[0].words) == 1
    assert result.lines[1].words == []


def test_tight_word_gap_splits_when_expected_word_count_short():
    """Two tightly spaced cursive words ('the' and 'quick') with a gap below 0.70*unit_height
    should be split into 2 words when expected_word_count indicates a merged word.
    """
    import cv2
    import numpy as np

    from app.cv.guide_lines import DeskewResult

    h, w = 800, 1600
    binary = np.zeros((h, w), dtype=np.uint8)
    top_y, mid_y, base_y = 200, 300, 400  # unit_height = 100

    # Word 1 ('the'): x=100..320 (220px wide), internal letter spacing ~10px
    for stem_x in range(100, 315, 22):
        cv2.rectangle(binary, (stem_x, mid_y + 10), (stem_x + 12, base_y - 5), 255, thickness=-1)
    cv2.line(binary, (100, base_y - 12), (320, base_y - 12), 255, thickness=4)

    # Tight inter-word gap of 36px (0.36 * unit_height < 0.70 * unit_height)
    # Word 2 ('quick'): x=358..660 (302px wide)
    for stem_x in range(358, 655, 22):
        cv2.rectangle(binary, (stem_x, mid_y + 10), (stem_x + 12, base_y - 5), 255, thickness=-1)
    cv2.line(binary, (358, base_y - 12), (660, base_y - 12), 255, thickness=4)

    # Word 3 ('brown'): normal gap of 120px -> x=780..1020
    for stem_x in range(780, 1015, 22):
        cv2.rectangle(binary, (stem_x, mid_y + 10), (stem_x + 12, base_y - 5), 255, thickness=-1)
    cv2.line(binary, (780, base_y - 12), (1020, base_y - 12), 255, thickness=4)

    # Word 4 ('fox'): normal gap of 120px -> x=1140..1310
    for stem_x in range(1140, 1305, 22):
        cv2.rectangle(binary, (stem_x, mid_y + 10), (stem_x + 12, base_y - 5), 255, thickness=-1)
    cv2.line(binary, (1140, base_y - 12), (1310, base_y - 12), 255, thickness=4)

    deskew = DeskewResult(
        gray=255 - binary,
        denoised=255 - binary,
        binary=binary,
        topline_y=[top_y],
        midline_y=[mid_y],
        baseline_y=[base_y],
        deskew_angle=0.0,
    )

    result = segment_lines_and_words(deskew, expected_word_count=4, validate_script=False)
    assert result.total_word_count == 4
    assert len(result.lines[0].words) == 4
    # Word 1 and Word 2 must be separated around x ~ 335
    assert result.lines[0].words[0].bbox[0] + result.lines[0].words[0].bbox[2] <= 340
    assert result.lines[0].words[1].bbox[0] >= 350


def test_slanted_overhanging_ascenders_do_not_merge_adjacent_words():
    """Forward-slanted ascenders overhanging a neighboring word's x-range must not fuse words."""
    import cv2
    import numpy as np

    from app.cv.guide_lines import DeskewResult

    h, w = 600, 1400
    top_y, mid_y, base_y = 140, 220, 300  # unit_height = 80
    binary = np.zeros((h, w), dtype=np.uint8)

    # Word 1 core body: x=120..300 (y=226..296)
    for x in range(120, 296, 18):
        cv2.line(binary, (x, 228), (x + 8, 294), 255, thickness=4)
    cv2.line(binary, (120, 280), (300, 280), 255, thickness=4)
    # Long forward-slanted 't'/'d' ascender tail overhanging x=300..365 ABOVE midline (y=145..205)
    cv2.line(binary, (292, 228), (365, 148), 255, thickness=4)
    cv2.line(binary, (330, 168), (378, 165), 255, thickness=3)

    # Word 2 core body starts at x=355 (core gap = 55px = 0.69 * unit_height),
    # even though Word 1's overhanging ascender reaches x=378!
    for x in range(355, 540, 18):
        cv2.line(binary, (x, 228), (x + 8, 294), 255, thickness=4)
    cv2.line(binary, (355, 280), (540, 280), 255, thickness=4)

    # Word 3 at x=620..800
    for x in range(620, 795, 18):
        cv2.line(binary, (x, 228), (x + 8, 294), 255, thickness=4)
    cv2.line(binary, (620, 280), (800, 280), 255, thickness=4)

    gray = 255 - binary
    deskew = DeskewResult(
        gray=gray,
        denoised=gray,
        binary=binary,
        topline_y=[top_y],
        midline_y=[mid_y],
        baseline_y=[base_y],
    )

    result = segment_lines_and_words(deskew, expected_word_count=3, validate_script=False)
    assert result.total_word_count == 3
    assert len(result.lines[0].words) == 3
    # Overhanging ascender must not collapse inter-word core gap to 0
    assert result.lines[0].raw_word_gaps[0] >= 35


def test_tight_word_spacing_0_48_unit_height_segments_without_expected_count():
    """Uniformly tight word spacing (~0.48 * unit_height) separates via bimodal thresholding."""
    import cv2
    import numpy as np

    from app.cv.guide_lines import DeskewResult

    h, w = 600, 1400
    top_y, mid_y, base_y = 140, 240, 340  # unit_height = 100
    binary = np.zeros((h, w), dtype=np.uint8)

    # 3 words, each 4 vertical strokes (20px wide, 14px intra-word gaps -> word_w=122px),
    # separated by tight 48px inter-word gaps (0.48 * unit_height)
    word_w = 122
    gap_px = 48
    for idx in range(3):
        sx = 120 + idx * (word_w + gap_px)
        for k in range(4):
            x0 = sx + k * 34
            cv2.rectangle(binary, (x0, mid_y + 8), (x0 + 20, base_y - 6), 255, thickness=-1)

    gray = 255 - binary
    deskew = DeskewResult(
        gray=gray,
        denoised=gray,
        binary=binary,
        topline_y=[top_y],
        midline_y=[mid_y],
        baseline_y=[base_y],
    )

    # No expected_word_count passed — pure geometric bimodal classification must find all 3 words
    result = segment_lines_and_words(deskew, expected_word_count=None, validate_script=False)
    assert result.total_word_count == 3
    assert len(result.lines[0].words) == 3


def test_floating_diacritics_attach_to_parent_word_and_do_not_inflate_count():
    """Floating i-dots and t-crossbars attach to their parent word's bbox without adding words."""
    import cv2
    import numpy as np

    from app.cv.guide_lines import DeskewResult

    h, w = 600, 1200
    top_y, mid_y, base_y = 140, 220, 300  # unit_height = 80
    binary = np.zeros((h, w), dtype=np.uint8)

    # Word 1 ('it'): core x=150..290, floating i-dot at x=165, y=195 and t-bar at x=240..280, y=175
    cv2.line(binary, (165, 224), (165, 294), 255, thickness=5)
    cv2.line(binary, (165, 284), (255, 284), 255, thickness=4)
    cv2.line(binary, (255, 160), (255, 294), 255, thickness=5)
    cv2.circle(binary, (165, 195), 5, 255, thickness=-1)
    cv2.line(binary, (238, 178), (278, 176), 255, thickness=4)

    # Word 2 ('is'): core x=380..520, floating i-dot at x=395, y=195
    cv2.line(binary, (395, 224), (395, 294), 255, thickness=5)
    cv2.line(binary, (395, 284), (505, 284), 255, thickness=4)
    cv2.rectangle(binary, (485, 226), (510, 294), 255, thickness=-1)
    cv2.circle(binary, (395, 195), 5, 255, thickness=-1)

    gray = 255 - binary
    deskew = DeskewResult(
        gray=gray,
        denoised=gray,
        binary=binary,
        topline_y=[top_y],
        midline_y=[mid_y],
        baseline_y=[base_y],
    )

    result = segment_lines_and_words(deskew, expected_word_count=2, validate_script=False)
    assert result.total_word_count == 2
    # Diacritic y=195 (and t-bar y=176) included in Word 1's bbox
    assert result.lines[0].words[0].bbox[1] <= 180
    assert result.lines[0].words[1].bbox[1] <= 200


def test_bridge_preserving_ruling_mask_keeps_baseline_ligature_connected():
    """A cursive ligature touching baseline_y must not be severed into two words."""
    import cv2
    import numpy as np

    from app.cv.guide_lines import DeskewResult

    h, w = 600, 1200
    top_y, mid_y, base_y = 140, 240, 340  # unit_height = 100
    binary = np.zeros((h, w), dtype=np.uint8)

    # Printed baseline across page
    cv2.line(binary, (40, base_y), (w - 40, base_y), 255, thickness=2)

    # Single word whose two halves dip across baseline_y via a thick stroke bridge
    cv2.rectangle(binary, (200, 250), (260, 348), 255, thickness=-1)
    cv2.line(binary, (255, 332), (320, 348), 255, thickness=6)
    cv2.line(binary, (320, 348), (345, 328), 255, thickness=6)
    cv2.rectangle(binary, (340, 250), (410, 346), 255, thickness=-1)

    gray = 255 - binary
    deskew = DeskewResult(
        gray=gray,
        denoised=gray,
        binary=binary,
        topline_y=[top_y],
        midline_y=[mid_y],
        baseline_y=[base_y],
    )

    result = segment_lines_and_words(deskew, expected_word_count=1, validate_script=False)
    assert result.total_word_count == 1


def test_tight_word_gaps_0_45_and_0_46_stay_separated_despite_wider_gap():
    """When all non-fissure gaps >= MIN_WORD_GAP_RATIO (0.42), tight spaces must not fuse."""
    import cv2
    import numpy as np

    from app.cv.guide_lines import DeskewResult
    from app.cv.segmentation import MIN_WORD_GAP_RATIO, _compute_worksheet_split_threshold

    assert _compute_worksheet_split_threshold([0.45, 0.46, 1.25]) == MIN_WORD_GAP_RATIO

    h, w = 600, 1400
    top_y, mid_y, base_y = 140, 240, 340  # unit_height = 100
    binary = np.zeros((h, w), dtype=np.uint8)

    # 4 words with tight inter-word gaps of 45px (0.45) and 46px (0.46) and one 125px (1.25) gap
    spans = [(100, 220), (265, 385), (431, 551), (676, 800)]
    for x1, x2 in spans:
        cv2.rectangle(binary, (x1, mid_y + 8), (x2, base_y - 6), 255, thickness=-1)

    gray = 255 - binary
    deskew = DeskewResult(
        gray=gray,
        denoised=gray,
        binary=binary,
        topline_y=[top_y],
        midline_y=[mid_y],
        baseline_y=[base_y],
    )

    result = segment_lines_and_words(deskew, expected_word_count=None, validate_script=False)
    assert result.total_word_count == 4
    assert len(result.lines[0].words) == 4


def test_color_ruling_suppression_removes_blue_and_red_rulings_keeps_dark_ink():
    """Light blue and red chromatic ruling strips are suppressed while dark ink words survive."""
    import cv2
    import numpy as np

    from app.cv.guide_lines import DeskewResult

    h, w = 900, 1400
    color = np.full((h, w, 3), (245, 245, 245), dtype=np.uint8)
    binary = np.zeros((h, w), dtype=np.uint8)

    # Two ruling rows (unit_height = 80)
    toplines = [120, 420]
    midlines = [200, 500]
    baselines = [280, 580]

    # Inject unremoved light blue (BGR) and red (BGR) horizontal ruling strips inside the core
    # zone of both rows (< 0.22 * img_w so only _suppress_color_rulings suppresses them).
    for row_idx, (mid_y, base_y) in enumerate(zip(midlines, baselines)):
        blue_y = base_y - 18
        red_y = mid_y + 18
        x_start = 180 if row_idx == 0 else 300
        x_end = x_start + 220
        cv2.line(color, (x_start, blue_y), (x_end, blue_y), (230, 170, 160), thickness=8)
        cv2.line(color, (x_start, red_y), (x_end, red_y), (160, 170, 230), thickness=8)
        cv2.line(binary, (x_start, blue_y), (x_end, blue_y), 255, thickness=8)
        cv2.line(binary, (x_start, red_y), (x_end, red_y), 255, thickness=8)

    # Add 2 dark cursive words on Row 0 crossing the blue and red strips; Row 1 stays empty
    for wx1, wx2 in ((180, 350), (500, 680)):
        for x in range(wx1, wx2, 16):
            cv2.line(color, (x, 206), (x + 8, 276), (25, 25, 25), thickness=4)
            cv2.line(binary, (x, 206), (x + 8, 276), 255, thickness=4)
        cv2.line(color, (wx1, 260), (wx2, 260), (25, 25, 25), thickness=4)
        cv2.line(binary, (wx1, 260), (wx2, 260), 255, thickness=4)

    gray = cv2.cvtColor(color, cv2.COLOR_BGR2GRAY)
    deskew = DeskewResult(
        gray=gray,
        denoised=gray,
        binary=binary,
        topline_y=toplines,
        midline_y=midlines,
        baseline_y=baselines,
        color=color,
    )

    result = segment_lines_and_words(deskew, expected_word_count=2, validate_script=False)
    assert result.total_word_count == 2
    assert len(result.lines[0].words) == 2
    assert result.lines[1].words == []


def test_continuous_ruling_preserves_words_with_tall_ascenders_below_empty_row():
    """On continuous paper (prev_base_y == curr_top_y), real words whose ascenders poke slightly
    above curr_top_y into a blank skipped row must NOT be deleted as descender bleed.
    """
    import cv2
    import numpy as np

    from app.cv.guide_lines import DeskewResult

    h, w = 1000, 1400
    binary = np.zeros((h, w), dtype=np.uint8)

    # Continuous 3-line rulings (unit_height = 80):
    # Row 0: 140, 220, 300 (blank)
    # Row 1: 300, 380, 460 (has 2 words with tall ascenders reaching y=292, above Row 1 topline 300)
    toplines = [140, 300]
    midlines = [220, 380]
    baselines = [300, 460]

    for wx1, wx2 in ((140, 380), (500, 740)):
        for x in range(wx1, wx2, 16):
            cv2.line(binary, (x, 386), (x + 8, 456), 255, thickness=4)
        cv2.line(binary, (wx1, 442), (wx2, 442), 255, thickness=4)
        # Tall cursive ascender reaching y=292 (8px above Row 1 topline / Row 0 baseline = 300)
        cv2.line(binary, (wx1 + 30, 442), (wx1 + 52, 292), 255, thickness=4)

    gray = 255 - binary
    deskew = DeskewResult(
        gray=gray,
        denoised=gray,
        binary=binary,
        topline_y=toplines,
        midline_y=midlines,
        baseline_y=baselines,
    )

    result = segment_lines_and_words(deskew, expected_word_count=2, validate_script=False)
    assert result.total_word_count == 2
    assert result.lines[0].words == []
    assert len(result.lines[1].words) == 2


def test_continuous_ruling_rejects_ascenders_poking_into_empty_row_above():
    """Tall ascenders reaching above topline into a blank skipped row's core zone must not
    create phantom words on the blank row above.
    """
    import cv2
    import numpy as np

    from app.cv.guide_lines import DeskewResult

    h, w = 1000, 1400
    binary = np.zeros((h, w), dtype=np.uint8)

    # Row 0 (skipped/blank): 140, 220, 300 (unit_height = 80)
    # Row 1 (written):       300, 380, 460
    toplines = [140, 300]
    midlines = [220, 380]
    baselines = [300, 460]

    # Word 'after' on Row 1 (x=400..660) with a tall 'f' ascender loop poking up to y=278
    # (22px inside Row 0's lower core zone [220..300])
    for x in range(400, 660, 16):
        cv2.line(binary, (x, 386), (x + 8, 456), 255, thickness=4)
    cv2.line(binary, (400, 442), (660, 442), 255, thickness=4)
    cv2.line(binary, (490, 386), (510, 278), 255, thickness=4)
    cv2.ellipse(binary, (505, 292), (10, 14), 0, 0, 360, 255, 4)

    gray = 255 - binary
    deskew = DeskewResult(
        gray=gray,
        denoised=gray,
        binary=binary,
        topline_y=toplines,
        midline_y=midlines,
        baseline_y=baselines,
    )

    result = segment_lines_and_words(deskew, expected_word_count=1, validate_script=False)
    assert result.total_word_count == 1
    assert result.lines[0].words == []
    assert len(result.lines[1].words) == 1


def test_bimodal_threshold_resists_wide_outliers_and_preserves_tight_spaces():
    """Wide word-gap outliers (>1.25x) must not drag the bimodal threshold past tight spaces."""
    from app.cv.segmentation import _compute_worksheet_split_threshold

    # Intra-word pen lifts (0.10-0.16), tight word spaces (0.36-0.42), normal spaces (0.60-0.80),
    # and large blank/margin outlier gaps (2.5-6.0)
    gaps = [0.10, 0.14, 0.16, 0.36, 0.42, 0.60, 0.78, 2.50, 5.80]
    thresh = _compute_worksheet_split_threshold(gaps)
    assert 0.20 <= thresh < 0.36


def test_curved_ruling_tracking_prevents_word_bridging_and_phantom_slivers():
    """Slightly curved/warped horizontal rulings (+/-10px drift) are tracked and erased cleanly
    without merging words or leaving horizontal ruling slivers inside gaps.
    """
    import cv2
    import numpy as np

    from app.cv.guide_lines import DeskewResult

    h, w = 600, 1400
    top_y, mid_y, base_y = 140, 240, 340  # unit_height = 100
    binary = np.zeros((h, w), dtype=np.uint8)

    # Draw curved printed rulings drifting +/-10px across width
    xs = np.arange(40, w - 40, dtype=np.int32)
    drift = np.rint(10.0 * np.sin((xs - 40) / (w - 80) * np.pi * 1.5 - 0.8)).astype(np.int32)
    for base in (top_y, mid_y, base_y):
        pts = np.stack([xs, base + drift], axis=1).reshape(-1, 1, 2)
        cv2.polylines(binary, [pts], False, 255, thickness=3)

    # Two cursive words separated by a 55px gap (0.55 * unit_height), crossing the curved rulings
    for wx1, wx2 in ((140, 360), (415, 650)):
        for x in range(wx1, wx2, 18):
            cv2.line(binary, (x, 246), (x + 8, 336), 255, thickness=4)
        cv2.line(binary, (wx1, 322), (wx2, 322), 255, thickness=4)

    gray = 255 - binary
    deskew = DeskewResult(
        gray=gray,
        denoised=gray,
        binary=binary,
        topline_y=[top_y],
        midline_y=[mid_y],
        baseline_y=[base_y],
    )

    result = segment_lines_and_words(deskew, expected_word_count=2, validate_script=False)
    assert result.total_word_count == 2
    assert len(result.lines[0].words) == 2


def test_cursive_baseline_ligatures_not_severed_by_script_validation():
    """Cursive words whose connecting ligatures sit along the baseline must pass script
    validation rather than being severed into letter chunks by blind guideline masking.
    """
    import cv2
    import numpy as np

    from app.cv.guide_lines import DeskewResult

    h, w = 700, 1400
    top_y, mid_y, base_y = 180, 280, 380  # unit_height = 100
    binary = np.zeros((h, w), dtype=np.uint8)

    # Draw thin (2px) 3-line guidelines
    for gy in (top_y, mid_y, base_y):
        cv2.line(binary, (40, gy), (w - 40, gy), 255, thickness=2)

    # Two cursive words where each letter stem reaches down to the baseline and
    # the thick cursive ligature loops sit right across the baseline (base_y - 3 .. base_y + 3)
    for wx1, wx2 in ((120, 520), (660, 1020)):
        stems = list(range(wx1, wx2, 45))
        for idx, sx in enumerate(stems):
            # Downstroke from midline to slightly below baseline
            cv2.line(binary, (sx + 6, mid_y + 10), (sx, base_y + 8), 255, thickness=6)
            if idx + 1 < len(stems):
                nx = stems[idx + 1]
                # Baseline ligature curving across base_y (thicker than the 2px ruling)
                cv2.line(binary, (sx, base_y), (nx, base_y - 2), 255, thickness=8)

    gray = 255 - binary
    deskew = DeskewResult(
        gray=gray,
        denoised=gray,
        binary=binary,
        topline_y=[top_y],
        midline_y=[mid_y],
        baseline_y=[base_y],
    )

    result = segment_lines_and_words(deskew, expected_word_count=2, validate_script=True)
    assert result.total_word_count == 2


def test_two_word_cursive_with_one_faint_break_passes_script_validation():
    """In a 2-word cursive activity, one word dipping slightly below 0.40 due to a faint
    stroke break must not reject the submission when overall connectivity is clearly cursive.
    """
    import numpy as np

    from app.cv.segmentation import LineSegment, WordSegment, validate_cursive_script

    # Word 0: width=400, largest connected component=140 -> ratio=0.35 (< 0.40)
    crop0 = np.zeros((120, 400), dtype=np.uint8)
    crop0[30:90, 10:150] = 255  # w=140
    crop0[30:90, 170:290] = 255  # w=120
    crop0[30:90, 310:390] = 255  # w=80

    # Word 1: width=300, largest connected component=260 -> ratio=0.867 (mean=0.608 >= 0.40)
    crop1 = np.zeros((120, 300), dtype=np.uint8)
    crop1[30:90, 20:280] = 255

    line = LineSegment(
        line_index=0,
        row_band=(0, 140),
        topline_y=0,
        midline_y=20,
        baseline_y=120,
        words=[
            WordSegment(word_index=0, bbox=(50, 10, 400, 120), gray_crop=crop0, binary_crop=crop0),
            WordSegment(word_index=1, bbox=(550, 10, 300, 120), gray_crop=crop1, binary_crop=crop1),
        ],
    )

    # Should NOT raise QUALITY_GATE_SCRIPT_NOT_CURSIVE
    validate_cursive_script(lines=[line], detected_words=2, expected_words=2)
