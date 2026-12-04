import pytest

from app.cv.pipeline import CVPipelineResult, run_cv_pipeline
from app.cv.quality_gate import QualityGateRejection
from app.cv.segmentation import PostSegmentationRejection
from tests.synthetic import (
    make_blurry_image,
    make_off_guidelines_worksheet,
    make_printed_worksheet,
    make_segmented_worksheet,
    make_unruled_worksheet,
)


def test_run_cv_pipeline_success():
    # Use stems narrow enough to qualify as slant evidence as well as segmenting into six words.
    img_bytes = make_segmented_worksheet(num_lines=2, words_per_line=3, letter_width=17)
    result = run_cv_pipeline(img_bytes, expected_word_count=6)

    assert isinstance(result, CVPipelineResult)
    assert len(result.word_crops) == 6
    assert len(result.measurement.guide_lines.baseline_y) == 2
    assert len(result.measurement.lines) == 2
    assert abs(result.measurement.aggregate.slant.mean) <= 5.0
    assert result.measurement.aggregate.size_consistency.mean > 0.0

    # Ensure serialization to JSON dictionary works
    meas_dict = result.measurement.to_dict()
    assert "guide_lines" in meas_dict
    assert "lines" in meas_dict
    assert "aggregate" in meas_dict
    assert len(meas_dict["lines"][0]["words"]) == 3


def test_run_cv_pipeline_fails_quality_gate():
    # Blurry image should trigger QualityGateRejection at Stage 1
    blurry_bytes = make_blurry_image()
    with pytest.raises(QualityGateRejection):
        run_cv_pipeline(blurry_bytes)


def test_run_cv_pipeline_fails_post_segmentation_gate():
    # Segmented worksheet has 6 words, but asking for 100 expected words -> triggers rejection
    img_bytes = make_segmented_worksheet(num_lines=2, words_per_line=3)
    with pytest.raises(PostSegmentationRejection):
        run_cv_pipeline(img_bytes, expected_word_count=100)


def test_run_cv_pipeline_fails_script_guard():
    # Printed worksheet triggers QUALITY_GATE_SCRIPT_NOT_CURSIVE
    img_bytes = make_printed_worksheet(num_lines=2, words_per_line=3)
    with pytest.raises(PostSegmentationRejection) as exc_info:
        run_cv_pipeline(img_bytes, expected_word_count=6)

    assert exc_info.value.code == "QUALITY_GATE_SCRIPT_NOT_CURSIVE"


def test_run_cv_pipeline_fails_no_guidelines():
    # Unruled worksheet with cursive handwriting triggers QUALITY_GATE_NO_GUIDELINES
    img_bytes = make_unruled_worksheet(words_count=3)
    with pytest.raises(PostSegmentationRejection) as exc_info:
        run_cv_pipeline(img_bytes, expected_word_count=3)

    assert exc_info.value.code == "QUALITY_GATE_NO_GUIDELINES"
    assert "No 3-line penmanship guidelines detected" in exc_info.value.message


def test_run_cv_pipeline_fails_off_guidelines():
    # Worksheet with 3-line guidelines, but writing in the margin
    # triggers QUALITY_GATE_OFF_GUIDELINES
    img_bytes = make_off_guidelines_worksheet(words_count=3)
    with pytest.raises(PostSegmentationRejection) as exc_info:
        run_cv_pipeline(img_bytes, expected_word_count=3)

    assert exc_info.value.code == "QUALITY_GATE_OFF_GUIDELINES"
    assert "outside the 3-line guidelines" in exc_info.value.message


def test_run_cv_pipeline_accepts_target_text_and_skips_transcribe_fn_on_exact_match():
    """Happy-path scans matching target_text word count never invoke transcribe_fn."""
    img_bytes = make_segmented_worksheet(num_lines=2, words_per_line=3, letter_width=17)
    called = False

    def fail_if_called(_gray, _mask):
        nonlocal called
        called = True
        return "unexpected"

    result = run_cv_pipeline(
        img_bytes,
        target_text="the quick brown fox jumps high",
        transcribe_fn=fail_if_called,
    )
    assert len(result.word_crops) == 6
    assert called is False


def test_run_cv_pipeline_populates_detected_text_on_mismatch_rejection():
    """Borderline mismatch (|3 - 1| == 2) populates PostSegmentationRejection.detected_text."""
    img_bytes = make_segmented_worksheet(num_lines=1, words_per_line=3, letter_width=17)
    labels = iter(["alpha", "beta", "gamma", "alpha", "beta", "gamma"])

    def fake_transcribe(_gray, _mask):
        return next(labels, "other")

    with pytest.raises(PostSegmentationRejection) as exc_info:
        run_cv_pipeline(
            img_bytes,
            target_text="solitary",
            transcribe_fn=fake_transcribe,
        )

    assert exc_info.value.code == "SEGMENTATION_COUNT_MISMATCH"
    assert exc_info.value.expected_words == 1
    assert exc_info.value.detected_words in (2, 3)
    assert exc_info.value.detected_text is not None
    assert "alpha" in exc_info.value.detected_text
