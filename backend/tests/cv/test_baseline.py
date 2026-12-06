import cv2
import numpy as np
import pytest

from app.cv.features import extract_features
from app.cv.features.baseline import compute_baseline_deviation, measure_word_baseline
from app.cv.guide_lines import DeskewResult
from app.cv.segmentation import segment_lines_and_words


def test_baseline_deviation_perfect_alignment():
    # Baseline at y=500, unit_height=50. Word bbox: (100, 450, 80, 50) -> bottom y = 500
    bbox = (100, 450, 80, 50)
    deviation, measured_y = compute_baseline_deviation(
        word_bbox=bbox, baseline_y=500, unit_height=50.0
    )
    assert deviation == 0.0
    assert measured_y == 500


def test_baseline_deviation_floating_above():
    # Baseline at y=500, unit_height=50. Word bottom at y=490 -> diff = 10 -> ratio = 10/50 = 0.20
    bbox = (100, 440, 80, 50)  # y_bottom = 490
    deviation, measured_y = compute_baseline_deviation(
        word_bbox=bbox, baseline_y=500, unit_height=50.0
    )
    assert deviation == 0.20
    assert measured_y == 490


def test_baseline_deviation_dipping_below():
    # Baseline at y=500, unit_height=50. Word bottom at y=510 -> diff = 10 -> ratio = 10/50 = 0.20
    bbox = (100, 460, 80, 50)  # y_bottom = 510
    deviation, measured_y = compute_baseline_deviation(
        word_bbox=bbox, baseline_y=500, unit_height=50.0
    )
    assert deviation == 0.20
    assert measured_y == 510


def test_baseline_deviation_with_binary_crop():
    # Crop height 60, ink down to row 50 (relative to bbox_y=440) -> bottom ink y = 490
    crop = np.full((60, 80), 255, dtype=np.uint8)
    crop[10:51, 10:70] = 0  # ink down to index 50
    bbox = (100, 440, 80, 60)
    deviation, measured_y = compute_baseline_deviation(
        word_bbox=bbox, baseline_y=500, unit_height=50.0, binary_crop=crop
    )
    # y_bottom = 440 + 50 = 490. diff = |490 - 500| = 10. ratio = 10/50 = 0.20
    assert deviation == 0.20
    assert measured_y == 490


def test_baseline_deviation_with_pipeline_inverted_crop():
    """Pipeline binary crops use THRESH_BINARY_INV (paper=0, ink=255)."""
    # Crop height 60, ink down to row 50 (relative to bbox_y=440) -> bottom ink y = 490
    crop = np.full((60, 80), 0, dtype=np.uint8)
    crop[10:51, 10:70] = 255  # ink down to index 50
    bbox = (100, 440, 80, 60)
    deviation, measured_y = compute_baseline_deviation(
        word_bbox=bbox, baseline_y=500, unit_height=50.0, binary_crop=crop
    )
    # y_bottom = 440 + 50 = 490. diff = |490 - 500| = 10. ratio = 10/50 = 0.20
    assert deviation == 0.20
    assert measured_y == 490


def test_baseline_deviation_ignores_descender_tails():
    """Words with descenders (q, f, g, y, p) must measure the letter-body baseline
    alignment, not the bottom of the descender loop.
    """
    # Crop height 120, width 100.
    # Letter body sits on baseline y=500 (row 50 in crop, bbox_y=450).
    # Letter 'q' has descender extending down to row 110 (y=560).
    crop = np.full((120, 100), 0, dtype=np.uint8)
    # Most columns (x=20..95) have ink ending at row 50:
    crop[10:51, 20:95] = 255
    # Descender column (x=10..15) extends down to row 110:
    crop[10:111, 10:16] = 255

    bbox = (100, 450, 100, 120)
    # Baseline at y=500, unit_height=50.
    deviation, measured_y = compute_baseline_deviation(
        word_bbox=bbox, baseline_y=500, unit_height=50.0, binary_crop=crop
    )
    # Letter body rests at y=450+50=500 -> diff should be <= 0.05, measured_y near 500 (NOT 560!)
    assert deviation <= 0.05
    assert abs(measured_y - 500) <= 2


def test_baseline_deviation_ignores_adjacent_lower_guideline():
    """Words with descenders whose bounding box reaches an adjacent printed ruling line
    below the baseline must not lock onto the lower guideline.
    """
    # Bbox: (100, 450, 100, 120). baseline_y=500 -> baseline_local = 50.
    # unit_height=50.0.
    crop = np.full((120, 100), 0, dtype=np.uint8)

    # Letter body 't-o-d-a' (cols 20..75) rests at row 50:
    crop[10:51, 20:76] = 255
    # Descender 'y' (cols 76..95) extends down to row 110:
    crop[10:111, 76:96] = 255
    # Printed ruling line below baseline at row 110 across ALL columns (cols 0..99):
    crop[108:112, 0:100] = 255

    bbox = (100, 450, 100, 120)
    deviation, measured_y = compute_baseline_deviation(
        word_bbox=bbox, baseline_y=500, unit_height=50.0, binary_crop=crop
    )

    # Resting letter body baseline is at y=500.
    # Should NOT lock onto lower guideline at y=560 (measured_y should be ~500, deviation <= 0.05).
    assert deviation <= 0.05
    assert abs(measured_y - 500) <= 2


@pytest.mark.parametrize(
    ("ink_bottom", "printed_rule", "descender"),
    [
        pytest.param(156, False, False, id="touching-a-faint-rule"),
        pytest.param(156, True, False, id="touching-a-visible-rule"),
        pytest.param(150, True, False, id="floating-above-a-visible-rule"),
        pytest.param(156, True, True, id="touching-with-a-descender"),
        pytest.param(165, True, False, id="resting-below-a-visible-rule"),
    ],
)
def test_baseline_measurement_survives_segmentation(ink_bottom, printed_rule, descender):
    baseline_y = 156
    binary = np.zeros((240, 360), dtype=np.uint8)
    for x in (90, 110, 130, 150):
        cv2.ellipse(binary, (x, ink_bottom - 16), (11, 15), 0, 0, 360, 255, 2)
    if descender:
        cv2.line(binary, (150, 144), (150, 184), 255, 2)
    if printed_rule:
        cv2.line(binary, (15, baseline_y), (345, baseline_y), 255, 3)

    gray = 255 - binary
    deskew = DeskewResult(gray, gray, binary, [baseline_y], [120], [84])
    segmentation = segment_lines_and_words(deskew, validate_script=False)

    assert segmentation.total_word_count == 1
    word = extract_features(segmentation, deskew).lines[0].words[0]
    assert abs(word.measured_baseline_y - ink_bottom) <= 2
    if ink_bottom == baseline_y:
        assert word.baseline_deviation_ratio <= 0.06
    else:
        assert word.baseline_deviation_ratio > 0.10


@pytest.mark.parametrize("unit_height", [35, 36])
def test_baseline_retains_long_horizontal_ink_inside_word(unit_height):
    binary = np.zeros((240, 360), dtype=np.uint8)
    binary[125:144, 80:160] = 255
    binary[143:152, 91] = 255
    binary[151, 89:160] = 255

    deviation, measured_y = measure_word_baseline(binary, (80, 125, 80, 27), 156, unit_height)

    assert measured_y == 151
    assert deviation == 0.14


def test_baseline_ignores_broken_rule_under_floating_ink():
    binary = np.zeros((240, 360), dtype=np.uint8)
    binary[125:150, 80:160] = 255
    binary[156, 15:80] = binary[156, 160:345] = 255
    for x in range(82, 160, 10):
        binary[156, x : x + 8] = 255

    deviation, measured_y = measure_word_baseline(binary, (80, 125, 80, 25), 156, 36)

    assert measured_y == 149
    assert deviation == 0.19


def test_baseline_tracks_local_bowed_printed_rule():
    """Slight paper bow shifts the local printed line below the page-wide median baseline_y."""
    binary = np.zeros((240, 360), dtype=np.uint8)
    local_rule_y = 160
    global_baseline_y = 156
    # Word rests cleanly on the bowed printed rule at y=160
    for x in (90, 110, 130, 150):
        cv2.ellipse(binary, (x, local_rule_y - 16), (11, 16), 0, 0, 360, 255, 2)
    # Printed rule is locally at y=160 (4px below global median 156)
    cv2.line(binary, (15, local_rule_y), (345, local_rule_y), 255, 3)

    deviation, measured_y = measure_word_baseline(
        binary, (78, 127, 86, 35), global_baseline_y, 36.0
    )

    assert abs(measured_y - local_rule_y) <= 1
    assert deviation <= 0.03


def test_baseline_ignores_printed_midline_and_topline_in_letter_gaps():
    """Printed midline and topline in intra-word gaps must not snap baseline deviation to 1.0."""
    topline_y, midline_y, baseline_y = 100, 200, 300
    unit_height = 100.0
    binary = np.zeros((420, 700), dtype=np.uint8)

    # Full-width printed 3-line guidelines in raw deskew.binary
    binary[topline_y - 1 : topline_y + 2, 10:690] = 255
    binary[midline_y - 1 : midline_y + 2, 10:690] = 255
    binary[baseline_y - 1 : baseline_y + 2, 10:690] = 255

    # Thin-stroke cursive word (e.g. detached capital + two letters + wide crossbar) resting
    # cleanly on baseline_y=300: ~35% of bbox columns touch the baseline, ~65% are hollow
    # interiors, letter gaps, or upper crossbar overhang crossed by the printed midline/topline.
    binary[100:301, 100:125] = 255  # Capital stem resting on baseline (25 cols)
    binary[100:110, 100:240] = 255  # Wide top crossbar
    binary[200:301, 210:250] = 255  # Letter 1 body resting on baseline (40 cols)
    binary[200:301, 355:395] = 255  # Letter 2 body resting on baseline (40 cols)
    # 105 / 300 (35%) columns touch baseline; remaining 195 cols (65%) are gap/overhang.

    word_bbox = (100, 100, 300, 201)
    deviation, measured_y = measure_word_baseline(
        binary,
        word_bbox,
        baseline_y,
        unit_height,
        midline_y=midline_y,
        topline_y=topline_y,
    )

    assert abs(measured_y - baseline_y) <= 3
    assert deviation <= 0.05


def test_extract_features_strips_midline_and_topline_for_baseline():
    """Full extract_features pipeline must not let printed midline/topline corrupt baseline."""
    from app.cv.segmentation import LineSegment, SegmentationResult, WordSegment

    topline_y, midline_y, baseline_y = 100, 200, 300
    binary = np.zeros((420, 700), dtype=np.uint8)
    binary[topline_y - 1 : topline_y + 2, 10:690] = 255
    binary[midline_y - 1 : midline_y + 2, 10:690] = 255
    binary[baseline_y - 1 : baseline_y + 2, 10:690] = 255

    # Realistic thin-stroke word with resting stems/bodies across 33% of bbox width and
    # gaps/hollows across 67% of bbox width (where printed midline runs across).
    binary[200:301, 100:135] = 255
    binary[200:301, 230:265] = 255
    binary[200:301, 370:400] = 255
    word_bbox = (100, 100, 300, 201)
    crop = binary[100:301, 100:400]

    deskew = DeskewResult(
        gray=255 - binary,
        denoised=255 - binary,
        binary=binary,
        topline_y=[topline_y],
        midline_y=[midline_y],
        baseline_y=[baseline_y],
    )
    word = WordSegment(word_index=0, bbox=word_bbox, gray_crop=255 - crop, binary_crop=crop)
    line = LineSegment(
        line_index=0,
        row_band=(60, 380),
        topline_y=topline_y,
        midline_y=midline_y,
        baseline_y=baseline_y,
        words=[word],
    )
    measurement = extract_features(SegmentationResult(lines=[line], total_word_count=1), deskew)
    measured = measurement.lines[0].words[0]

    assert abs(measured.measured_baseline_y - baseline_y) <= 3
    assert measured.baseline_deviation_ratio <= 0.05
