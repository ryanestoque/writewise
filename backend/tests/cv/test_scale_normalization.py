"""Scale normalization: word detection must not depend on how many pixels the
writing occupies (camera distance, lens, sensor resolution). CV_PIPELINE §3a.
"""

import cv2
import numpy as np
import pytest

from app.cv.pipeline import (
    CANONICAL_UNIT_HEIGHT_PX,
    MAX_WORKING_LONG_SIDE_PX,
    choose_scale_factor,
    run_cv_pipeline,
)
from tests.synthetic import make_scaled_segmented_worksheet

# 0.5 -> 30 px unit with 1 px rulings (far shot / low detail), 0.8 -> 48 px,
# 1.0 -> 60 px, 2.0 -> 120 px (close-up / high-res)
_SCALES = [0.5, 0.8, 1.0, 2.0]


@pytest.mark.parametrize("scale", _SCALES)
def test_word_count_is_independent_of_writing_scale(scale):
    img_bytes = make_scaled_segmented_worksheet(scale=scale, num_lines=2, words_per_line=3)

    result = run_cv_pipeline(img_bytes, expected_word_count=None)

    assert len(result.measurement.guide_lines.baseline_y) == 2
    assert len(result.word_crops) == 6


def _stored_image(img_bytes: bytes, result) -> np.ndarray:
    """The image the API persists: normalized bytes if produced, else the input."""
    data = result.normalized_image_bytes or img_bytes
    return cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)


@pytest.mark.parametrize("scale", _SCALES)
def test_pipeline_runs_at_canonical_unit_height(scale):
    img_bytes = make_scaled_segmented_worksheet(scale=scale)

    result = run_cv_pipeline(img_bytes)

    guides = result.measurement.guide_lines
    units = [b - m for m, b in zip(guides.midline_y, guides.baseline_y)]
    assert units
    stored = _stored_image(img_bytes, result)
    assert max(stored.shape[:2]) <= MAX_WORKING_LONG_SIDE_PX
    unit = float(np.median(units))
    if max(stored.shape[:2]) < MAX_WORKING_LONG_SIDE_PX * 0.98:
        assert unit == pytest.approx(CANONICAL_UNIT_HEIGHT_PX, rel=0.12)
    else:
        # Pixel budget bound the upscale: still enlarged toward canonical, never past it.
        assert 60 * scale < unit < CANONICAL_UNIT_HEIGHT_PX * 1.12


@pytest.mark.parametrize("scale", _SCALES)
def test_bboxes_match_stored_image_pixels(scale):
    """Overlays draw bboxes on the stored image; both must share one pixel grid."""
    img_bytes = make_scaled_segmented_worksheet(scale=scale)

    result = run_cv_pipeline(img_bytes)

    h, w = _stored_image(img_bytes, result).shape[:2]
    assert result.word_crops
    for line in result.measurement.lines:
        for word in line.words:
            x, y, bw, bh = word.bbox
            assert 0 <= x and x + bw <= w
            assert 0 <= y and y + bh <= h
    for gy in result.measurement.guide_lines.baseline_y:
        assert 0 <= gy < h


def test_choose_scale_factor_targets_canonical_unit():
    assert choose_scale_factor([50, 50, 52]) == pytest.approx(CANONICAL_UNIT_HEIGHT_PX / 50)


def test_choose_scale_factor_skips_near_identity():
    assert choose_scale_factor([CANONICAL_UNIT_HEIGHT_PX * 1.05]) == 1.0


def test_choose_scale_factor_without_guidelines_is_identity():
    assert choose_scale_factor([]) == 1.0


@pytest.mark.parametrize(("unit", "expected"), [(5, 3.0), (2000, 0.33)])
def test_choose_scale_factor_is_clamped(unit, expected):
    assert choose_scale_factor([unit]) == pytest.approx(expected)


def test_choose_scale_factor_respects_pixel_budget():
    # 30 px unit wants 3.33x, but a 3000 px long side may only grow to the budget.
    factor = choose_scale_factor([30], image_shape=(3000, 2400))
    assert factor == pytest.approx(MAX_WORKING_LONG_SIDE_PX / 3000)


def test_choose_scale_factor_budget_never_forces_downscale_of_small_text():
    # Already over budget with small text: leave it alone rather than shrink it further.
    assert choose_scale_factor([40], image_shape=(6000, 4500)) == 1.0


def test_normalized_image_bytes_contains_no_exif():
    """Hard rule 3: re-encoded normalized images must carry no EXIF metadata."""
    from io import BytesIO

    from PIL import Image

    img_bytes = make_scaled_segmented_worksheet(scale=1.0)
    result = run_cv_pipeline(img_bytes)

    assert result.normalized_image_bytes is not None
    with Image.open(BytesIO(result.normalized_image_bytes)) as img:
        assert len(img.getexif()) == 0


def test_pass2_guideline_loss_falls_back_to_pass1(monkeypatch):
    """If the resized second pass loses guidelines, pipeline falls back to pass 1."""
    import app.cv.pipeline as pipeline_mod
    from app.cv.guide_lines import DeskewResult

    real_detect = pipeline_mod.detect_and_deskew
    calls = 0

    def flaky_detect(prep):
        nonlocal calls
        calls += 1
        if calls == 2:
            return DeskewResult(
                gray=prep.gray,
                denoised=prep.denoised,
                binary=prep.binary,
                baseline_y=[],
                midline_y=[],
                topline_y=[],
                color=prep.color,
            )
        return real_detect(prep)

    monkeypatch.setattr(pipeline_mod, "detect_and_deskew", flaky_detect)

    img_bytes = make_scaled_segmented_worksheet(scale=1.0, num_lines=2, words_per_line=3)
    result = run_cv_pipeline(img_bytes, expected_word_count=6)

    assert calls == 2
    assert len(result.word_crops) == 6
    assert len(result.measurement.guide_lines.baseline_y) == 2
    # Fell back to pass 1 (unresized, unrotated), so no replacement bytes needed.
    assert result.normalized_image_bytes is None
