"""Target-aware bidirectional word reconciliation (CV_PIPELINE §5.2c).

Reconciles geometric word segmentation against activity target word width priors:
- Pass A (`reconcile_over_split_words`): merges same-line over-split fragments
  (e.g., detached leading capitals) when gaps are narrow and alignment improves.
- Pass B (`reconcile_merged_words`): splits merged word crops around expected
  width-prior split points only when a real physical core-zone ink valley exists.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Callable, List, Optional, Sequence, Tuple

import numpy as np

from app.cv.alignment import (
    WordAlignment,
    _width_compatibility,
    align_words_to_targets,
    word_width_prior,
)
from app.cv.guide_lines import DeskewResult

if TYPE_CHECKING:
    from app.cv.segmentation import LineSegment, WordSegment


def _reindex_lines(line_segments: List[LineSegment]) -> int:
    """Reassign sequential word_index across all lines and return total word count."""
    running_idx = 0
    for seg in line_segments:
        for w_item in seg.words:
            w_item.word_index = running_idx
            running_idx += 1
    return running_idx


def _refresh_line_gaps(seg: LineSegment) -> None:
    """Recompute line-level word_gaps, raw_word_gaps, and intra_word_gaps from seg.words."""
    from app.cv.segmentation import _word_gap_px

    u_h = max(1.0, float(seg.baseline_y - seg.midline_y))
    seg.raw_word_gaps = [
        _word_gap_px(seg.words[k], seg.words[k + 1]) for k in range(len(seg.words) - 1)
    ]
    seg.word_gaps = [round(g / u_h, 3) for g in seg.raw_word_gaps]
    seg.intra_word_gaps = [ig for w_item in seg.words for ig in w_item.intra_word_gaps]


def _score_from_alignments(
    alignments: Sequence[WordAlignment],
    n_bboxes: int,
    n_targets: int,
) -> float:
    """Compute global width-prior alignment quality score from precomputed alignments."""
    if n_bboxes <= 0 or n_targets <= 0:
        return 0.0
    matched = sum(a.similarity for a in alignments if a.match_type == "matched")
    unmatched_penalty = 0.35 * sum(1 for a in alignments if a.match_type == "unmatched")
    merged_penalty = 0.25 * sum(1 for a in alignments if a.match_type == "merged")
    count_penalty = 0.15 * abs(n_bboxes - n_targets)
    return (matched - unmatched_penalty - merged_penalty - count_penalty) / max(1, n_targets)


def _alignment_quality_score(
    bboxes: Sequence[Tuple[int, int, int, int]],
    target_words: Sequence[str],
) -> float:
    """Score global width-prior alignment between segmented bboxes and target_words."""
    if not bboxes or not target_words:
        return 0.0
    alignments = align_words_to_targets(bboxes, target_words, transcriptions=None)
    return _score_from_alignments(alignments, len(bboxes), len(target_words))


def _merge_two_words(
    left: WordSegment,
    right: WordSegment,
    deskew: DeskewResult,
    unit_height: float,
) -> WordSegment:
    """Combine two adjacent same-line WordSegments into one, absorbing their gap as intra-word."""
    from app.cv.segmentation import WordSegment, _word_gap_px

    lx, ly, lw, lh = left.bbox
    rx, ry, rw, rh = right.bbox
    x1 = min(lx, rx)
    y1 = min(ly, ry)
    x2 = max(lx + lw, rx + rw)
    y2 = max(ly + lh, ry + rh)
    bw = max(1, x2 - x1)
    bh = max(1, y2 - y1)

    absorbed_gap = _word_gap_px(left, right)
    raw_intra = (
        list(left.raw_intra_word_gaps)
        + ([absorbed_gap] if absorbed_gap > 0 else [])
        + list(right.raw_intra_word_gaps)
    )
    norm_intra = [round(g / unit_height, 3) for g in raw_intra]
    merged_core_span = (
        (
            min(left.core_x_span[0], right.core_x_span[0]),
            max(left.core_x_span[1], right.core_x_span[1]),
        )
        if left.core_x_span is not None and right.core_x_span is not None
        else None
    )

    return WordSegment(
        word_index=left.word_index,
        bbox=(x1, y1, bw, bh),
        gray_crop=deskew.gray[y1 : y1 + bh, x1 : x1 + bw],
        binary_crop=deskew.binary[y1 : y1 + bh, x1 : x1 + bw],
        intra_word_gaps=norm_intra,
        raw_intra_word_gaps=raw_intra,
        core_x_span=merged_core_span,
    )


def reconcile_over_split_words(
    line_segments: List[LineSegment],
    deskew: DeskewResult,
    line_proj_masks: dict[int, np.ndarray],
    expected_word_count: int,
    target_words: Optional[Sequence[str]] = None,
) -> int:
    """Pass A: Merge same-line over-split word fragments while total_words > expected_word_count."""
    from app.cv.segmentation import MIN_WORD_GAP_RATIO, _word_gap_px

    del line_proj_masks  # Kept in signature for symmetry with Pass B
    total_words = _reindex_lines(line_segments)
    if expected_word_count <= 0 or total_words <= expected_word_count:
        return total_words

    target_priors = [word_width_prior(w) for w in target_words] if target_words else []

    while total_words > expected_word_count:
        all_word_gaps = [g for seg in line_segments for g in seg.word_gaps]
        med_word_gap = (
            max(MIN_WORD_GAP_RATIO, float(np.median(all_word_gaps))) if all_word_gaps else 0.75
        )
        all_bboxes = [w.bbox for seg in line_segments for w in seg.words]
        base_score = _alignment_quality_score(all_bboxes, target_words) if target_words else 0.0
        px_per_unit = (
            sum(max(1, b[2]) for b in all_bboxes) / max(1e-6, sum(target_priors))
            if target_priors
            else 1.0
        )

        best_candidate: Optional[Tuple[LineSegment, int, float]] = None
        flat_offset = 0
        for seg in line_segments:
            u_h = max(1.0, float(seg.baseline_y - seg.midline_y))
            for idx in range(len(seg.words) - 1):
                w_left = seg.words[idx]
                w_right = seg.words[idx + 1]
                raw_gap = _word_gap_px(w_left, w_right)
                g_norm = raw_gap / u_h

                # Hard gap guardrail: never merge clearly separated words
                if g_norm > 0.85 or g_norm > 1.25 * med_word_gap:
                    continue

                narrow_piece = min(w_left.bbox[2], w_right.bbox[2]) < (1.10 * u_h)

                if target_words:
                    merged_x1 = min(w_left.bbox[0], w_right.bbox[0])
                    merged_x2 = max(
                        w_left.bbox[0] + w_left.bbox[2], w_right.bbox[0] + w_right.bbox[2]
                    )
                    merged_y1 = min(w_left.bbox[1], w_right.bbox[1])
                    merged_y2 = max(
                        w_left.bbox[1] + w_left.bbox[3], w_right.bbox[1] + w_right.bbox[3]
                    )
                    merged_bbox = (
                        merged_x1,
                        merged_y1,
                        max(1, merged_x2 - merged_x1),
                        max(1, merged_y2 - merged_y1),
                    )
                    flat_i = flat_offset + idx
                    cand_bboxes = all_bboxes[:flat_i] + [merged_bbox] + all_bboxes[flat_i + 2 :]
                    cand_align = align_words_to_targets(
                        cand_bboxes, target_words, transcriptions=None
                    )
                    merged_align = cand_align[flat_i]
                    if merged_align.target_word is not None:
                        exp_px = word_width_prior(merged_align.target_word) * px_per_unit
                        if merged_bbox[2] > 1.65 * max(1.0, exp_px):
                            continue
                        is_multi_char_target = len(merged_align.target_word) >= 2
                    else:
                        is_multi_char_target = False

                    cand_score = _score_from_alignments(
                        cand_align, len(cand_bboxes), len(target_words)
                    )
                    delta = cand_score - base_score
                    detached_bonus = 0.08 if (narrow_piece and is_multi_char_target) else 0.0
                    if delta >= 0.05 or (detached_bonus > 0.0 and delta >= -0.02):
                        rank_score = delta + detached_bonus - 0.15 * g_norm
                        if best_candidate is None or rank_score > best_candidate[2]:
                            best_candidate = (seg, idx, rank_score)
                else:
                    if g_norm <= 0.65 and narrow_piece:
                        rank_score = 1.0 - g_norm
                        if best_candidate is None or rank_score > best_candidate[2]:
                            best_candidate = (seg, idx, rank_score)

            flat_offset += len(seg.words)

        if best_candidate is None:
            break

        target_seg, merge_idx, _ = best_candidate
        u_h = max(1.0, float(target_seg.baseline_y - target_seg.midline_y))
        merged = _merge_two_words(
            target_seg.words[merge_idx],
            target_seg.words[merge_idx + 1],
            deskew=deskew,
            unit_height=u_h,
        )
        target_seg.words[merge_idx : merge_idx + 2] = [merged]
        _refresh_line_gaps(target_seg)
        total_words = _reindex_lines(line_segments)

    return total_words


def _find_core_valley_near_ratio(
    proj_mask: np.ndarray,
    band_top: int,
    mid_y: int,
    base_y: int,
    word: WordSegment,
    unit_height: float,
    expected_ratio: float,
) -> Optional[Tuple[int, float]]:
    """Find a physical gap or deep low-ink valley in the core zone near expected_ratio."""
    from app.cv.segmentation import _find_ink_runs

    bx, _, bw, _ = word.bbox
    min_side_w = max(14, int(0.35 * unit_height))
    if bw < 2 * min_side_w + 4:
        return None

    core_y1 = max(0, mid_y - band_top - int(0.15 * unit_height))
    core_y2 = min(proj_mask.shape[0], base_y - band_top + int(0.15 * unit_height))
    if core_y2 <= core_y1:
        core_y1, core_y2 = 0, proj_mask.shape[0]

    core_slice = proj_mask[core_y1:core_y2, bx : bx + bw]
    core_proj = np.sum(core_slice > 0, axis=0)
    nonzero_vals = core_proj[core_proj > 0]
    if nonzero_vals.size == 0:
        return None

    target_rel = int(round(expected_ratio * bw))
    win_half = max(12, int(0.22 * bw))
    win_start = max(min_side_w, target_rel - win_half)
    win_end = min(bw - min_side_w, target_rel + win_half)
    if win_end <= win_start:
        return None

    ink_threshold = max(3, int(0.05 * unit_height))
    min_run_w = max(2, int(0.04 * unit_height))
    min_gap_w = max(3, int(0.05 * unit_height))

    # Pass 1: clear zero/near-zero core-zone gap inside search window
    runs = _find_ink_runs(core_proj, ink_threshold=ink_threshold, min_run_width=min_run_w)
    best_clear: Optional[Tuple[int, float]] = None
    for idx in range(len(runs) - 1):
        gs, ge = runs[idx][1], runs[idx + 1][0]
        gw = ge - gs
        g_mid = (gs + ge) // 2
        if gw >= min_gap_w and win_start <= g_mid <= win_end:
            proximity = 1.0 - abs(g_mid - target_rel) / max(1.0, float(win_half))
            score = (gw / unit_height) + 0.35 * proximity
            if best_clear is None or score > best_clear[1]:
                best_clear = (bx + g_mid, score)
    if best_clear is not None:
        return best_clear

    # Pass 2: genuine low-ink valley (thin ligature bridge) inside search window
    med_core = float(np.median(nonzero_vals))
    valley_thresh = min(
        max(ink_threshold + 2, int(0.08 * unit_height)),
        int(round(0.35 * med_core)),
    )
    if valley_thresh <= 0:
        return None

    valley_runs = _find_ink_runs(
        (core_proj <= valley_thresh).astype(np.int32) * 2,
        ink_threshold=1,
        min_run_width=max(4, int(0.05 * unit_height)),
    )
    best_valley: Optional[Tuple[int, float]] = None
    for vs, ve in valley_runs:
        v_mid = (vs + ve) // 2
        vw = ve - vs
        if win_start <= v_mid <= win_end:
            proximity = 1.0 - abs(v_mid - target_rel) / max(1.0, float(win_half))
            score = 0.75 * (vw / unit_height) + 0.30 * proximity
            if best_valley is None or score > best_valley[1]:
                best_valley = (bx + v_mid, score)
    return best_valley


def _try_build_split_words(
    proj_mask: np.ndarray,
    deskew: DeskewResult,
    seg: LineSegment,
    orig_word: WordSegment,
    split_x: int,
    unit_height: float,
    img_w: int,
    img_h: int,
) -> Optional[Tuple[WordSegment, WordSegment]]:
    """Build and validate left/right WordSegments for a candidate split_x."""
    from app.cv.segmentation import _make_word_from_span

    ox, _, ow, _ = orig_word.bbox
    left_word = _make_word_from_span(
        proj_mask=proj_mask,
        deskew=deskew,
        band_top=seg.row_band[0],
        band_bottom=seg.row_band[1],
        top_y=seg.topline_y,
        mid_y=seg.midline_y,
        base_y=seg.baseline_y,
        x_start=ox,
        x_end=split_x,
        word_index=orig_word.word_index,
        unit_height=unit_height,
        img_w=img_w,
        img_h=img_h,
    )
    if left_word is None:
        return None
    right_word = _make_word_from_span(
        proj_mask=proj_mask,
        deskew=deskew,
        band_top=seg.row_band[0],
        band_bottom=seg.row_band[1],
        top_y=seg.topline_y,
        mid_y=seg.midline_y,
        base_y=seg.baseline_y,
        x_start=split_x,
        x_end=ox + ow,
        word_index=orig_word.word_index + 1,
        unit_height=unit_height,
        img_w=img_w,
        img_h=img_h,
    )
    if right_word is None:
        return None
    return left_word, right_word


def reconcile_merged_words(
    line_segments: List[LineSegment],
    deskew: DeskewResult,
    line_proj_masks: dict[int, np.ndarray],
    expected_word_count: int,
    target_words: Optional[Sequence[str]] = None,
) -> int:
    """Pass B: Split merged words using target width priors + physical core-zone valleys."""
    from app.cv.segmentation import _find_best_tight_split_x

    img_h, img_w = deskew.binary.shape[:2]
    total_words = _reindex_lines(line_segments)
    if expected_word_count <= 0 or total_words == 0 or total_words >= expected_word_count:
        return total_words

    while total_words < expected_word_count:
        flat_refs: List[Tuple[LineSegment, int, WordSegment]] = [
            (seg, idx, w) for seg in line_segments for idx, w in enumerate(seg.words)
        ]
        if not flat_refs:
            break

        best_candidate: Optional[Tuple[LineSegment, int, WordSegment, WordSegment, float]] = None

        if target_words:
            bboxes = [w.bbox for _, _, w in flat_refs]
            priors = [word_width_prior(t) for t in target_words]
            px_per_unit = sum(max(1, b[2]) for b in bboxes) / max(1e-6, sum(priors))
            alignments = align_words_to_targets(bboxes, target_words, transcriptions=None)

            # Collect candidate (flat_idx, left_prior, right_prior, priority_bonus)
            split_targets: List[Tuple[int, float, float, float]] = []
            for flat_i, aln in enumerate(alignments):
                if aln.match_type == "merged" and len(aln.target_indices) == 2:
                    j0, j1 = aln.target_indices
                    split_targets.append((flat_i, priors[j0], priors[j1], 0.50))
                elif aln.target_indices:
                    j0 = aln.target_indices[0]
                    if j0 + 1 < len(priors):
                        exp_single = priors[j0] * px_per_unit
                        actual_w = float(bboxes[flat_i][2])
                        if actual_w >= 1.45 * max(1.0, exp_single):
                            compat_m = _width_compatibility(
                                actual_w, priors[j0] + priors[j0 + 1], px_per_unit
                            )
                            if compat_m >= 0.45:
                                split_targets.append(
                                    (flat_i, priors[j0], priors[j0 + 1], 0.20 * compat_m)
                                )

            for flat_i, p_left, p_right, bonus in split_targets:
                seg, w_idx, w_seg = flat_refs[flat_i]
                pm = line_proj_masks.get(seg.line_index)
                if pm is None:
                    continue
                u_h = max(1.0, float(seg.baseline_y - seg.midline_y))
                expected_ratio = p_left / max(1e-6, p_left + p_right)
                found = _find_core_valley_near_ratio(
                    proj_mask=pm,
                    band_top=seg.row_band[0],
                    mid_y=seg.midline_y,
                    base_y=seg.baseline_y,
                    word=w_seg,
                    unit_height=u_h,
                    expected_ratio=expected_ratio,
                )
                if found is None:
                    continue
                split_x, score = found
                built = _try_build_split_words(
                    proj_mask=pm,
                    deskew=deskew,
                    seg=seg,
                    orig_word=w_seg,
                    split_x=split_x,
                    unit_height=u_h,
                    img_w=img_w,
                    img_h=img_h,
                )
                if built is None:
                    continue
                left_word, right_word = built
                total_score = score + bonus
                if best_candidate is None or total_score > best_candidate[4]:
                    best_candidate = (seg, w_idx, left_word, right_word, total_score)
        else:
            all_widths = [w.bbox[2] for _, _, w in flat_refs]
            median_w = float(np.median(all_widths))
            for seg, w_idx, w_seg in flat_refs:
                pm = line_proj_masks.get(seg.line_index)
                if pm is None:
                    continue
                u_h = max(1.0, float(seg.baseline_y - seg.midline_y))
                found = _find_best_tight_split_x(
                    proj_mask=pm,
                    word=w_seg,
                    unit_height=u_h,
                    median_word_w=median_w,
                    num_total_words=total_words,
                )
                if found is None:
                    continue
                split_x, score = found
                built = _try_build_split_words(
                    proj_mask=pm,
                    deskew=deskew,
                    seg=seg,
                    orig_word=w_seg,
                    split_x=split_x,
                    unit_height=u_h,
                    img_w=img_w,
                    img_h=img_h,
                )
                if built is None:
                    continue
                left_word, right_word = built
                if best_candidate is None or score > best_candidate[4]:
                    best_candidate = (seg, w_idx, left_word, right_word, score)

        if best_candidate is None:
            break

        target_seg, w_idx, left_word, right_word, _ = best_candidate
        target_seg.words[w_idx : w_idx + 1] = [left_word, right_word]
        _refresh_line_gaps(target_seg)
        total_words = _reindex_lines(line_segments)

    return total_words


def _htr_align_and_score(
    transcriptions: Sequence[str],
    bboxes: Sequence[Tuple[int, int, int, int]],
    target_words: Sequence[str],
) -> Tuple[List[WordAlignment], float]:
    """Align HTR transcriptions to target words and compute mean matched similarity.

    Returns ([], 0.0) immediately when all transcriptions are empty so Pass C never
    falls back to width-only alignment inside ``align_words_to_targets``.
    """
    if not transcriptions or not target_words or not any(t and t.strip() for t in transcriptions):
        return [], 0.0
    alignments = align_words_to_targets(bboxes, target_words, transcriptions=transcriptions)
    matched_sum = sum(a.similarity for a in alignments if a.match_type == "matched")
    return alignments, matched_sum / max(1, len(target_words))


def _expected_split_ratio_for_crop(
    flat_i: int,
    base_align: Sequence[WordAlignment],
    target_words: Sequence[str],
) -> float:
    """Estimate left/right split ratio from base HTR alignment priors, defaulting to 0.5."""
    if flat_i >= len(base_align):
        return 0.5
    aln = base_align[flat_i]
    pair: Optional[Tuple[int, int]] = None
    if len(aln.target_indices) >= 2:
        pair = (aln.target_indices[0], aln.target_indices[1])
    elif len(aln.target_indices) == 1:
        j0 = aln.target_indices[0]
        assigned = {j for a in base_align for j in a.target_indices}
        if j0 + 1 < len(target_words) and (j0 + 1) not in assigned:
            pair = (j0, j0 + 1)
        elif j0 - 1 >= 0 and (j0 - 1) not in assigned:
            pair = (j0 - 1, j0)
        elif j0 + 1 < len(target_words):
            pair = (j0, j0 + 1)
    elif aln.match_type == "unmatched":
        assigned = {j for a in base_align for j in a.target_indices}
        unassigned = [j for j in range(len(target_words)) if j not in assigned]
        prev_j = max((j for a in base_align[:flat_i] for j in a.target_indices), default=-1)
        next_j = min(
            (j for a in base_align[flat_i + 1 :] for j in a.target_indices),
            default=len(target_words),
        )
        between = [j for j in unassigned if prev_j < j < next_j]
        if len(between) == 2:
            pair = (between[0], between[1])

    if pair is None:
        return 0.5
    p_left = word_width_prior(target_words[pair[0]])
    p_right = word_width_prior(target_words[pair[1]])
    return p_left / max(1e-6, p_left + p_right)


def htr_tiebreak_reconciliation(
    line_segments: List[LineSegment],
    deskew: DeskewResult,
    line_proj_masks: dict[int, np.ndarray],
    target_words: Sequence[str],
    transcribe_fn: Callable[[np.ndarray, Optional[np.ndarray]], str],
) -> Tuple[int, Optional[List[str]]]:
    """Pass C: Optional HTR tie-breaker for borderline mismatches (|N - M| <= 2, N > 0).

    Loops up to 2 steps (one accepted merge or split per step) while 0 < |N - M| <= 2.
    Returns (updated_total_word_count, transcriptions_or_None).
    """
    from app.cv.segmentation import _word_gap_px

    total_words = _reindex_lines(line_segments)
    expected = len(target_words)
    if expected == 0 or total_words == 0 or total_words == expected:
        return total_words, None
    if abs(total_words - expected) > 2:
        return total_words, None

    img_h, img_w = deskew.binary.shape[:2]
    current_trans: Optional[List[str]] = None

    for _step in range(2):
        if total_words == expected or total_words == 0 or abs(total_words - expected) > 2:
            break

        flat_words = [w for seg in line_segments for w in seg.words]
        base_trans = (
            current_trans
            if current_trans is not None and len(current_trans) == len(flat_words)
            else [transcribe_fn(w.gray_crop, w.binary_crop) for w in flat_words]
        )
        base_bboxes = [w.bbox for w in flat_words]
        base_align, base_sim = _htr_align_and_score(base_trans, base_bboxes, target_words)
        current_trans = base_trans

        if total_words > expected:
            # Propose up to 3 narrowest same-line adjacent merges (hard 1.15*unit_h ceiling)
            proposals: List[Tuple[float, LineSegment, int, int]] = []
            flat_offset = 0
            for seg in line_segments:
                u_h = max(1.0, float(seg.baseline_y - seg.midline_y))
                for idx in range(len(seg.words) - 1):
                    raw_gap = _word_gap_px(seg.words[idx], seg.words[idx + 1])
                    g_norm = raw_gap / u_h
                    if g_norm <= 1.15:
                        proposals.append((g_norm, seg, idx, flat_offset + idx))
                flat_offset += len(seg.words)
            proposals.sort(key=lambda item: item[0])

            best_choice: Optional[Tuple[float, LineSegment, int, WordSegment, List[str]]] = None
            for _, seg, idx, flat_i in proposals[:3]:
                u_h = max(1.0, float(seg.baseline_y - seg.midline_y))
                merged = _merge_two_words(seg.words[idx], seg.words[idx + 1], deskew, u_h)
                merged_text = transcribe_fn(merged.gray_crop, merged.binary_crop)
                if not merged_text.strip():
                    continue
                cand_trans = base_trans[:flat_i] + [merged_text] + base_trans[flat_i + 2 :]
                cand_bboxes = base_bboxes[:flat_i] + [merged.bbox] + base_bboxes[flat_i + 2 :]
                cand_align, cand_sim = _htr_align_and_score(cand_trans, cand_bboxes, target_words)
                if (
                    len(cand_align) > flat_i
                    and (cand_sim - base_sim) >= 0.10
                    and cand_align[flat_i].match_type == "matched"
                    and cand_align[flat_i].similarity >= 0.35
                ):
                    if best_choice is None or cand_sim > best_choice[0]:
                        best_choice = (cand_sim, seg, idx, merged, cand_trans)

            if best_choice is not None:
                _, seg, idx, merged, new_trans = best_choice
                seg.words[idx : idx + 2] = [merged]
                _refresh_line_gaps(seg)
                total_words = _reindex_lines(line_segments)
                current_trans = new_trans
                continue
            break

        # total_words < expected: propose up to 3 core-zone valley splits on widest crops
        flat_refs = [(seg, idx, w) for seg in line_segments for idx, w in enumerate(seg.words)]
        ranked_wide = sorted(
            enumerate(flat_refs), key=lambda item: item[1][2].bbox[2], reverse=True
        )[:3]

        best_split: Optional[
            Tuple[float, LineSegment, int, WordSegment, WordSegment, List[str]]
        ] = None
        for flat_i, (seg, idx, w_seg) in ranked_wide:
            pm = line_proj_masks.get(seg.line_index)
            if pm is None:
                continue
            u_h = max(1.0, float(seg.baseline_y - seg.midline_y))
            expected_ratio = _expected_split_ratio_for_crop(flat_i, base_align, target_words)
            found = _find_core_valley_near_ratio(
                proj_mask=pm,
                band_top=seg.row_band[0],
                mid_y=seg.midline_y,
                base_y=seg.baseline_y,
                word=w_seg,
                unit_height=u_h,
                expected_ratio=expected_ratio,
            )
            if found is None and abs(expected_ratio - 0.5) > 1e-3:
                found = _find_core_valley_near_ratio(
                    proj_mask=pm,
                    band_top=seg.row_band[0],
                    mid_y=seg.midline_y,
                    base_y=seg.baseline_y,
                    word=w_seg,
                    unit_height=u_h,
                    expected_ratio=0.5,
                )
            if found is None:
                continue
            split_x, _ = found
            built = _try_build_split_words(
                proj_mask=pm,
                deskew=deskew,
                seg=seg,
                orig_word=w_seg,
                split_x=split_x,
                unit_height=u_h,
                img_w=img_w,
                img_h=img_h,
            )
            if built is None:
                continue
            left_w, right_w = built

            left_text = transcribe_fn(left_w.gray_crop, left_w.binary_crop)
            right_text = transcribe_fn(right_w.gray_crop, right_w.binary_crop)
            if not left_text.strip() or not right_text.strip():
                continue
            cand_trans = base_trans[:flat_i] + [left_text, right_text] + base_trans[flat_i + 1 :]
            cand_bboxes = (
                base_bboxes[:flat_i] + [left_w.bbox, right_w.bbox] + base_bboxes[flat_i + 1 :]
            )
            cand_align, cand_sim = _htr_align_and_score(cand_trans, cand_bboxes, target_words)
            if (
                len(cand_align) > flat_i + 1
                and (cand_sim - base_sim) >= 0.10
                and cand_align[flat_i].match_type == "matched"
                and cand_align[flat_i].similarity >= 0.35
                and cand_align[flat_i + 1].match_type == "matched"
                and cand_align[flat_i + 1].similarity >= 0.35
            ):
                if best_split is None or cand_sim > best_split[0]:
                    best_split = (cand_sim, seg, idx, left_w, right_w, cand_trans)

        if best_split is not None:
            _, seg, idx, left_w, right_w, new_trans = best_split
            seg.words[idx : idx + 1] = [left_w, right_w]
            _refresh_line_gaps(seg)
            total_words = _reindex_lines(line_segments)
            current_trans = new_trans
            continue
        break

    return total_words, current_trans
