import cv2
import numpy as np
import pytest

from app.cv.features.slant import analyze_word_slant, compute_word_slant


def _make_stroke_crop(angle_deg: float, width: int = 100, height: int = 80) -> np.ndarray:
    """Create a binary image crop containing a line at slant angle relative to vertical."""
    crop = np.full((height, width), 255, dtype=np.uint8)

    cx, cy = width // 2, height // 2
    length = 50
    # Angle relative to vertical: vertical is 90 deg. angle_deg adds lean.
    rad = np.radians(90.0 - angle_deg)
    dx = int(length / 2 * np.cos(rad))
    dy = int(length / 2 * np.sin(rad))

    cv2.line(crop, (cx - dx, cy + dy), (cx + dx, cy - dy), 0, 3)
    return crop


def test_slant_vertical_stroke():
    # True vertical stroke (0 deg slant)
    crop = _make_stroke_crop(0.0)
    slant = compute_word_slant(crop, reference_perpendicular_deg=90.0)
    assert abs(slant - 0.0) <= 2.0


def test_slant_right_leaning_stroke():
    # +15 deg rightward lean
    crop = _make_stroke_crop(15.0)
    slant = compute_word_slant(crop, reference_perpendicular_deg=90.0)
    assert abs(slant - 15.0) <= 3.0


def test_slant_left_leaning_stroke():
    # -15 deg leftward lean
    crop = _make_stroke_crop(-15.0)
    slant = compute_word_slant(crop, reference_perpendicular_deg=90.0)
    assert abs(slant - (-15.0)) <= 3.0


def test_slant_fallback_on_blank_or_horizontal_strokes():
    # Blank crop (no strokes)
    blank = np.full((80, 100), 255, dtype=np.uint8)
    assert compute_word_slant(blank) is None

    # Strictly horizontal stroke (filtered out)
    horizontal = np.full((80, 100), 255, dtype=np.uint8)
    cv2.line(horizontal, (10, 40), (90, 40), 0, 3)
    assert compute_word_slant(horizontal) is None


def test_slant_counts_both_edges_of_a_stem_once():
    crop = _make_stroke_crop(15)

    result = analyze_word_slant(crop)

    assert result.segment_count == 1
    assert abs(result.angle_deg - 15) <= 3


@pytest.mark.parametrize("connected", [True, False])
def test_slant_rejoins_a_split_stem_only_when_ink_connects_it(connected):
    crop = np.zeros((170, 180), dtype=np.uint8)
    if connected:
        cv2.line(crop, (80, 15), (80, 155), 255, 5)
        cv2.line(crop, (35, 85), (125, 85), 255, 5)
    else:
        cv2.line(crop, (80, 15), (80, 79), 255, 5)
        cv2.line(crop, (80, 91), (80, 155), 255, 5)

    result = analyze_word_slant(crop, unit_height=95, ink_is_light=True)

    assert result.segment_count == (1 if connected else 2)
    assert abs(result.angle_deg) <= 2


def test_unpaired_edge_is_insufficient_for_a_word_slant():
    crop = np.zeros((130, 180), dtype=np.uint8)
    cv2.fillConvexPoly(crop, np.array([(25, 15), (25, 115), (130, 65)]), 255)

    result = analyze_word_slant(crop, unit_height=90, ink_is_light=True)

    assert result.angle_deg is None
    assert result.segment_count == 0


@pytest.mark.parametrize(("angle_deg", "height"), [(29, 62), (39, 70)])
def test_short_diagonal_connector_does_not_establish_word_slant(angle_deg, height):
    crop = np.zeros((130, 180), dtype=np.uint8)
    dx = round(height * np.tan(np.radians(angle_deg)))
    cv2.line(crop, (35, 104), (35 + dx, 104 - height), 255, 5)

    result = analyze_word_slant(crop, unit_height=100, ink_is_light=True)

    assert result.angle_deg is None
    assert result.segment_count == 0


def test_sustained_steep_stem_is_measured():
    crop = np.zeros((130, 180), dtype=np.uint8)
    cv2.line(crop, (40, 112), (121, 12), 255, 5)

    result = analyze_word_slant(crop, unit_height=100, ink_is_light=True)

    assert result.segment_count == 1
    assert abs(result.angle_deg - 39) <= 2


def test_slant_with_pipeline_inverted_crop():
    """Pipeline binary crops use THRESH_BINARY_INV (paper=0, ink=255)."""
    # Create inverted binary crop with 15 deg lean
    crop = np.full((80, 100), 0, dtype=np.uint8)
    cx, cy = 50, 40
    length = 50
    rad = np.radians(90.0 - 15.0)
    dx = int(length / 2 * np.cos(rad))
    dy = int(length / 2 * np.sin(rad))
    cv2.line(crop, (cx - dx, cy + dy), (cx + dx, cy - dy), 255, 3)

    slant = compute_word_slant(crop, reference_perpendicular_deg=90.0)
    assert abs(slant - 15.0) <= 3.0


def _stems_with_short_fragments(angle: float, thickness: int = 5) -> np.ndarray:
    crop = np.zeros((180, 380), dtype=np.uint8)
    for index in range(3):
        x = 65 + index * 100
        dx = round(95 * np.tan(np.radians(angle)))
        cv2.line(crop, (x + dx, 25), (x, 120), 255, thickness)
    for index in range(8):
        x = 15 + index * 40
        cv2.line(crop, (x, 148), (x + 14, 162), 255, 3)
    return crop


@pytest.mark.parametrize("angle", [-30.0, 0.0, 15.0, 30.0])
def test_short_diagonal_fragments_do_not_override_sustained_stems(angle):
    measured = compute_word_slant(_stems_with_short_fragments(angle))
    assert measured is not None
    assert abs(measured - angle) <= 3.0


def test_slant_uses_reference_perpendicular():
    # The same image stroke is 15 degrees from image vertical, 25 from an 80-degree reference.
    measured = compute_word_slant(_make_stroke_crop(15), reference_perpendicular_deg=80)
    assert measured is not None
    assert abs(measured - 25.0) <= 3.0


@pytest.mark.parametrize("scale", [0.5, 1.0, 2.0])
@pytest.mark.parametrize("thickness", [2, 5, 10])
def test_stem_measurement_is_stable_across_scale_and_pen_width(scale, thickness):
    crop = _stems_with_short_fragments(15, thickness)
    crop = cv2.resize(crop, None, fx=scale, fy=scale, interpolation=cv2.INTER_NEAREST)
    result = analyze_word_slant(crop, unit_height=95 * scale, ink_is_light=True)
    assert result.angle_deg is not None
    assert abs(result.angle_deg - 15) <= 2
    assert result.segment_count >= 2


@pytest.mark.parametrize(
    "angles, minimum_std, maximum_std",
    [
        ([12, 12, 12, 12], 0, 2),
        ([-30, 30, -30, 30], 25, 35),
    ],
)
def test_stroke_consistency_is_separate_from_mean_lean(angles, minimum_std, maximum_std):
    crop = np.zeros((130, 450), dtype=np.uint8)
    for index, angle in enumerate(angles):
        x = index * 95 + 70
        dx = round(80 * np.tan(np.radians(angle)))
        cv2.line(crop, (x + dx, 20), (x, 100), 255, 4)
    result = analyze_word_slant(crop, unit_height=80, ink_is_light=True)
    assert result.std_deg is not None
    assert minimum_std <= result.std_deg <= maximum_std
    if minimum_std > 0:
        assert abs(result.angle_deg) <= 2


@pytest.mark.parametrize("thickness", [2, 5, 12])
def test_round_loops_without_sustained_stems_are_unmeasurable(thickness):
    crop = np.zeros((100, 200), dtype=np.uint8)
    for x in (50, 130):
        cv2.ellipse(crop, (x, 50), (30, 30), 0, 0, 360, 255, thickness)
    result = analyze_word_slant(crop, unit_height=60, ink_is_light=True)
    assert result.angle_deg is None
    assert result.std_deg is None
    assert result.segment_count == 0


def test_tight_pipeline_crop_uses_known_ink_polarity():
    crop = np.full((80, 12), 255, dtype=np.uint8)
    result = analyze_word_slant(crop, unit_height=40, ink_is_light=True)
    assert result.angle_deg is not None
    assert abs(result.angle_deg) <= 2


def test_rule_suppression_preserves_crossing_stem_orientation():
    crop = np.zeros((140, 300), dtype=np.uint8)
    for x in (50, 130, 210):
        cv2.line(crop, (x + 25, 15), (x, 110), 255, 4)
    for row in (30, 110):
        cv2.line(crop, (0, row), (299, row), 255, 3)
    result = analyze_word_slant(crop, unit_height=80, guideline_rows=(30, 110), ink_is_light=True)
    assert result.angle_deg is not None
    assert abs(result.angle_deg - 15) <= 2
    assert result.std_deg <= 2


def test_tapered_paired_stem_is_measured():
    """Slight pen-pressure taper (~10 deg edge angle diff) still pairs as a valid stem."""
    crop = np.zeros((150, 200), dtype=np.uint8)
    # 15 deg forward stem tapering from 4px wide at top to 14px wide at bottom (~10 deg diff)
    poly = np.array([(98, 25), (102, 25), (88, 95), (74, 95)], dtype=np.int32)
    cv2.fillConvexPoly(crop, poly, 255)

    result = analyze_word_slant(crop, unit_height=100, ink_is_light=True)

    assert result.angle_deg is not None
    assert abs(result.angle_deg - 15) <= 4
    assert result.segment_count == 1


def test_moderate_core_stem_with_paired_edges_is_measured():
    """Smaller cursive stems (~45% of guideline unit) with parallel edges still support slant."""
    crop = np.zeros((130, 180), dtype=np.uint8)
    height = 45
    dx = round(height * np.tan(np.radians(12.0)))
    cv2.line(crop, (80 + dx, 35), (80, 35 + height), 255, 5)

    result = analyze_word_slant(crop, unit_height=100, ink_is_light=True)

    assert result.angle_deg is not None
    assert abs(result.angle_deg - 12) <= 3
    assert result.segment_count == 1


def test_extract_features_weights_word_slant_by_stem_count():
    """A single 1-stem outlier word must not overpower multi-stem words in sheet slant stats."""
    from app.cv.features import extract_features
    from app.cv.guide_lines import DeskewResult
    from app.cv.segmentation import LineSegment, SegmentationResult, WordSegment

    def _make_word_crop(angles: list[float]) -> np.ndarray:
        width = max(140, len(angles) * 70 + 80)
        crop = np.zeros((160, width), dtype=np.uint8)
        for idx, angle in enumerate(angles):
            x = 55 + idx * 65
            height = 95
            dx = round(height * np.tan(np.radians(angle)))
            cv2.line(crop, (x + dx, 25), (x, 25 + height), 255, 5)
        return crop

    crop0 = _make_word_crop([14.0, 14.0, 14.0, 14.0, 14.0])
    crop1 = _make_word_crop([14.0, 14.0, 14.0, 14.0, 14.0])
    crop2 = _make_word_crop([-24.0])

    canvas_w = crop0.shape[1] + crop1.shape[1] + crop2.shape[1] + 200
    binary = np.zeros((320, canvas_w), dtype=np.uint8)
    x0 = 40
    x1 = x0 + crop0.shape[1] + 40
    x2 = x1 + crop1.shape[1] + 40
    binary[60 : 60 + 160, x0 : x0 + crop0.shape[1]] = crop0
    binary[60 : 60 + 160, x1 : x1 + crop1.shape[1]] = crop1
    binary[60 : 60 + 160, x2 : x2 + crop2.shape[1]] = crop2

    deskew = DeskewResult(
        gray=255 - binary,
        denoised=255 - binary,
        binary=binary,
        topline_y=[60],
        midline_y=[120],
        baseline_y=[220],
    )
    words = [
        WordSegment(
            word_index=0,
            bbox=(x0, 60, crop0.shape[1], 160),
            gray_crop=255 - crop0,
            binary_crop=crop0,
        ),
        WordSegment(
            word_index=1,
            bbox=(x1, 60, crop1.shape[1], 160),
            gray_crop=255 - crop1,
            binary_crop=crop1,
        ),
        WordSegment(
            word_index=2,
            bbox=(x2, 60, crop2.shape[1], 160),
            gray_crop=255 - crop2,
            binary_crop=crop2,
        ),
    ]
    line = LineSegment(
        line_index=0,
        row_band=(20, 280),
        topline_y=60,
        midline_y=120,
        baseline_y=220,
        words=words,
    )
    measurement = extract_features(SegmentationResult(lines=[line], total_word_count=3), deskew)
    slant = measurement.aggregate.slant
    assert slant.mean is not None and slant.std is not None
    assert slant.mean >= 8.0
    assert slant.std <= 14.0


def test_thin_pencil_stems_recover_slant():
    """Ultra-thin 1px slanted pencil strokes on high-res crops must still recover slant."""
    # 1px wide strokes on unit_height=120 -> <1px wide after scaling to 64px without thickening
    crop = np.zeros((180, 260), dtype=np.uint8)
    for x in (60, 125, 190):
        dx = round(85 * np.tan(np.radians(15.0)))
        cv2.line(crop, (x + dx, 40), (x, 125), 255, 1)

    result = analyze_word_slant(crop, unit_height=120.0, ink_is_light=True)
    assert result.angle_deg is not None
    assert abs(result.angle_deg - 15.0) <= 4.0
    assert result.segment_count >= 2


def test_core_stems_ending_at_guidelines_are_not_trimmed_below_threshold():
    """Short core-zone stems that terminate right on printed midline/baseline keep full height."""
    # unit_height=100, midline=30, baseline=130. Core stems are 44px tall (rows 86..130, 0.44x)
    # touching the printed baseline without crossing below it.
    crop = np.zeros((160, 260), dtype=np.uint8)
    cv2.line(crop, (0, 30), (259, 30), 255, 4)  # printed midline
    cv2.line(crop, (0, 130), (259, 130), 255, 4)  # printed baseline
    for x in (60, 120, 180):
        dx = round(43 * np.tan(np.radians(14.0)))
        cv2.line(crop, (x + dx, 87), (x, 130), 255, 5)

    result = analyze_word_slant(
        crop,
        unit_height=100.0,
        guideline_rows=(30, 130),
        ink_is_light=True,
    )
    assert result.angle_deg is not None
    assert abs(result.angle_deg - 14.0) <= 4.0
    assert result.segment_count >= 2


def test_wobbly_curved_cursive_recovers_slant_via_shear_fallback():
    """Curved slanted cursive loops/arcs (like 'moon'/'ceeo') that defeat LSD recover slant."""
    crop = np.zeros((160, 340), dtype=np.uint8)
    # 4 narrow cursive ovals leaning forward at +16 deg (major axis tilted right at top):
    # OpenCV ellipse angle rotates clockwise from +x, so vertical oval leaning +16 deg right
    # at top has minor_axis horizontal (12), major_axis vertical (38), angle=+16 deg.
    for cx in (55, 125, 195, 265):
        cv2.ellipse(crop, (cx, 80), (13, 38), 16.0, 0, 360, 255, 4)

    result = analyze_word_slant(crop, unit_height=100.0, ink_is_light=True)
    assert result.angle_deg is not None
    assert abs(result.angle_deg - 16.0) <= 5.0
    assert result.segment_count >= 2
