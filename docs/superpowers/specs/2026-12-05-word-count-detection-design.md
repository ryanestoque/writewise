# Target-Aware Geometric Word Count Detection Design

**Date:** 2026-12-05  
**Status:** Proposed  
**Scope:** CV guide-line recovery (`guide_lines.py`), component-aware word segmentation (`segmentation.py`), bidirectional target-aware reconciliation (`reconciliation.py`), CV pipeline orchestration (`pipeline.py`), submission HTR tie-breaker wiring (`submissions.py`), CV unit tests, and `docs/CV_PIPELINE.md`.

---

## 1. Problem & Goal

Real phone-camera scans of cursive handwriting on 3-line ruled pad paper (blue-red-blue or monochrome) suffer from four recurring word-count detection failure modes:

1. **Under-counting (merged words):** `segment_lines_and_words` computes a vertical column projection (`axis=0`) across the entire `band_top..band_bottom` row band. Forward-slanted cursive ascenders (`l`, `d`, `h`, `f`), descenders (`g`, `y`), and long exit tails overhang neighboring words and collapse the column gap. Combined with the rigid `min_word_gap = max(35.0, 0.70 * unit_height)` floor and raw `median_w` split heuristic (§5.2c), tightly spaced or mixed-length prompts (e.g., `"I am happy"`) fuse words together or split the wrong word.
2. **Over-counting (split words):** Detached capital letters (`T` + `he`, `S` + `he`, `W` + `e`), mid-word pen lifts, and blank-strip ruling masking (`±6% unit_height` at `midline_y`/`baseline_y`) break single words into multiple segments. The existing split-count cap (`segmentation.py:734`) only runs when `n_rulings == 1`, and there is no merge pass for over-counted words on single- or multi-line sheets.
3. **Phantom detections:** Faint blue/red ruling remnants and floating diacritics (`i`-dots, `t`-crossbars) survive binarization and can trigger spurious runs or distort gap statistics.
4. **Dropped lines:** When a single ruling line is faint under warm indoor lighting or occluded by dense ink on one row of a multi-line page, `detect_and_deskew` misses that 3-line triple and silently drops every word written on that line.

Additionally, `submissions.py:398` invokes `run_cv_pipeline(hardened_bytes, expected_word_count)` without passing `target_text`, and `validate_segmentation` raises `PostSegmentationRejection` before HTR runs — leaving the diagnostic branch at `submissions.py:437` (`if rejection and rejection["code"] == "SEGMENTATION_COUNT_MISMATCH" and htr_detected_text`) unreachable.

**Goal:** Improve word count detection accuracy end-to-end across all four failure modes on 3-line ruled pad paper while staying fast (<5 s total CV budget), 100% deterministic in HTR stub mode, single-worker safe, and strict enough that genuinely incomplete or wrong worksheets still trigger `SEGMENTATION_COUNT_MISMATCH`.

**Non-goals:** Printed worksheet header/instruction classification (target scans are ruled pad paper), neural word-box detectors (e.g., CRAFT/DBNet), line-level HTR retraining, or API/error-code changes.

---

## 2. Architecture & Data Flow

```
Uploaded JPEG (hardened, EXIF-stripped)
  │
  ├─► Stage 1–3a: Quality Gate → Preprocessing → Guide-Line Detection & Scale Normalization
  │     [guide_lines.py]
  │       • Extract faint red AND faint blue ruling prominence (when color available)
  │       • Group 3-line triples + global spacing filter
  │       • Interpolate missing interior ruling row(s) on regular grids with ink
  │
  ├─► Stage 4a: Geometric Word Segmentation [segmentation.py]
  │     • Color-aware ruling cleanup (suppress non-dark blue/red ruling pixels)
  │     • Bridge-preserving ruling mask (preserves vertical/diagonal stroke crossings)
  │     • Connected-component extraction per line + diacritic attachment (i-dots, t-bars)
  │     • Core-zone x-span gap extraction (midline → baseline ±15%)
  │     • Worksheet-wide 1D bimodal gap threshold bounded to [0.42, 0.95] × unit_height
  │     • Tight full-word bboxes + existing noise/margin/descender/ghost filters
  │
  ├─► Stage 4b: Target-Aware Bidirectional Reconciliation [reconciliation.py]
  │     (runs when target_words or expected_word_count is provided)
  │     • Pass A (N > M): Same-line over-split merge using CHAR_WIDTH_PRIORS + gap ceiling
  │     • Pass B (N < M): Width-prior 1→2 merge localization + core-zone valley split
  │
  ├─► Stage 4c: Optional HTR Tie-Breaker [reconciliation.py via submissions.py]
  │     (runs ONLY when |N - M| <= 2, N > 0, target_words present, and HTR model loaded)
  │     • Evaluate top candidate split/merge proposals via injected transcribe_fn
  │     • Accept only if cursive-aware Levenshtein similarity improves by >= +0.10
  │     • On remaining mismatch, populate detected_text before raising rejection
  │
  ├─► Stage 4d: Post-Segmentation Gates [segmentation.py]
  │     • Off-guidelines check (§5.2b)
  │     • validate_segmentation(detected_words, expected_words) (§5.3)
  │     • validate_cursive_script(...) (§5.4)
  │
  └─► Stage 5: Feature Extraction & CNN / HTR Handoff [pipeline.py → submissions.py]
        • Output schema (MeasurementData, WordSegment, LineSegment) unchanged
```

---

## 3. Component Design

### 3.1 Upstream Ruling Recovery (`backend/app/cv/guide_lines.py`)

1. **Symmetric blue + red local prominence:**
   - Alongside the existing `red_prominence` (`r_ch - max(g_ch, b_ch)` minus vertical morphological background), compute `blue_prominence` (`b_ch - max(r_ch, g_ch)` minus the same vertical background `v_kernel`), threshold at `8`, apply `h_kernel` opening, and OR into `h_only`.
   - Warm indoor lighting shifts white paper toward amber/red, not blue, so local background subtraction keeps `blue_prominence` clean without flooding shadows.

2. **Regular-grid missing-row interpolation (`_interpolate_missing_rulings`):**
   - Runs after the existing global spacing consistency filter when `len(baseline_y) >= 2`.
   - Compute median `med_sp1 = median(midline_y - topline_y)` and `med_sp2 = median(baseline_y - midline_y)`.
   - Determine the nominal single-row pitch `unit_pitch`:
     - When `len(baseline_y) >= 3`: let `deltas = [baseline_y[k+1] - baseline_y[k] ...]` and `min_delta = min(deltas)`; compute `unit_pitch` as the median of deltas within `1.35 * min_delta` (so skipped rows cannot inflate the base pitch).
     - When `len(baseline_y) == 2`: only infer `unit_pitch = med_sp1 + med_sp2` (continuous shared-baseline paper) if `abs(deltas[0] - 2 * unit_pitch) <= 0.15 * unit_pitch`; otherwise skip interpolation (distinct-paper inter-row gap is unknown from a single pair).
   - For each consecutive detected pair `(k, k+1)` with gap `delta = baseline_y[k+1] - baseline_y[k]`:
     - Check integer multiples `mult in (2, 3)`. If `abs(delta - mult * unit_pitch) <= 0.15 * unit_pitch`:
       - For each interior slot `s in 1..(mult - 1)`:
         - Candidate `cand_base = round(baseline_y[k] + s * (delta / mult))`
         - Candidate `cand_mid = round(cand_base - med_sp2)`
         - Candidate `cand_top = round(cand_mid - med_sp1)`
         - Accept the interpolated triple **only** if `cand_top >= margin_guard`, `cand_base <= h - margin_guard`, and the core band `[cand_mid:cand_base, 0.05*w:0.95*w]` contains ink (`>= max(40, int(0.12 * med_sp2**2))` binary foreground pixels after horizontal-line opening).
   - Empty skipped rows are **not** interpolated (preserving behavior on worksheets where students intentionally skip lines or where blank margin gaps exist).

### 3.2 Core-Zone & Component-Aware Word Segmentation (`backend/app/cv/segmentation.py`)

1. **Color-aware ruling suppression (`_suppress_color_rulings`):**
   - When `deskew.color` is present, detect chromatic blue (`B - max(R, G) >= 12`) and red (`R - max(G, B) >= 12`) ruling candidates within the line band after local vertical background subtraction.
   - Zero those pixels in `proj_mask` only where the corresponding grayscale intensity is lighter than a dark-ink floor (`gray > 75`) so dark pen/pencil strokes crossing a colored ruling are preserved.

2. **Bridge-preserving ruling suppression (`_erase_ruling_strip_preserving_bridges`):**
   - Replace the unconditional blanking loop (`proj_mask[y_min_line:y_max_line, :] = 0` at `top_y`, `mid_y`, `base_y`) with the bridge-preserving pattern already used in `_is_descender_bleed_from_above`:
     - For each guideline `gy in (top_y, mid_y, base_y)`, inspect strips `bridge_reach` above and below `gy ± line_mask_half`.
     - Columns with ink both above and below (dilated horizontally by 5 px for slanted strokes) are preserved; all other columns inside the strip are zeroed.
   - Keeps horizontal ruling remnants cleanly removed while preventing baseline-riding cursive ligatures from being severed into false word gaps.

3. **Connected-component grouping on core-zone x-spans:**
   - Run `cv2.connectedComponentsWithStats(proj_mask)` per active line band.
   - Filter micro-specks (`area < max(6, int(0.004 * unit_height**2))`), full-width border artifacts, vertical margin lines, and components connected across `prev_base_y` to row `i - 1`.
   - Separate remaining components into:
     - **Core components:** intersect `[mid_y - 0.15*unit_h .. base_y + 0.15*unit_h]` with at least `max(6, int(0.01 * unit_height**2))` core pixels.
     - **Floating marks (diacritics/punctuation):** small non-core components (`area < max(40, int(0.15 * unit_height**2))`, e.g., `i`-dots, `t`-crossbars, apostrophes).
   - For each core component, compute its **core-zone x-span** `[core_x1, core_x2]` from ink rows inside `[mid_y - 0.15*unit_h .. base_y + 0.15*unit_h]` (and full `[full_x1, full_x2, full_y1, full_y2]` for final cropping).
   - Merge core components whose core-zone x-spans overlap (`core_x1 <= prev_core_x2 + max(2, int(0.03 * unit_height))`) into ordered **core groups**.
   - Attach each floating mark to the nearest core group whose full x-span overlaps it or lies within `0.30 * unit_height` horizontally (unattached stray marks far from all core groups are dropped).

4. **Worksheet-wide 1D bimodal gap classification (`_compute_worksheet_split_threshold`):**
   - First pass builds ordered core groups and positive inter-group core gaps (`next.core_x1 - curr.core_x2`) for every active line on the worksheet.
   - Pool all non-fissure gaps (`gap_norm = gap_px / unit_height >= 0.08`) across all lines.
   - Define physiological bounds:
     - `MIN_WORD_GAP_RATIO = 0.42`
     - `MAX_WORD_GAP_RATIO = 0.95`
     - `DEFAULT_WORD_GAP_RATIO = 0.60`
   - If fewer than 2 pooled gaps exist (or all gaps sit on one side of the bounds), use `DEFAULT_WORD_GAP_RATIO` (clamped by `min_word_gap_px = max(18, 0.42 * unit_height)`).
   - Otherwise, run 1D Otsu / 2-means variance minimization over the pooled normalized gaps to find the optimal separation threshold `t_bimodal` between intra-word pen-lift gaps (`low` cluster) and inter-word spaces (`high` cluster):
     - Require real cluster separation (`high_mean >= 1.6 * max(low_mean, 0.12)` and `high_mean >= MIN_WORD_GAP_RATIO`). If the gaps are unimodal (e.g., all tightly connected cursive with only word gaps), fall back to `MIN_WORD_GAP_RATIO` when `min(pooled) >= MIN_WORD_GAP_RATIO`, else `DEFAULT_WORD_GAP_RATIO`.
     - Clamp the final threshold to `[MIN_WORD_GAP_RATIO, MAX_WORD_GAP_RATIO]`.
   - Group consecutive core groups into `WordSegment` objects per line whenever `gap_norm < threshold`, building each word's `bbox` from the union of its member components (including attached diacritics and full ascenders/descenders). Apply existing word-level filters (aspect ratio, curvature, density, border proximity, core ink, upper/lower overhang, descender bleed, faint ghost bleed-through).
   - Remove the single-line-only cap (`n_rulings == 1`) from the per-line loop; multi-line and single-line count reconciliation now both run uniformly in Stage 4b.

### 3.3 Target-Aware Bidirectional Reconciliation (`backend/app/cv/reconciliation.py`)

New dedicated module keeping `segmentation.py` focused on geometry and keeping `app/cv/` free of TensorFlow/ML imports. Reuses `word_width_prior` and `_width_compatibility` from `backend/app/cv/alignment.py`.

1. **Pass A — Over-count Merge Reconciliation (`reconcile_over_split_words`):**
   - Runs when `target_words` (or `expected_word_count`) is given and `total_words > expected`.
   - Never merges across different lines.
   - Computes worksheet median inter-word gap ratio `med_word_gap`, floored at `MIN_WORD_GAP_RATIO` (`0.42`) (fallback `0.75` when no inter-word gaps exist).
   - Evaluates every adjacent same-line pair `(w_k, w_{k+1})` separated by normalized gap `g_norm`:
     - **Gap guardrail (hard):** reject merge if `g_norm > 0.85` OR `g_norm > 1.25 * med_word_gap` (never fuse two clearly separated words).
     - **Scoring (with `target_words`):**
       - Compare DP width-prior alignment score (`_align_with_widths`-style total compatibility over all words) **before** vs **after** merging `(w_k, w_{k+1})`.
       - Also check classic detached-fragment bonus: either piece has width `< 1.10 * unit_height` (e.g., capital `T`/`I`/`S`/`W` or trailing `-s`/`-d`) and the aligned target word has `len(target_word) >= 2`.
       - Check merged width ceiling: merged bbox width must not exceed `1.65 * expected_px` for its aligned target word.
       - Eligible if alignment delta `>= +0.05` (or detached-fragment bonus with delta `>= -0.02`).
     - **Scoring (fallback when only `expected_word_count` is given, no `target_words`):**
       - Eligible only when `g_norm <= 0.65` and at least one piece is narrow (`< 1.10 * unit_height`), picking the pair with smallest `g_norm`.
   - Greedily applies the highest-scoring eligible merge, rebuilds the merged `WordSegment` (union bbox, refreshed `gray_crop`/`binary_crop`, moving the absorbed gap into `intra_word_gaps` and updating `line.word_gaps` / `word_index`), and loops while `total_words > expected` and an eligible pair exists.

2. **Pass B — Under-count Split Reconciliation (`reconcile_merged_words`):**
   - Runs when `0 < total_words < expected`.
   - **With `target_words`:**
     - Run width-prior alignment (`align_words_to_targets(bboxes, target_words, transcriptions=None)`) to locate crops with `match_type == "merged"` (`target_indices == [j, j+1]`).
     - If alignment finds no explicit `merged` slot but `total_words < expected`, also rank crops whose actual width exceeds `1.45 * aligned_expected_px` for a candidate `1 → 2` split against adjacent target words.
     - For each candidate crop `w_seg` covering `(target[j], target[j+1])`:
       - Expected split fraction: `r = prior(j) / (prior(j) + prior(j+1))`.
       - Search window inside the crop's **core-zone** vertical projection (`[mid_y - 0.15*unit_h .. base_y + 0.15*unit_h]`): `x_center = bx + r * bw`, window `[max(bx + min_side_w, x_center - 0.22 * bw) .. min(bx + bw - min_side_w, x_center + 0.22 * bw)]`, where `min_side_w = max(14, int(0.35 * unit_height))`.
       - **Physical valley guardrail (hard):** accept a split at `split_x` **only** if a clear gap (`core_proj <= ink_threshold`, width `>= max(3, int(0.05 * unit_height))`) OR a genuine low-ink valley (`core_proj <= max(ink_threshold + 2, int(0.08 * unit_height))`, width `>= max(4, int(0.05 * unit_height))`, depth `<= 0.35 * median_nonzero_core_proj`) exists inside the window, and both resulting halves pass `_make_word_from_span` with valid core ink.
     - Pick the highest-scoring valid split (combining valley depth/width and proximity to `x_center`), replace `w_seg` with `[left_word, right_word]`, refresh gaps and `word_index`, and repeat while `total_words < expected`.
   - **Fallback (only `expected_word_count`, no `target_words`):**
     - Retain the improved core-zone version of `_find_best_tight_split_x`.

3. **Pass C — Optional HTR Tie-Breaker (`htr_tiebreak_reconciliation`):**
   - Signature: `htr_tiebreak_reconciliation(line_segments, deskew, line_proj_masks, target_words, transcribe_fn) -> Tuple[int, Optional[List[str]]]`.
   - Only invoked when:
     - `target_words` is non-empty,
     - `0 < total_words != len(target_words)`,
     - `abs(total_words - len(target_words)) <= 2`, and
     - `transcribe_fn` is provided (wired from `submissions.py` only when `not is_htr_stub_mode()`).
   - Loops up to 2 steps while `0 < |total_words - len(target_words)| <= 2`, evaluating the current segmentation's baseline similarity (`mean` cursive-aware Levenshtein similarity between aligned transcriptions and `target_words`) against up to 3 top relaxed geometric candidate proposals (narrow-gap merge if `N > M`, or secondary core-zone valley split if `N < M`).
   - Accepts the best candidate per step **only** if it brings `total_words` closer to `len(target_words)` **and** improves target similarity by `>= +0.10` (with non-empty merged/split pieces each matching with minimum similarity `>= 0.35`).
   - Returns `(updated_total_word_count, transcriptions_or_None)` (so if `validate_segmentation` still rejects, `segmentation.py` attaches `" ".join(t for t in transcriptions if t)` to `exc.detected_text` and `submissions.py` forwards it into `rejection["details"]["detected_text"]`).

### 3.4 Pipeline & API Wiring (`pipeline.py`, `submissions.py`)

- **`backend/app/cv/pipeline.py`:**
  - Extend `run_cv_pipeline` with backward-compatible optional parameters:
    ```python
    def run_cv_pipeline(
        image_bytes: bytes,
        expected_word_count: Optional[int] = None,
        target_text: Optional[str] = None,
        transcribe_fn: Optional[Callable[[np.ndarray, Optional[np.ndarray]], str]] = None,
    ) -> CVPipelineResult:
    ```
  - Parse `target_words = target_text.split() if target_text else None`; if `expected_word_count is None and target_words`, set `expected_word_count = len(target_words)`.
  - Pass `target_words` and `transcribe_fn` into `segment_lines_and_words` (which runs Stage 4a → 4b → 4c → 4d in order).
  - Extend `PostSegmentationRejection` with optional `detected_text: Optional[str] = None` so when Pass C runs and the gate still rejects, the transcribed text flows cleanly into `submissions.py`'s `rejection["details"]["detected_text"]`.
- **`backend/app/api/submissions.py`:**
  - Pass `target_text=target_text` into `run_cv_pipeline(...)`.
  - When `not is_htr_stub_mode()`, pass a lightweight `transcribe_fn=lambda gray, mask: predict_word_with_probs(gray, binary_mask=mask)[0]` into `run_cv_pipeline(...)`. On happy-path scans where geometric + width-prior segmentation already matches `len(target_words)`, `transcribe_fn` is never called — incurring zero extra HTR latency.
  - In `except PostSegmentationRejection as exc:`, copy `exc.detected_text` into `rejection["details"]["detected_text"]` when present.

---

## 4. Guardrails, Performance & Non-Negotiables

| Constraint | How this design satisfies it |
|---|---|
| **Anti-force-fit integrity** | Never merges across lines, never merges wide word spaces (`> 0.85 × unit_h` & `> 1.10 × med_word_gap`), never splits without a physical core-zone valley, and never interpolates blank ruling rows without handwriting ink. Incomplete/wrong worksheets still raise `SEGMENTATION_COUNT_MISMATCH`. |
| **API & Frontend stability** | Zero changes to `MeasurementData` schema, HTTP status codes, or `error.code` catalog (`API_SPEC.md` §2.4). Existing `QualityErrorCard` displays `detected_words`, `expected_words`, and optional `detected_text` seamlessly. |
| **Performance (<5 s CV budget)** | Connected components, core-zone spans, 1D bimodal threshold, and DP reconciliation add ~50–150 ms total on a canonical 100 px-unit worksheet. Pass C HTR tie-breaker runs only on borderline mismatches (`|N - M| <= 2`, at most a handful of crops). |
| **Deterministic CI / Stub mode** | `app/cv/` never imports TensorFlow. Passes A & B operate purely on OpenCV + `CHAR_WIDTH_PRIORS`; Pass C is cleanly skipped in `ENVIRONMENT=test` / stub mode. |
| **Privacy & Logging (Hard Rule #4)** | No PII or student names logged; only opaque counts/stage telemetry if logged at debug level. |
| **Single worker / In-process (Hard Rules #14–15)** | All logic stays in-process in FastAPI with zero new model artifacts or background workers. |

---

## 5. Testing & Verification Plan

1. **Unit tests — `backend/tests/cv/test_guide_lines.py`:**
   - Faint blue top/baselines under warm lighting tint are recovered via `blue_prominence`.
   - Multi-line sheet with an occluded interior ruling row recovers the missing triple via `_interpolate_missing_rulings`.
   - Multi-line sheet with an intentionally blank/empty skipped row is **not** falsely interpolated.

2. **Unit tests — `backend/tests/cv/test_segmentation.py`:**
   - Forward-slanted cursive words with overhanging ascenders/descenders stay separated (not merged).
   - Tight word spacing (`~0.45 × unit_height`) is correctly segmented via bimodal gap thresholding.
   - Detached leading capitals (`T` + `he`) and floating `i`-dots / `t`-crossbars do not inflate word counts.
   - Blue/red ruling remnants on color images do not create phantom words, and baseline-crossing ligatures survive bridge-preserving masking.
   - All existing `test_segmentation.py` cases continue to pass without regression.

3. **Unit tests — `backend/tests/cv/test_reconciliation.py` *(new)*:**
   - Mixed-length prompts (e.g., `"I am happy"`, `"The quick brown fox"`) merge detached capitals and split merged short words accurately across single- and multi-line layouts.
   - **Anti-force-fit suite:**
     - 2 words written for a 5-word prompt still raises `SEGMENTATION_COUNT_MISMATCH` (Pass B refuses to fabricate splits without ink valleys).
     - 8 clearly separated full-width words written for a 4-word prompt still raises `SEGMENTATION_COUNT_MISMATCH` (Pass A refuses to merge across wide word gaps).
     - Multi-line words on adjacent rows are never merged across line breaks.
   - Mock `transcribe_fn` tests for Pass C: confirms borderline split/merge recovery when similarity improves `>= +0.10`, rejection when similarity does not improve, and `PostSegmentationRejection.detected_text` populated on mismatch.

4. **Integration & Lint Verification (`AGENTS.md` §5):**
   - `uv run ruff check .`
   - `uv run pytest backend/tests/cv/`
   - Because `backend/app/api/submissions.py` is touched: full `uv run pytest` against the ephemeral Supabase stack (`supabase start` → `supabase db reset` → `uv run pytest` → `supabase stop`).
   - Update `docs/CV_PIPELINE.md` §4 and §5 to reflect ruling interpolation, core-zone component segmentation, and target-aware reconciliation.
