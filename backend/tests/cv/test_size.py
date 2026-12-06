import numpy as np

from app.cv.features.size import compute_size_ratio


def test_size_ratio_perfect_core_height():
    # Guideline unit height = 40 (midline=460, baseline=500). Word bbox: y=460, h=40.
    # Ink occupies the full midline to baseline span (height 40).
    crop = np.full((40, 60), 255, dtype=np.uint8)
    crop[0:40, 10:50] = 0  # ink occupies full 40px
    bbox = (100, 460, 60, 40)

    ratio = compute_size_ratio(
        binary_crop=crop,
        word_bbox=bbox,
        midline_y=460,
        baseline_y=500,
        unit_height=40.0,
    )
    assert ratio == 1.0


def test_size_ratio_with_tall_ascender():
    # Guideline: midline=460, baseline=500 (unit=40).
    # Word bbox starts at y=420 (topline) with height 80 (y spans 420 to 500).
    # Ascender is in y 420-460; core is in y 460-500.
    crop = np.full((80, 60), 255, dtype=np.uint8)
    # Draw ascender (row 0 to 40 in crop) and core (row 40 to 80 in crop)
    crop[0:80, 20:25] = 0  # vertical stroke across full height
    crop[40:80, 20:50] = 0  # core body
    bbox = (100, 420, 60, 80)

    ratio = compute_size_ratio(
        binary_crop=crop,
        word_bbox=bbox,
        midline_y=460,
        baseline_y=500,
        unit_height=40.0,
    )
    # The core height between midline and baseline should be ~40px -> ratio ~ 1.0, not 2.0
    assert abs(ratio - 1.0) <= 0.15


def test_size_ratio_small_writing():
    # Core ink is only 20px tall in a 40px unit zone -> ratio = 0.50
    crop = np.full((40, 60), 255, dtype=np.uint8)
    crop[20:40, 10:50] = 0  # ink only in lower 20px
    bbox = (100, 460, 60, 40)

    ratio = compute_size_ratio(
        binary_crop=crop,
        word_bbox=bbox,
        midline_y=460,
        baseline_y=500,
        unit_height=40.0,
    )
    assert ratio == 0.50


def test_size_ratio_with_pipeline_inverted_crop():
    """Pipeline binary crops use THRESH_BINARY_INV (paper=0, ink=255)."""
    # Core ink is only 20px tall in a 40px unit zone -> ratio = 0.50
    crop = np.full((40, 60), 0, dtype=np.uint8)
    crop[20:40, 10:50] = 255  # ink only in lower 20px
    bbox = (100, 460, 60, 40)

    ratio = compute_size_ratio(
        binary_crop=crop,
        word_bbox=bbox,
        midline_y=460,
        baseline_y=500,
        unit_height=40.0,
    )
    assert ratio == 0.50


def test_size_ratio_ascender_does_not_mask_small_core_letters():
    """An isolated ascender stem must not inflate small lowercase body height."""
    # Guideline: midline=460, baseline=500 (unit=40).
    # Word bbox starts at y=420 (topline) with height 80.
    # Narrow ascender at x=10..13 spans full height;
    # wide lowercase body at x=16..56 is 22px (0.55x).
    crop = np.full((80, 64), 255, dtype=np.uint8)
    crop[0:80, 10:14] = 0  # ascender stem
    crop[58:80, 16:56] = 0  # short lowercase body (22px tall)
    bbox = (100, 420, 64, 80)

    ratio = compute_size_ratio(
        binary_crop=crop,
        word_bbox=bbox,
        midline_y=460,
        baseline_y=500,
        unit_height=40.0,
    )
    assert 0.50 <= ratio <= 0.65


def test_size_ratio_detects_oversized_lowercase_bodies():
    """Lowercase bodies extending above the midline should exceed SIZE_RATIO_MAX (1.25)."""
    # Guideline: midline=460, baseline=500 (unit=40).
    # Word bbox starts at y=440 (20px above midline) with height 60 (1.50x unit_height).
    crop = np.full((60, 60), 255, dtype=np.uint8)
    crop[4:60, 10:50] = 0  # 56px tall -> 1.40x
    bbox = (100, 440, 60, 60)

    ratio = compute_size_ratio(
        binary_crop=crop,
        word_bbox=bbox,
        midline_y=460,
        baseline_y=500,
        unit_height=40.0,
    )
    assert ratio > 1.25


def test_size_ratio_with_ruling_borders_does_not_invert_polarity():
    """Wide THRESH_BINARY_INV word crops whose top and bottom borders touch printed rulings
    must not invert polarity and report 1.71x when known ink polarity is supplied.
    """
    # unit_height = 100 (midline=300, baseline=400), wide 700x300 crop
    crop = np.zeros((300, 700), dtype=np.uint8)
    crop[0:2, :] = 255  # topline at top border
    crop[100:102, :] = 255  # midline
    crop[200:202, :] = 255  # baseline
    crop[298:300, :] = 255  # next midline at bottom border
    for x in range(20, 680, 45):
        crop[102:199, x : x + 6] = 255

    ratio = compute_size_ratio(
        binary_crop=crop,
        word_bbox=(50, 200, 700, 300),
        midline_y=300,
        baseline_y=400,
        unit_height=100.0,
        ink_is_light=True,
    )
    assert 0.90 <= ratio <= 1.10


def test_extract_features_passes_known_ink_polarity_to_size_ratio():
    """extract_features must pass ink_is_light=True to compute_size_ratio so wide crops
    bordered by rulings do not invert polarity in the full pipeline.
    """
    from app.cv.features import extract_features
    from app.cv.guide_lines import DeskewResult
    from app.cv.segmentation import LineSegment, SegmentationResult, WordSegment

    binary = np.zeros((600, 900), dtype=np.uint8)
    crop = np.zeros((300, 700), dtype=np.uint8)
    crop[0:2, :] = 255
    crop[100:102, :] = 255
    crop[200:202, :] = 255
    crop[298:300, :] = 255
    for x in range(20, 680, 45):
        crop[102:199, x : x + 6] = 255
    binary[200:500, 50:750] = crop

    deskew = DeskewResult(
        gray=255 - binary,
        denoised=255 - binary,
        binary=binary,
        topline_y=[200],
        midline_y=[300],
        baseline_y=[400],
    )
    word = WordSegment(
        word_index=0,
        bbox=(50, 200, 700, 300),
        gray_crop=255 - crop,
        binary_crop=crop,
    )
    line = LineSegment(
        line_index=0,
        row_band=(150, 520),
        topline_y=200,
        midline_y=300,
        baseline_y=400,
        words=[word],
    )
    seg = SegmentationResult(lines=[line], total_word_count=1)

    measurement = extract_features(seg, deskew)
    measured_ratio = measurement.lines[0].words[0].size_ratio
    assert 0.90 <= measured_ratio <= 1.10


def test_size_ratio_small_writing_on_ruled_paper_not_masked_by_guidelines():
    """Printed midline and baseline in binary_crop must not mask small (0.50x) writing as 1.0x."""
    crop = np.zeros((300, 700), dtype=np.uint8)
    crop[0:2, :] = 255  # topline
    crop[100:102, :] = 255  # midline
    crop[200:202, :] = 255  # baseline
    # Small lowercase strokes: 50px tall (rows 150..199) in a 100px unit zone -> 0.50x
    for x in range(20, 680, 45):
        crop[150:200, x : x + 6] = 255

    ratio = compute_size_ratio(
        binary_crop=crop,
        word_bbox=(50, 200, 700, 300),
        midline_y=300,
        baseline_y=400,
        unit_height=100.0,
        ink_is_light=True,
    )
    assert 0.42 <= ratio <= 0.60


def test_size_ratio_bowed_ruling_in_core_margin_does_not_inflate_size():
    """A bowed printed ruling dipping into core_top must not inflate 1.0x writing to 1.4x+."""
    crop = np.zeros((300, 700), dtype=np.uint8)
    crop[60:62, :] = 255  # bowed upper ruling inside core_top (midline_local - 45 = 55)
    crop[100:102, :] = 255  # midline
    crop[200:202, :] = 255  # baseline
    for x in range(20, 680, 45):
        crop[102:199, x : x + 6] = 255

    ratio = compute_size_ratio(
        binary_crop=crop,
        word_bbox=(50, 200, 700, 300),
        midline_y=300,
        baseline_y=400,
        unit_height=100.0,
        ink_is_light=True,
    )
    assert 0.90 <= ratio <= 1.12


def test_size_ratio_drifted_word_does_not_collapse_to_clipped_sliver():
    """A normal-sized word drifting above the core band must not collapse to a tiny sliver ratio."""
    # midline_y=300, baseline_y=400 (unit=100), core_top = 300 - 45 = 255.
    # Word bbox is y=175..265 (90px tall = 0.90x), so only bottom 10px enters core_top=255.
    crop = np.zeros((90, 200), dtype=np.uint8)
    crop[0:90, 20:180] = 255

    ratio = compute_size_ratio(
        binary_crop=crop,
        word_bbox=(50, 175, 200, 90),
        midline_y=300,
        baseline_y=400,
        unit_height=100.0,
        ink_is_light=True,
    )
    assert 0.80 <= ratio <= 1.05
