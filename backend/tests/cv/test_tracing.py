import numpy as np

from app.cv.tracing import (
    extract_stroke_svg_paths,
    morphological_skeleton,
    segment_word_letter_zones,
)


def test_morphological_skeleton_basic():
    # 5x5 image with a cross in the center
    img = np.zeros((7, 7), dtype=np.uint8)
    img[1:6, 3] = 255
    img[3, 1:6] = 255

    skel = morphological_skeleton(img)
    assert skel is not None
    assert skel.shape == img.shape
    assert np.any(skel > 0)


def test_extract_stroke_svg_paths_empty():
    assert extract_stroke_svg_paths(np.zeros((0, 0), dtype=np.uint8), [0, 0, 100, 50]) == []


def test_extract_stroke_svg_paths_valid():
    img = np.zeros((40, 100), dtype=np.uint8)
    # Draw a diagonal line simulating a pen stroke
    for i in range(5, 35):
        img[i, i * 2] = 255
        img[i, i * 2 + 1] = 255

    paths = extract_stroke_svg_paths(img, [100, 200, 200, 80])
    assert isinstance(paths, list)
    assert len(paths) > 0
    assert paths[0].startswith("M ")
    assert "L " in paths[0]


def test_segment_word_letter_zones():
    img = np.zeros((40, 120), dtype=np.uint8)
    img[10:30, 10:110] = 255

    zones = segment_word_letter_zones(img, [50, 100, 200, 50], expected_text="cat")
    assert len(zones) == 3
    assert zones[0].char == "c"
    assert zones[1].char == "a"
    assert zones[2].char == "t"
    assert zones[0].bbox[0] >= 50


def test_suppress_guidelines_preserving_strokes():
    from app.cv.tracing import suppress_guidelines_preserving_strokes

    img = np.zeros((40, 100), dtype=np.uint8)
    # Horizontal guideline across row y=20 (canvas y=220, bbox y0=200)
    img[20, :] = 255
    # Vertical stroke crossing guideline at x=50 (y from 5 to 35)
    img[5:35, 50] = 255

    cleaned = suppress_guidelines_preserving_strokes(img, [100, 200, 100, 40], guideline_ys=[220])

    # Isolated horizontal guideline at x=10 should be removed (0)
    assert cleaned[20, 10] == 0
    # Crossing vertical stroke at x=50 should be preserved (255)
    assert cleaned[20, 50] == 255
    assert cleaned[10, 50] == 255


def test_extract_stroke_svg_paths_with_guideline_suppression():
    img = np.zeros((40, 100), dtype=np.uint8)
    # Horizontal guideline across row y=20 (canvas y=220, bbox y0=200)
    img[20, :] = 255
    # Vertical stroke crossing guideline at x=50 (y from 5 to 35)
    img[5:35, 50] = 255

    paths = extract_stroke_svg_paths(img, [100, 200, 100, 40], guideline_ys=[220])
    # Should extract stroke paths (for vertical stroke) but not a long horizontal path
    assert isinstance(paths, list)
    # Ensure no path spans across the full width x=0 to x=99 at y=220
    for p in paths:
        assert "M 100 220 L 199 220" not in p


def test_segment_word_letter_zones_uses_character_width_priors():
    """Without CTC probs, wide letters like 'm' get wider zones than narrow 'i' or '.'."""
    img = np.zeros((40, 200), dtype=np.uint8)
    img[10:30, 10:190] = 255

    zones = segment_word_letter_zones(img, [0, 0, 200, 40], expected_text="mit.")
    assert len(zones) == 4
    assert [z.char for z in zones] == ["m", "i", "t", "."]
    assert zones[0].bbox[2] > zones[2].bbox[2] > zones[1].bbox[2]
    assert zones[0].bbox[2] > zones[3].bbox[2] * 2


def test_segment_word_letter_zones_uses_ctc_probs_and_populates_peak_t():
    """When CTC probs are provided, zones use forced alignment and populate peak_t."""
    from app.ml.htr import DEFAULT_VOCABULARY

    img = np.zeros((40, 160), dtype=np.uint8)
    img[10:30, 5:155] = 255

    vocab = DEFAULT_VOCABULARY
    num_classes = len(vocab) + 1
    blank_idx = num_classes - 1
    probs = np.full((32, num_classes), 0.001, dtype=np.float32)

    t_idx = vocab.index("t")
    h_idx = vocab.index("h")
    e_idx = vocab.index("e")

    # Place 't' early (0..4), 'h' wide (6..18), 'e' late (20..25), pad 26..31
    probs[0:5, t_idx] = 0.90
    probs[5, blank_idx] = 0.90
    probs[6:19, h_idx] = 0.90
    probs[19, blank_idx] = 0.90
    probs[20:26, e_idx] = 0.90
    probs[26:32, blank_idx] = 0.90

    zones = segment_word_letter_zones(
        img,
        [100, 200, 160, 40],
        expected_text="the",
        ctc_probs=probs,
        effective_width_ratio=26.0 / 32.0,
    )
    assert len(zones) == 3
    assert [z.char for z in zones] == ["t", "h", "e"]
    # 'h' spans ~13 frames while 't' spans ~5 frames -> 'h' box must be clearly wider
    assert zones[1].bbox[2] > zones[0].bbox[2] * 1.5
    assert all(z.peak_t is not None for z in zones)
    assert zones[0].peak_t < zones[1].peak_t < zones[2].peak_t
    assert all(z.confidence is not None and z.confidence >= 0.8 for z in zones)
