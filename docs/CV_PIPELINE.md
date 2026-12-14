# WriteWise — CV_PIPELINE.md

**OpenCV-Based Feature Extraction Pipeline — Build Guide**

- **Document type:** Internal engineering build guide (companion to `PRD.md`, `ARCHITECTURE.md`, `DESIGN.md`, `ML_PIPELINE.md`, `DATABASE.md`, `API_SPEC.md`, `TECH_STACK.md`, `SECURITY.md`, `TESTING.md`, `DEPLOYMENT.md`)
- **Scope:** everything from a validated worksheet photo through to (a) raw per-criterion measurements, (b) word-crop images handed off for CNN & HTR inference, and (c) vector stroke paths & CTC-assisted letter zoning. CNN architecture/training/inference live in `docs/ML_PIPELINE.md`; score computation lives in `docs/CALIBRATION_SCORING_GUIDE.md` and `backend/app/scoring/provider.py`.
- **Status:** Production (Post-Defense, December 2026)

---

## 1. Pipeline Overview

```
Worksheet photo
      │
      ▼
0. Upload Hardening ──────────── reject (spoofed file type / decompression bomb)
   (magic-byte check, pixel-dimension cap, EXIF strip — SECURITY.md §4)
      │
      ▼
1. Quality Gate ──────────────── reject (resolution / brightness / contrast / blur)
      │
      ▼
2. Preprocessing (grayscale → median blur → background illumination norm → Otsu)
      │
      ▼
3. Guide-Line Detection, Scale Normalization (100px unit) & Deskew
   (+ faint blue/red prominence & occluded interior row interpolation)
      │
      ▼
4. Guideline Presence Gate ───── reject (QUALITY_GATE_NO_GUIDELINES)
      │
      ▼
5. Line & Word Segmentation (bimodal log-space gap thresholding)
      │
      ▼
6. Target-Aware Bidirectional Reconciliation (§5.2c: Pass A/B + optional HTR Pass C)
      │
      ▼
7. Off-Guideline Gate (§5.2b) & Post-Segmentation Count Gate (§5.3) & Cursive Gate (§5.4)
      │
      ▼
8. Feature Extraction & Stroke Tracing (slant v5, spacing, baseline, size, SVG d-paths)
      │
      ▼
9. HTR Annotation, Word Alignment & CTC Letter Zoning (in submissions.py, non-rejecting)
      │
      ▼
10. CNN Letter-Formation Inference & ScoreProvider + Diagnostic Overlay
```

**Step 0 is out of this document's scope, deliberately.** Magic-byte file-signature validation, the decompression-bomb pixel-dimension cap, and unconditional EXIF stripping are security/privacy controls, not data-quality checks — they're specified in full in SECURITY.md §4 and run in ARCHITECTURE.md §8's step 1, before this pipeline (and its own Quality Gate, §2) ever sees the file. Listed here only so the full upload-to-response path is visible in one diagram.

Two things to notice about the rest of this ordering, since they weren't obvious going in:

- **Guide-line detection happens before deskew, and drives it.** **System requirement:** WriteWise supports worksheets written on a Grade 3 handwriting pad or any paper with three printed ruling guidelines (topline/midline/baseline); no custom WriteWise template is required. Unruled sheets are rejected by the quality gate with `QUALITY_GATE_NO_GUIDELINES` (persisted as `rejected` with a reason). Because ruling is guaranteed for accepted submissions, no school-specific assumption is needed. That means the guide lines are a more reliable deskew-angle source than trying to infer rotation from the handwriting itself, and once deskewed, the guide lines' y-positions directly define line boundaries — no separate ink-density row-projection step is needed for line segmentation.
- **Segmentation stops at word-level.** The CNN receives whole-word crops, not individual letters. Cursive strokes connect letters within a word, and automatic letter-level segmentation is a genuinely hard, error-prone problem (even the CCC/C-Cube academic benchmark dataset needed *manual* character extraction from cursive words). Given the compressed timeline and that Phase 1 calibration-data integrity is the project's top-flagged risk, this pipeline does not attempt it. See §5 and §6.2 for how spacing is still measured at near-letter granularity without full letter segmentation.

---

## 2. Quality Gate

Runs first, before any of the real processing. Fails fast with a specific reason if the photo itself is unusable — protects Phase 1 calibration data from being built on garbage input.

| Check | Method | Reject if | Note |
|---|---|---|---|
| Blur | Noise-filtered Laplacian variance around stroke candidates on a normalized 1500px short side, compensated for faint readable strokes | variance < 15 | Excludes blank margins, long horizontal/vertical rules (including rotation up to 15 degrees), and dashed midlines aligned to detected ruling angles |
| Brightness | Grayscale mean intensity, with local writing detail for bright captures | mean < 50, or mean > 210 **and** local stroke contrast < 12 | Readable white paper may exceed 210 and still pass; brightness alone does not establish overexposure |
| Contrast | 90th percentile of local paper-minus-stroke intensity differences | < 12, or fewer than 100 candidate pixels | Nearby paper is estimated with morphological closing, reducing sensitivity to gradual lighting gradients and the proportion of blank paper |
| Resolution | Shorter image side | < 1500px | Proxy check — guide-line pixel spacing isn't known yet at this stage, so this rules out heavily downscaled/screenshotted images by absolute size instead |

Checks fail fast in this order: resolution, brightness, contrast, then blur. This gives dark, washed-out, and low-contrast captures an appropriate lighting/contrast reason before evaluating focus. Detail measurements share one normalized image and candidate mask. A 3×3 median filter reduces sensor/JPEG noise; a 41×41 closing kernel estimates the paper background. Candidates require a local intensity difference of at least 12 and connected components of at least 16 pixels, so weak paper noise cannot outnumber actual strokes and dominate the contrast statistic. Long rules and a 2% image-edge margin are suppressed; short collinear structures are joined to identify dashed midlines, aligning only the measurement mask to ruling angles from the longest detected lines for tilted captures. The image itself is not changed by this quality check. A 7×7 neighborhood around remaining candidates supplies the focus measurement. For faint readable strokes, focus variance is multiplied by `max(1, 24 / local_contrast)^2` to avoid confusing low derivative amplitude with defocus. This mask is a geometric heuristic, not handwriting recognition. Existing `QualityMetrics` fields remain available: `contrast_std` is the global diagnostic standard deviation, while contrast rejection details report local stroke contrast (zero when insufficient qualified detail remains); `blur_variance` is the compensated variance in stroke neighborhoods.

**All thresholds are provisional defaults.** Retaining the numeric blur cutoff of 15 after changing its measurement region does not establish field calibration. Synthetic regression tests cover readable white paper, sparse/faint strokes, gradual shadows, mild sensor noise, rotated pages, washed-out/low-contrast captures, and blurred handwriting beside sharp continuous/dashed rules. Real-photo validation must label capture readability independently and measure false rejection/acceptance rates across devices and lighting conditions. Freeze chosen thresholds before evaluating a separate image set. These checks do not establish scoring accuracy, detect every local glare patch/occlusion, or correct perspective distortion. Retake guidance must preserve the original handwriting; never ask for retracing to satisfy a capture check.

Rejected submissions are **not discarded** — per ARCHITECTURE.md, they're persisted as a `Submission` row with status `rejected`, the image, and the failure reason, so Phase 1 usability findings aren't lost.

---

## 3. Preprocessing

Runs on every image that clears the quality gate.

1. **Grayscale** — `cv2.cvtColor(img, COLOR_BGR2GRAY)`.
2. **Denoise** — median blur (`cv2.medianBlur`, 3×3) to preserve sharp stroke edges.
3. **Background illumination normalization (`preprocessing.py`)** — estimates local paper illumination via morphological dilation (`k_size = max(31, odd(int(max(h, w) * 0.015)))`) and divides out lighting gradients via `cv2.divide(denoised, bg, scale=255)`.
4. **Threshold** — inverted Otsu binarization (`cv2.threshold(norm, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)`), yielding ink = `255` and background = `0`.

Deskew is **not** part of this stage — it depends on guide-line detection (§4) running first.

---

## 4. Guide-Line Detection, Scale Normalization & Deskew

1. **First-pass detect & deskew** — detect baseline, midline, and topline as near-horizontal line segments via `cv2.HoughLinesP` on the thresholded image, using a fixed `12px` minimum line spacing so compact rulings on distant or lower-resolution captures are not dropped. Rotate the image level via `cv2.warpAffine` using only the guide-line angle (not handwriting slant). When color is available (`deskewed_color`), symmetric local **red prominence** (`r_ch - max(g_ch, b_ch)` minus vertical background) and **blue prominence** (`b_ch - max(r_ch, g_ch)` minus vertical background) are extracted (`> 8`, horizontally opened, ORed into `h_only`) so faint blue or red rulings on blue-red-blue pad paper survive under warm indoor lighting. When grouping 3-line triples, weak interior horizontal peaks (e.g., wide cursive strokes or ligatures) are skipped if the next peak is stronger and yields better ruling symmetry.
2. **Global spacing filter & interior row interpolation (`_interpolate_missing_rulings`)** — after filtering detected triples for global spacing consistency (`0.6 <= sp / med_sp <= 1.5`), `_interpolate_missing_rulings()` recovers occluded interior 3-line rows on regular grids (`len(baseline_y) >= 2`). Using median `med_sp1` / `med_sp2` and nominal single-row `unit_pitch`, gaps at integer multiples (`2×` or `3×`, within `±15%`) are filled **only** when the candidate core band (`[cand_mid:cand_base, 0.05*w:0.95*w]`) contains sufficient stroke-only handwriting ink (`>= max(40, int(0.12 * med_sp2**2))`). Intentionally blank skipped rows are never interpolated.
3. **Scale normalization (§3a)** — compute the median midline-to-baseline height (`unit_height`) across detected rulings and resize the source color image toward a canonical **100px** unit height (clamped to `0.33×–3.0×`, skipped within `±10%` of 100px, and capped at a **5200px** working long side so upscaling never blows up memory). If the first pass detects zero rulings (for example, `~1px` guidelines erased by the 3×3 median filter), the pipeline retries detection once on an upscaled copy (up to `2×`, within the 5200px cap) before falling through to `QUALITY_GATE_NO_GUIDELINES`. Downscaling uses `INTER_AREA`; upscaling uses `INTER_CUBIC`. Pass 2 re-runs preprocessing (`preprocess_array`) and guide-line detection/deskew on the resized image, falling back to pass 1 if guidelines are lost.
4. **Storage consistency** — whenever the image is resized or deskewed (`>= 0.1°`), `CVPipelineResult.normalized_image_bytes` carries the EXIF-free re-encoded JPEG so stored submission images match bounding boxes and guide-line overlays 1:1.
5. Post-deskew, the guide lines are horizontal and their y-positions become the reference geometry for everything downstream: line boundaries (§5.1), baseline deviation (§6.3), and size-consistency normalization (§6.4, §6.5). In §5.2 projection masking, horizontal ruling-remnant removal uses `h_len = max(80, int(img_w * 0.12))` and `max_ruling_h = max(5, int(unit_height * 0.20))` so thick letter stems are preserved at canonical scale.

---

## 5. Segmentation

### 5.0 Guideline Presence Gate
WriteWise requires standard 3-line penmanship ruling (topline, midline, baseline) to measure letter size consistency and baseline alignment. If guide-line detection (§4) finds zero valid rulings:
- Inspect inner image area for handwriting ink presence ($\ge 250$ stroke pixels).
- If cursive handwriting exists on unruled or plain paper, reject immediately with code `QUALITY_GATE_NO_GUIDELINES` (`422 Unprocessable Entity`).
- If no handwriting ink is present either, fall through to word segmentation mismatch ("No handwriting detected").

### 5.1 Line Segmentation
Each text line's row band is defined directly from consecutive detected baselines (post-deskew) — not from an ink-density row projection. This is more robust than ink-based detection because it doesn't depend on how much or how consistently the student wrote on a given line.

### 5.2 Word Segmentation
Within each line's row band:
1. **Color-aware + bridge-preserving ruling suppression** — when color is available, `_suppress_color_rulings` suppresses local chromatic red and blue ruling pixels (`prominence >= 12`) in `proj_mask` only where grayscale intensity is lighter than a dark-ink floor (`gray > 75`), preserving crossing pen strokes. `_erase_ruling_strip_preserving_bridges` tracks curved/bowed rulings across horizontal slices (`_track_local_ruling_y`) and removes strips around `topline_y`, `midline_y`, and `baseline_y` (plus bare nominal-row remnants when tracking shifts) while preserving columns that carry stroke ink both above and below the strip (or thick sloping ligatures).
2. **Connected-component core-zone x-span grouping + floating diacritic attachment** — `_extract_line_core_groups` runs `cv2.connectedComponentsWithStats` per line band, discards micro-specks, borders, thin horizontal ruling slivers near guidelines (`h <= max_sliver_h` and `w/h >= 3.5`), descenders connected across `prev_base_y` to row `i - 1`, and ascender overhangs/bleed from row `i + 1` across `base_y` (`_is_ascender_bleed_from_below`). It extracts each core component's x-span inside `[midline_y - 0.15 × unit_height .. baseline_y + 0.15 × unit_height]`, merges overlapping x-spans into `_CoreGroup`s, and attaches floating diacritics (`i`-dots, `t`-crossbars) within `max(10, int(0.30 * unit_height))`.
3. **Worksheet-wide 1D log-space bimodal gap thresholding** — `_compute_worksheet_split_threshold` pools non-fissure inter-group core gaps (`gap_norm = gap_px / unit_height >= 0.08`), caps wide gaps at `1.25×`, and runs 1D variance minimization in log-space (`np.log(np.minimum(vals, 1.25))`), requiring `high_mean >= 1.6 * max(low_mean, 0.12)` and `high_mean >= 0.35`. The threshold is bounded to **`[0.35, 0.95] × unit_height`** (`MIN_WORD_GAP_RATIO = 0.35`, `MAX_WORD_GAP_RATIO = 0.95`), falling back to **`DEFAULT_WORD_GAP_RATIO = 0.50`** when sparse or unimodal. Consecutive `_CoreGroup`s with `gap_norm < threshold` (or `gap_px < 12`) are grouped into `WordSegment` crops retaining ascenders, descenders, and diacritics.

Tall, narrow word candidates are checked for straightness before being rejected as vertical margins: fit a line through their per-row ink centers and reject when the RMS deviation is below `max(2px, 0.04 × guideline unit height)`. This preserves curved single letters such as cursive `f` while retaining the core-zone ink requirement that prevents descender fragments from becoming words on neighboring rows.

### 5.2b Off-Guideline Placement Gate
If 3-line guidelines were detected on the page, but the student placed their writing in headers, margins, or white space outside the ruling bands:
- Compute stroke ink mass inside guideline bands vs. outside guideline bands (with printed ruling remnants suppressed).
- If $\ge 65\%$ of page handwriting ink is outside the guideline bands and 0 (or insufficient) words are detected inside the ruling core, reject with code `QUALITY_GATE_OFF_GUIDELINES` (`422 Unprocessable Entity`).

### 5.2c Target-Aware Bidirectional Reconciliation (`backend/app/cv/reconciliation.py`)
*(Execution note: in `segmentation.py`, §5.2c reconciliation runs **before** the §5.2b Off-Guideline Placement Gate and §5.3/§5.4 gates.)*
When `target_words` or `expected_word_count` is provided, `segmentation.py` invokes `reconciliation.py` across single- and multi-line worksheets:
1. **Pass A (`reconcile_over_split_words`, `N > M`)** — merges same-line over-split fragments (never across line breaks). Computes the worksheet median inter-word gap ratio `med_word_gap`, floored at `MIN_WORD_GAP_RATIO` (**`0.35`**, fallback `0.75`), and enforces a hard gap guardrail rejecting any pair with `g_norm > 0.85` OR `g_norm > 1.25 * med_word_gap`. When `target_words` is present, scores merges using `CHAR_WIDTH_PRIORS` alignment (`align_words_to_targets`) and a `1.65 × expected_px` merged-width ceiling (with a detached-fragment bonus for narrow pieces `< 1.10 × unit_height`); when only `expected_word_count` is present, merges narrow fragments with `g_norm <= 0.65`.
2. **Pass B (`reconcile_merged_words`, `0 < N < M`)** — uses width-prior alignment (`align_words_to_targets` plus oversized crops `>= 1.45 × expected_single`) to localize merged `(target[j], target[j+1])` slots, searches a `±22%` window around the expected prior split ratio `p_left / (p_left + p_right)` in the crop's **core-zone** vertical projection (`[midline_y - 0.15 × unit_height .. baseline_y + 0.15 × unit_height]`), and splits only where a physical clear gap or genuine low-ink valley exists (`<= 0.35 × med_core` and `<= max(ink_threshold + 2, int(0.08 * unit_height))`). Falls back to `_find_best_tight_split_x` when `target_words` is absent.
3. **Pass C (`htr_tiebreak_reconciliation`, optional HTR tie-breaker)** — invoked only when `target_words` is non-empty, `0 < |N - M| <= 2`, and `transcribe_fn` is provided (wired from `submissions.py` only when the HTR model is active, never in stub mode). Loops up to 2 steps, evaluating up to 3 top relaxed geometric proposals (`g_norm <= 1.15` merges when `N > M`, or widest-crop core-zone valley splits when `N < M`). Accepts a proposal only if candidate HTR texts are non-empty, target similarity improves by `>= +0.10`, and affected pieces match with similarity `>= 0.35`. If `validate_segmentation` (§5.3) still rejects with `SEGMENTATION_COUNT_MISMATCH`, `PostSegmentationRejection.detected_text` is populated from the HTR transcriptions and returned in `rejection["details"]["detected_text"]`.

### 5.3 Post-Segmentation Gate (`validate_segmentation`)
Compares detected word count to `expected_word_count` (from `len(target_text.split())`):
- `detected == 0` → reject (`SEGMENTATION_COUNT_MISMATCH`).
- `expected == 1` → requires exact `1` word.
- `expected == 2` → accepts `2..3` words.
- `expected >= 3` → accepts `[max(2, expected - max(1, floor(0.20 * expected))), expected + max(1, ceil(0.25 * expected))]`.

### 5.4 Script Validation Check (Cursive Connectivity Gate — `validate_cursive_script`)
WriteWise specifically evaluates cursive penmanship. To prevent printed (manuscript) handwriting from proceeding to scoring:
- Measure horizontal stroke connectivity across qualifying multi-letter words (ruling lines masked out so guide lines do not act as false ligatures).
- **Single qualifying word (`len(word_ratios) == 1`):** reject with `QUALITY_GATE_SCRIPT_NOT_CURSIVE` if `mean_ratio < 0.35`.
- **Two or more qualifying words (`len(word_ratios) >= 2`):** reject if `mean_ratio < 0.40` or `failing_fraction >= 0.70`.

---

## 6. Feature Extraction

All four criteria operate on the binarized (post-threshold) image, per word.

### 6.1 Slant Uniformity
1. Normalize each word crop to a **64px baseline-to-midline unit**, with known foreground polarity. Use smooth interpolation, pad the crop, and strip bare printed ruling rows while retaining both crossing strokes and stems terminating on the midline/baseline. If median horizontal stroke width on the normalized crop is `< 2.5px`, apply a light `3×3` cross dilation so thin pencil strokes resolve distinct left and right edges. This representation is used only for slant; other criteria retain their existing inputs.
2. **Tier 1 (LSD paired stems — primary):** Run OpenCV's Line Segment Detector and pair opposite edges (`>= 40%` of a guideline unit each) with similar directions (`<= 12°`), a narrow ink-filled gap (`<= 32%` of a unit), and at least **35% of a guideline unit** of shared vertical overlap. Each edge can support one centerline. Aligned centerlines split by a crossbar reconnect when ink bridges the short gap. Diagonal candidates above **25°** require **65%** of a unit, and those above **35°** require **85%**. This reduces the influence of short joins while allowing sustained steep stems up to **45°**.
3. **Tier 2 (Shear-projection vertical-run fallback):** When Tier 1 finds no paired stems on a word (e.g., gently curved or wobbly cursive), mask out solid non-stroke blobs wider than `_MAX_STEM_WIDTH` and sweep shear angles across `[-45°, +45°]` (1° step), scoring continuous vertical ink runs (`>= 35%` of a unit, with the same `65%`/`85%` height floors on winning peaks above `25°`/`35°`). Require at least 2 distinct horizontal stroke clusters, a sharp directional peak (`peak >= 1.6×` median off-peak energy at `|θ - θ*| >= 15°`), and a narrow above-half-max lobe (`std <= 10°`) so blank, horizontal, solid-blob, and circular/isotropic crops still return unavailable (`None`).
4. Report **lean** as the span-weighted mean of the centerline angles (Tier 1) or local energy-weighted peak angle (Tier 2). Positive angles lean forward and negative angles lean backward. Also report the within-word spread, which can be large even when opposing angles average to near zero.
5. Exclude words without supported slant evidence from the worksheet aggregate, and weight word angles by `slant_segment_count` so multi-stem words dominate over single-stem outliers. A worksheet needs measurements from at least **25% of its words** and at least **two words** on a multiword sample to receive a slant score. A single-word sample can be scored from one supported word. Per-word vectors and evidence counts remain available when the aggregate is unavailable.

New measurements use `slant_analysis.method = "lsd_stems_shear_v5"`. The `slant_segment_count` field counts paired centerlines (Tier 1) or distinct supporting vertical stroke clusters at the peak shear angle (Tier 2). `slant_analysis` also records the number of measured and total words and the RMS within-word spread. Earlier methods retain their original measurements and count semantics. Keep method versions separate in calibration.

The evidence cutoffs, angle target, and variation tolerances are provisional. The score uses the worksheet mean angle and between-word spread. The diagnostic overlay also uses an **8°** within-word spread threshold to flag mixed stem directions. Round, faint, or fragmented strokes can yield unavailable measurements, and long joins can resemble stems. Validate against teacher-marked worksheets before claiming general accuracy or tuning the penalties.

*(Considered and rejected: a PCA/image-moments approach on ink-pixel spread. Cursive words are wide and horizontally dominant in overall shape, so the dominant PCA axis tends to track word direction rather than stroke lean — it would need extra correction the line-segment-filtering approach avoids by construction.)*

### 6.2 Spacing (`backend/app/cv/features/spacing.py`)
Reuses inter-word and intra-word gaps computed during word segmentation (§5.2):
- **Word-to-word spacing** = mean/sample std (`ddof=1`) over word boundary gaps after **missing-word chasm filtering** (`_filter_missing_word_chasms`: excludes isolated outliers `>= 4.5×` unit height that are also `>= 2.5×` peer median).
- **Letter-to-letter spacing** = mean/std over narrower within-word gaps (a rhythm/regularity proxy, not verified character boundaries).
- **Single-word / empty-gap nullable semantics:** When no inter-word gaps exist (e.g., single-word worksheet), `word_spacing` returns `MetricSummary(mean=None, std=None)`, `CalibratedScoreProvider` returns `spacing_score = None` (`N/A`), and `SpacingOverlay` carries `not_applicable_reason = "Single-word sample: no word spacing to evaluate"`.

### 6.3 Baseline Alignment (`backend/app/cv/features/baseline.py`)
`measure_word_baseline()` strips bare printed topline/midline pixels (`_strip_upper_ruling_band`) and baseline fragments using outside-word context (`rule_span = max(20, round(1.25 * unit_height))`), adapts `effective_baseline_y` to local ruling bow within `±0.18 × unit_height`, preserves **8-connected diagonal/curved cursive ligatures** down to `effective_baseline_y`, caps body search below baseline at `0.35 × unit_height` (excluding descenders `q, f, g, y, p`), and computes the word's resting baseline `y_bottom` as the **60th percentile of per-column ink bottoms** (`np.percentile(col_bottoms, 60)`), returning `(round(abs(y_bottom - effective_baseline_y) / unit_height, 2), y_bottom)`.

### 6.4 Size Consistency (`backend/app/cv/features/size.py`)
1. Strips bare horizontal printed rulings with explicit foreground polarity (`_strip_bare_horizontal_rulings(..., ink_is_light=True)`).
2. Measures ink height within an **asymmetric core band** `[midline_local - 0.45 × unit_height .. baseline_local + 0.25 × unit_height]`, taking the **median per-column vertical ink span** across body columns `>= max(4.0, 0.20 × unit_height)` (with a `1.70 × unit_height` cap fallback for drifted words), normalized against `unit_height` (§6.5).
3. Aggregates across words as `{ mean, std }` (sample standard deviation `ddof=1`, not variance). `CalibratedScoreProvider` penalizes both `|size_mean - 1.0|` and `max(0.0, size_std - 0.06)`.

### 6.5 Normalization Reference
All ratios above (baseline deviation, size consistency) — and, implicitly, spacing — are normalized against the **detected baseline-to-midline pixel distance** for that worksheet, not "average letter height in the image" (an earlier ARCHITECTURE.md decision, superseded here now that guide lines are confirmed present). Guide-line spacing is a fixed external reference printed on the page, independent of how the student actually writes — using it avoids the circularity of normalizing handwriting-quality measurements against a reference derived from that same handwriting. It remains fully scale-invariant (guide-line spacing in pixels scales with camera zoom/distance exactly like letter height would), so this doesn't reintroduce the physical-scale-marker problem ARCHITECTURE.md's original decision was avoiding.

---

## 7. CNN Handoff

Per detected word, crop from the **deskewed grayscale image** (post-deskew, pre-binarization) using the word's bounding box — computed on the binarized image, but applied to the grayscale source. The binarized image stays internal to this pipeline's own geometric measurements (§6); the CNN gets the richer grayscale crop, since a hard black/white image throws away stroke-quality signal (smoothness, pressure variation, anti-aliased edges) a classifier can use to judge letter formation.

This crop format is the full extent of this document's involvement with the CNN — everything after receiving it (model architecture, inference, letter-formation output interpretation) belongs to `ML_PIPELINE.md`.

---

### 7b. Handwritten Text Recognition (HTR) & CTC Alignment

In `backend/app/api/submissions.py` (running **after** `run_cv_pipeline()` and before CNN inference, with an optional `transcribe_fn` callback also passed into Pass C reconciliation §5.2c), SimpleHTR (`backend/app/ml/htr.py`) transcribes each word crop to annotate `raw_output` and guide per-letter zoning (see ADR 0003):

1. **Ruling line suppression & binarization** — HSV color filtering + morphological horizontal line removal, isolating foreground ink via `binary_mask` or background normalization + Otsu.
2. **Preprocessing** — resize to 32px height (preserving aspect ratio), pad to 128×32 with white background, normalize to `[0, 1]`, and **transpose to width-first `(128, 32, 1)`** (recording `effective_width_ratio` for CTC alignment).
3. **CTC inference & alignment** — `predict_word_with_probs()` runs greedy CTC decoding plus returns full timestep probabilities (`ctc_probs`) for `ctc_forced_align()` letter zoning (§10.3).
4. **Non-rejecting annotation** — `verify_target_text()` computes cursive-aware Levenshtein similarity (`0.25` cost for `CURSIVE_CONFUSION_PAIRS`) and records `detected_text`, `transcription_similarity`, and `casing_mismatches` on `raw_output`. **`TARGET_TEXT_MISMATCH` rejection was removed** so legitimate student cursive is never blocked by HTR misreads (`bypass_text_check` stays in the form signature only for backwards compatibility).

**Stub mode:** when `ENVIRONMENT=test`, `HTR_MODEL_ARTIFACT_PATH` is empty, or model loading fails, `app/ml/htr.py` falls back gracefully to deterministic stub mode without crashing startup.

---

## 8. Output Schema

Stored in `measurement.raw_output` (image coordinates have `y` increasing downward, so `topline_y < midline_y < baseline_y`):

```json
{
  "guide_lines": {
    "topline_y": [386, 472, 558],
    "midline_y": [412, 498, 584],
    "baseline_y": [438, 524, 610],
    "deskew_angle": 0.42
  },
  "slant_analysis": {
    "method": "lsd_stems_shear_v5",
    "measured_words": 8,
    "total_words": 9,
    "within_word_std_deg": 4.2
  },
  "detected_text": "the quick brown fox",
  "transcription_similarity": 0.89,
  "casing_mismatches": [],
  "lines": [
    {
      "line_index": 0,
      "words": [
        {
          "word_index": 0,
          "bbox": [120, 384, 96, 62],
          "slant_deg": 12.4,
          "slant_std_deg": 3.1,
          "slant_segment_count": 4,
          "baseline_deviation_ratio": 0.04,
          "measured_baseline_y": 439.0,
          "size_ratio": 0.94,
          "stroke_paths": ["M 122 435 L 130 412 ..."],
          "letter_formation_score": 74.2,
          "saliency_polygons": [],
          "alignment_status": "matched",
          "transcription": "the",
          "casing_note": null,
          "letter_zones": []
        }
      ],
      "word_gaps": [1.8, 2.1, 1.9],
      "intra_word_gaps": [0.3, 0.4, 0.35, 0.28]
    }
  ],
  "aggregate": {
    "slant": { "mean": 12.4, "std": 3.1 },
    "word_spacing": { "mean": 1.93, "std": 0.15 },
    "letter_spacing": { "mean": 0.33, "std": 0.06 },
    "baseline_deviation": { "mean": 0.05, "std": 0.02 },
    "size_consistency": { "mean": 0.94, "std": 0.05 },
    "letter_formation": { "mean": 74.2, "std": 9.6 }
  }
}
```

`slant_deg`, `slant_std_deg`, `aggregate.slant.{mean,std}`, `aggregate.word_spacing.{mean,std}`, and `aggregate.letter_spacing.{mean,std}` are nullable (`null` when unsupported or single-word).

---

## 9. Module Structure

```
backend/app/cv/
├── __init__.py
├── models.py             # typed dataclasses for MeasurementData & pipeline outputs
├── quality_gate.py       # §2
├── preprocessing.py      # §3
├── guide_lines.py        # §4
├── segmentation.py       # §5 (includes PostSegmentationRejection)
├── reconciliation.py     # §5.2c
├── alignment.py          # word-to-target alignment & CHAR_WIDTH_PRIORS
├── tracing.py            # §10 — stroke skeleton SVG d-paths & CTC-assisted letter zoning
├── pipeline.py           # orchestrator — chains stages, assembles §8 output
└── features/
    ├── __init__.py       # extract_features(...) orchestrator
    ├── utils.py          # get_ink_mask and shared helpers
    ├── slant.py          # §6.1 — analyze_word_slant(...) / compute_word_slant(...)
    ├── spacing.py        # §6.2 — compute_spacing_metrics(...)
    ├── baseline.py       # §6.3 — measure_word_baseline(...)
    └── size.py           # §6.4 — compute_size_ratio(...)
```

- Each stage is a pure function with zero shared mutable state, unit-tested in isolation (`backend/tests/cv/`).
- Errors raise typed exceptions (`QualityGateRejection`, `PostSegmentationRejection`), caught at the API layer and mapped to the standard `{ error: { code, message, details } }` envelope.

---

## 10. Stroke Tracing & Letter Zoning (`backend/app/cv/tracing.py`)

### 10.1 Morphological Skeleton & SVG Path Extraction
`extract_stroke_svg_paths()` runs inside `extract_features()` (`features/__init__.py`). It first suppresses guidelines (`suppress_guidelines_preserving_strokes`), thins ink strokes into 1-pixel skeletons, traces ordered contours simplified with `cv2.approxPolyDP`, and exports SVG path `d` strings (`"M x y L x y ..."`, `list[str]`) rendered as `<path>` vectors in the interactive overlay.

### 10.2 CTC-Assisted Letter Zone Segmentation
`segment_word_letter_zones()` runs in `submissions.py` (`_annotate_raw_output_words`) after HTR `ctc_probs` and `align_words_to_targets()` are computed. Primary letter positioning uses **CTC Viterbi forced alignment** (`ctc_forced_align` in `app/ml/htr.py` using `ctc_probs` + `effective_width_ratio`, producing `peak_t` and `confidence`), falling back to **`CHAR_WIDTH_PRIORS`** (`app/cv/alignment.py`) when HTR is unavailable, then snapping boundaries to Gaussian-smoothed vertical projection valleys (`_snap_split_to_valley`: ±15% snap radius for CTC, ±25% for priors).

---

## 11. Performance Budget

**Target: under 5 seconds** for the full CV portion of this document (quality gate through feature extraction) on a typical single-worksheet photo. This does not include CNN inference time, which is `ML_PIPELINE.md`'s budget to define separately.

This number matters beyond raw UX: DESIGN.md's loading state is simulated/timed staged progress text, not real backend stage streaming — the fake progress sequence has to be calibrated against how long the backend actually takes, or the UI finishes "Analyzing..." before results actually arrive. It also needs to leave headroom for CNN inference on top of it, while keeping total end-to-end processing comfortably inside typical platform timeout windows (Railway/most reverse proxies default around 30–60s), since this is synchronous with no background job queue.

---

## 12. Testing Strategy

See **TESTING.md §4.1** — the single source of truth for this pipeline's unit test strategy (synthetic, ground-truth-asserting images, generated at test-run time) and how it fits into the full CI suite. (Superseded here; this section previously held that content directly.)

---

## 13. Known Risks & Open Items

- **Field calibration of newer CV upgrades** — quality-gate thresholds (§2) and the `lsd_stems_shear_v5` slant estimator (§6.1) are backed by synthetic regression suites and post-pilot improvements; fresh multi-device cohort validation is recommended before re-tuning `v5` scoring weights.
- **Letter-spacing approximation** — §6.2's within-word gap measurement is a rhythm/regularity proxy, not verified letter boundaries.
- **Word-level CNN scope** — segmenting to word-level rather than letter-level (§1, §5) is an intentional design boundary paired with `ML_PIPELINE.md`'s two-stage architecture and §10's CTC-assisted letter zoning.
