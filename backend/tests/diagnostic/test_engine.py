import pytest

from app.diagnostic.engine import generate_diagnostic_overlay


def make_sample_raw_output():
    return {
        "guide_lines": {
            "baseline_y": [420, 680],
            "midline_y": [360, 620],
            "topline_y": [300, 560],
        },
        "lines": [
            {
                "line_index": 0,
                "words": [
                    {
                        "word_index": 0,
                        "bbox": [50, 360, 80, 60],
                        "slant_deg": 12.0,
                        "baseline_deviation_ratio": 0.04,
                        "size_ratio": 0.95,
                        "letter_formation_score": 82.0,
                        "measured_baseline_y": 420,
                    },
                    {
                        "word_index": 1,
                        "bbox": [180, 350, 100, 75],
                        "slant_deg": 34.0,  # Outlier
                        "baseline_deviation_ratio": 0.16,  # Outlier
                        "size_ratio": 1.35,  # Outlier
                        "letter_formation_score": 45.0,  # Outlier
                    },
                ],
                "word_gaps": [3.6],  # Outlier gap
                "intra_word_gaps": [0.3],
            }
        ],
        "aggregate": {
            "slant": {"mean": 23.0, "std": 11.0},
            "word_spacing": {"mean": 3.6, "std": 0.0},
            "letter_spacing": {"mean": 0.3, "std": 0.0},
            "baseline_deviation": {"mean": 0.10, "std": 0.06},
            "size_consistency": {"mean": 1.15, "std": 0.20},
            "letter_formation": {"mean": 63.5, "std": 18.5},
        },
    }


def test_generate_diagnostic_overlay_structure():
    raw_output = make_sample_raw_output()
    overlay = generate_diagnostic_overlay(raw_output)

    assert "summary" in overlay
    assert "baseline" in overlay
    assert "spacing" in overlay
    assert "size" in overlay
    assert "slant" in overlay
    assert "letter_formation" in overlay

    # Check baseline
    assert len(overlay["baseline"]["guide_lines"]["baseline_y"]) == 2
    assert len(overlay["baseline"]["annotations"]) == 2
    assert overlay["baseline"]["annotations"][0]["severity"] == "normal"
    assert overlay["baseline"]["annotations"][0]["measured_y"] == 420
    assert overlay["baseline"]["annotations"][1]["severity"] == "needs_attention"
    assert overlay["baseline"]["annotations"][1]["measured_y"] is None

    # Check spacing
    assert len(overlay["spacing"]["annotations"]) == 1
    assert overlay["spacing"]["annotations"][0]["severity"] == "needs_attention"

    # Check slant
    assert overlay["slant"]["annotations"][1]["severity"] == "needs_attention"

    # Check letter formation
    assert overlay["letter_formation"]["annotations"][1]["severity"] == "needs_attention"

    # Check summary count
    assert overlay["summary"]["attention_item_count"] >= 4


def test_generate_diagnostic_overlay_resilient_on_empty_input():
    empty_raw = {"guide_lines": {}, "lines": []}
    overlay = generate_diagnostic_overlay(empty_raw)
    assert overlay["summary"]["attention_item_count"] == 0
    assert overlay["summary"]["weakest_criterion"] == "none"
    assert len(overlay["baseline"]["annotations"]) == 0


@pytest.mark.parametrize(
    ("measured_y", "direction"),
    [(410, "above"), (430, "below"), (None, None)],
)
def test_baseline_diagnostic_uses_the_measured_direction(measured_y, direction):
    raw_output = make_sample_raw_output()
    word = raw_output["lines"][0]["words"][1]
    word["measured_baseline_y"] = measured_y

    annotation = generate_diagnostic_overlay(raw_output)["baseline"]["annotations"][1]

    assert annotation["severity"] == "needs_attention"
    assert annotation["deviation_ratio"] == 0.16
    if direction is None:
        assert "above" not in annotation["note"] and "below" not in annotation["note"]
    else:
        assert f"{direction} the baseline" in annotation["note"]


def test_diagnostic_engine_passes_saliency_polygons_to_formation_annotation():
    raw_output = {
        "guide_lines": {"baseline_y": [100], "midline_y": [80], "topline_y": [60]},
        "lines": [
            {
                "line_index": 0,
                "words": [
                    {
                        "word_index": 0,
                        "bbox": [50, 70, 80, 40],
                        "letter_formation_score": 45.0,
                        "saliency_polygons": [[[60, 80], [70, 80], [65, 95]]],
                    }
                ],
            }
        ],
    }

    overlay = generate_diagnostic_overlay(raw_output)
    formation = overlay["letter_formation"]["annotations"]

    assert len(formation) == 1
    assert formation[0]["saliency_polygons"] == [[[60, 80], [70, 80], [65, 95]]]
    assert formation[0]["severity"] == "needs_attention"


def test_slant_inter_word_outlier_detection_in_line():
    """Matches the user's scenario: [9°, 1°, 3°, 26°] on one line."""
    raw_output = {
        "guide_lines": {"baseline_y": [400], "midline_y": [350], "topline_y": [300]},
        "lines": [
            {
                "line_index": 0,
                "words": [
                    {"word_index": 0, "bbox": [10, 340, 40, 60], "slant_deg": 9.0},
                    {"word_index": 1, "bbox": [60, 340, 50, 60], "slant_deg": 1.0},
                    {"word_index": 2, "bbox": [120, 340, 45, 60], "slant_deg": 3.0},
                    {"word_index": 3, "bbox": [180, 340, 45, 60], "slant_deg": 26.0},
                ],
            }
        ],
    }

    overlay = generate_diagnostic_overlay(raw_output)
    slant_ann = overlay["slant"]["annotations"]

    assert len(slant_ann) == 4
    # The first 3 are close to the line median (6.0°)
    assert slant_ann[0]["severity"] == "normal"
    assert slant_ann[1]["severity"] == "normal"
    assert slant_ann[2]["severity"] == "normal"

    # Word 3 (26.0°) deviates sharply (> 6° from median 6.0°) on a high-variance line
    assert slant_ann[3]["severity"] == "needs_attention"
    assert "irregular slant" in slant_ann[3]["note"].lower()
    assert "deviates" in slant_ann[3]["note"].lower()


def test_unmeasurable_slant_does_not_create_an_upright_annotation():
    raw = {"lines": [{"words": [{"bbox": [10, 10, 60, 40], "slant_deg": None}]}]}
    overlay = generate_diagnostic_overlay(raw)
    assert overlay["slant"]["annotations"] == []
    # Other criteria still receive the same word.
    assert len(overlay["baseline"]["annotations"]) == 1


def test_mixed_strokes_are_flagged_even_when_word_means_are_identical():
    raw = {
        "lines": [
            {
                "words": [
                    {
                        "word_index": 0,
                        "bbox": [10, 10, 60, 80],
                        "slant_deg": 0,
                        "slant_std_deg": 30,
                    },
                    {
                        "word_index": 1,
                        "bbox": [100, 10, 60, 80],
                        "slant_deg": 0,
                        "slant_std_deg": 0.5,
                    },
                ]
            }
        ]
    }
    annotations = generate_diagnostic_overlay(raw)["slant"]["annotations"]
    assert annotations[0]["severity"] == "needs_attention"
    assert "within-word" in annotations[0]["note"]
    assert annotations[1]["severity"] == "normal"


def test_single_word_sets_spacing_not_applicable_reason():
    raw_output = {
        "guide_lines": {"baseline_y": [420], "midline_y": [360], "topline_y": [300]},
        "lines": [
            {
                "line_index": 0,
                "words": [
                    {
                        "word_index": 0,
                        "bbox": [50, 360, 120, 60],
                        "slant_deg": 12.0,
                        "baseline_deviation_ratio": 0.02,
                        "size_ratio": 1.0,
                        "letter_formation_score": 85.0,
                    }
                ],
                "word_gaps": [],
                "intra_word_gaps": [0.2],
            }
        ],
    }

    overlay = generate_diagnostic_overlay(raw_output)
    assert overlay["spacing"]["annotations"] == []
    assert overlay["spacing"]["not_applicable_reason"] is not None
    assert "Single-word" in overlay["spacing"]["not_applicable_reason"]
    assert "\u2014" not in overlay["spacing"]["not_applicable_reason"]


def test_multi_word_has_no_spacing_not_applicable_reason():
    overlay = generate_diagnostic_overlay(make_sample_raw_output())
    assert overlay["spacing"]["not_applicable_reason"] is None


def test_orphan_word_gaps_beyond_word_pairs_are_ignored():
    """Orphan trailing gaps in historical raw_output must not render (0, 0) phantom alerts."""
    raw_output = make_sample_raw_output()
    # Two words have only 1 real inter-word gap; second gap is an orphan trailing gap.
    raw_output["lines"][0]["word_gaps"] = [1.6, 0.8]

    overlay = generate_diagnostic_overlay(raw_output)
    annotations = overlay["spacing"]["annotations"]

    assert len(annotations) == 1
    assert annotations[0]["gap_ratio"] == 1.6
    assert annotations[0]["severity"] == "normal"
    assert annotations[0]["x1"] > 0 and annotations[0]["y"] > 0
