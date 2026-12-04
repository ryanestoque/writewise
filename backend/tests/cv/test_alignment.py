"""Tests for word-to-target alignment guardrail (prevents domino-shift letter labels)."""

from app.cv.alignment import align_words_to_targets


def test_exact_htr_match_aligns_one_to_one():
    bboxes = [
        [100, 100, 140, 60],
        [280, 100, 210, 60],
        [530, 100, 230, 60],
        [800, 100, 140, 60],
    ]
    targets = ["the", "quick", "brown", "fox."]
    transcriptions = ["the", "quick", "brown", "fox"]

    aligned = align_words_to_targets(bboxes, targets, transcriptions)
    assert len(aligned) == 4
    assert [a.match_type for a in aligned] == ["matched", "matched", "matched", "matched"]
    assert [a.target_word for a in aligned] == ["the", "quick", "brown", "fox."]
    assert [a.target_indices for a in aligned] == [[0], [1], [2], [3]]


def test_merged_word_and_ghost_box_prevents_domino_shift_with_htr():
    """Reproduces the exact bug in the screenshot:
    crop 0 is 'thequick', crop 1 is 'brown', crop 2 is 'fox', crop 3 is a stray ghost box.
    With HTR, crop 1 must still align to 'brown' and crop 2 to 'fox.', while crop 0 is
    marked 'merged' and crop 3 is marked 'unmatched' (no wrong letter_zones!).
    """
    bboxes = [
        [100, 100, 360, 60],  # "the quick" merged
        [500, 100, 230, 60],  # "brown"
        [770, 100, 140, 60],  # "fox"
        [775, 190, 120, 50],  # phantom ghost box below "fox"
    ]
    targets = ["the", "quick", "brown", "fox."]
    transcriptions = ["thequick", "brown", "fox", "fo"]

    aligned = align_words_to_targets(bboxes, targets, transcriptions)
    assert len(aligned) == 4

    assert aligned[0].match_type == "merged"
    assert aligned[0].target_word is None
    assert aligned[0].target_indices == [0, 1]

    assert aligned[1].match_type == "matched"
    assert aligned[1].target_word == "brown"
    assert aligned[1].target_indices == [2]

    assert aligned[2].match_type == "matched"
    assert aligned[2].target_word == "fox."
    assert aligned[2].target_indices == [3]

    assert aligned[3].match_type == "unmatched"
    assert aligned[3].target_word is None
    assert aligned[3].target_indices == []


def test_missing_word_gap_aligns_remaining_words_with_htr():
    """3 crops for 4 target words ('thequick', 'brown', 'fox'):
    'brown' and 'fox.' align accurately without shifting to 'quick' and 'brown'.
    """
    bboxes = [
        [100, 100, 350, 60],
        [500, 100, 230, 60],
        [770, 100, 140, 60],
    ]
    targets = ["the", "quick", "brown", "fox."]
    transcriptions = ["thequick", "brown", "fox"]

    aligned = align_words_to_targets(bboxes, targets, transcriptions)
    assert len(aligned) == 3
    assert aligned[0].match_type == "merged"
    assert aligned[0].target_indices == [0, 1]
    assert aligned[1].match_type == "matched"
    assert aligned[1].target_word == "brown"
    assert aligned[2].match_type == "matched"
    assert aligned[2].target_word == "fox."


def test_stub_mode_same_count_normal_widths_matches_one_to_one():
    bboxes = [
        [100, 100, 130, 60],
        [260, 100, 200, 60],
        [500, 100, 240, 60],
        [780, 100, 140, 60],
    ]
    targets = ["the", "quick", "brown", "fox."]

    aligned = align_words_to_targets(bboxes, targets, transcriptions=None)
    assert [a.match_type for a in aligned] == ["matched", "matched", "matched", "matched"]
    assert [a.target_word for a in aligned] == targets


def test_stub_mode_merged_word_fewer_crops_avoids_domino_shift():
    """In stub mode (no HTR), 3 crops where crop 0 is double-wide for 'the quick'
    should align crop 1 -> 'brown' and crop 2 -> 'fox.' and mark crop 0 as merged.
    """
    bboxes = [
        [100, 100, 380, 60],  # wide merged "the quick"
        [520, 100, 230, 60],  # "brown"
        [790, 100, 145, 60],  # "fox"
    ]
    targets = ["the", "quick", "brown", "fox."]

    aligned = align_words_to_targets(bboxes, targets, transcriptions=["", "", ""])
    assert len(aligned) == 3
    assert aligned[0].match_type == "merged"
    assert aligned[0].target_indices == [0, 1]
    assert aligned[1].match_type == "matched"
    assert aligned[1].target_word == "brown"
    assert aligned[2].match_type == "matched"
    assert aligned[2].target_word == "fox."


def test_equal_count_with_htr_loop_confusions_preserves_in_order_mapping():
    """When N == M and most words match in-order with normal widths (e.g. 'am' misread as 'an',
    'an' misread as 'au', 'name' misread as 'mome'), preserve 1-to-1 mapping instead of
    skipping/shifting words.
    """
    bboxes = [
        [100, 100, 110, 50],  # am
        [250, 100, 105, 50],  # an
        [400, 100, 100, 50],  # at
        [550, 100, 130, 50],  # cat
        [100, 200, 140, 50],  # can
        [280, 200, 180, 50],  # came
        [500, 200, 185, 50],  # name
        [720, 200, 195, 50],  # moon
    ]
    targets = ["am", "an", "at", "cat", "can", "came", "name", "moon"]
    transcriptions = ["an", "zx", "at", "cat", "can", "came", "xz", "moon"]

    aligned = align_words_to_targets(bboxes, targets, transcriptions)
    assert len(aligned) == len(targets)
    assert [a.match_type for a in aligned] == ["matched"] * len(targets)
    assert [a.target_word for a in aligned] == targets
