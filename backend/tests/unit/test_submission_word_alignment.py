"""Unit tests for submission word annotation alignment and CTC letter-zone wiring."""

import numpy as np

from app.ml.models import LetterFormationResult, WordFormationScore


def test_annotate_raw_output_words_prevents_domino_shift_and_wires_ctc_zones():
    from app.api.submissions import _annotate_raw_output_words
    from app.ml.htr import DEFAULT_VOCABULARY

    vocab = DEFAULT_VOCABULARY
    num_classes = len(vocab) + 1
    blank_idx = num_classes - 1

    # Synthetic CTC probs for "brown" (crop 1) and "fox" (crop 2)
    def _make_probs(word: str) -> np.ndarray:
        probs = np.full((32, num_classes), 0.001, dtype=np.float32)
        t = 0
        for ch in word:
            idx = vocab.index(ch)
            probs[t : t + 3, idx] = 0.90
            probs[t + 3, blank_idx] = 0.90
            t += 4
        if t < 32:
            probs[t:, blank_idx] = 0.90
        return probs

    raw_output = {
        "lines": [
            {
                "line_index": 0,
                "words": [
                    {"word_index": 0, "bbox": [100, 100, 360, 60]},
                    {"word_index": 1, "bbox": [500, 100, 230, 60]},
                    {"word_index": 2, "bbox": [770, 100, 140, 60]},
                ],
            },
            {
                "line_index": 1,
                "words": [
                    {"word_index": 3, "bbox": [775, 190, 120, 50]},
                ],
            },
        ],
        "aggregate": {},
    }

    ml_result = LetterFormationResult(
        word_scores=[
            WordFormationScore(word_index=i, letter_formation_score=60.0 + i * 5) for i in range(4)
        ],
        aggregate_mean=67.5,
        aggregate_std=5.59,
    )

    binary_crops = [np.ones((60, 360), dtype=np.uint8) * 255 for _ in range(4)]
    word_transcriptions = ["thequick", "brown", "fox", "fo"]
    word_ctc_probs = [None, _make_probs("brown"), _make_probs("fox"), None]
    word_width_ratios = [1.0, 20.0 / 32.0, 12.0 / 32.0, 1.0]

    casing_mismatches = _annotate_raw_output_words(
        raw_output=raw_output,
        target_text="the quick brown fox.",
        ml_result=ml_result,
        binary_crops=binary_crops,
        word_transcriptions=word_transcriptions,
        word_ctc_probs=word_ctc_probs,
        word_width_ratios=word_width_ratios,
    )

    assert casing_mismatches == []
    line0_words = raw_output["lines"][0]["words"]
    line1_words = raw_output["lines"][1]["words"]

    # Merged crop 0 ('thequick') must NOT stamp 't h e' across both words
    assert line0_words[0]["letter_zones"] == []
    assert line0_words[0]["alignment_status"] == "merged"

    # Crop 1 aligns to 'brown' with CTC peak_t populated
    assert [z["char"] for z in line0_words[1]["letter_zones"]] == ["b", "r", "o", "w", "n"]
    assert all(z["peak_t"] is not None for z in line0_words[1]["letter_zones"])
    assert line0_words[1]["alignment_status"] == "matched"

    # Crop 2 aligns to 'fox.' with CTC peak_t populated
    assert [z["char"] for z in line0_words[2]["letter_zones"]] == ["f", "o", "x", "."]
    assert line0_words[2]["alignment_status"] == "matched"

    # Phantom box on line 1 is unmatched and receives NO misleading letter_zones
    assert line1_words[0]["letter_zones"] == []
    assert line1_words[0]["alignment_status"] == "unmatched"
