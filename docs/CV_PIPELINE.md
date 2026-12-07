# WriteWise — CV_PIPELINE.md

**OpenCV-Based Feature Extraction Pipeline — Build Guide**

- **Document type:** Internal engineering build guide (companion to PRD.md, ARCHITECTURE.md, DESIGN.md ML_PIPELINE.md, DATABASE.md, API_SPEC.md, TECH_STACK.md, SECURITY.md, TESTING.md, DEPLOYMENT.md)
- **Scope:** everything from a validated worksheet photo through to (a) raw per-criterion measurements and (b) word-crop images handed off for CNN classification. Does **not** cover CNN architecture, training, or inference (see `ML_PIPELINE.md`, not yet written) or score computation from raw measurements (see ARCHITECTURE.md §10, the `ScoreProvider` abstraction — already fully specified there).
- **Status:** Draft v1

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
1. Quality Gate ──────────────── reject (blur / brightness / contrast / resolution)
      │
      ▼
2. Preprocessing (grayscale → median blur → Otsu threshold)
      │
      ▼
3. Guide-Line Detection (Hough transform: baseline / midline / topline)
      │
      ▼
4. Deskew (rotate using guide-line angle)
      │
      ▼
5. Line Segmentation (row bands from deskewed guide lines)
      │
      ▼
6. Word Segmentation (column-gap projection per line)
      │
      ▼
7. Post-Segmentation Gate ─────── reject (detected word count vs. target text)
      │
      ▼
7b. Target Text Verification ──── reject (HTR-detected text ≠ target text)
    (HTR model, cursive-aware Levenshtein — see ADR 0003)
      │
      ▼
8. Feature Extraction (slant, spacing, baseline, size — per word, on binarized image)
      │
      ▼
9. Output Assembly ──┬── Raw measurement JSON (→ Measurement record)
                     └── Grayscale word crops (→ CNN inference, ML_PIPELINE.md)
      │
      ▼
10. Stroke Tracing ──┬── SVG vector stroke paths (→ letter tracing overlay)
                     └── Letter zone segmentation (→ diagnostic feedback)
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
2. **Denoise** — median blur (`cv2.medianBlur`, small kernel, e.g. 3×3), not Gaussian. Median blur preserves edges, which matters because thresholding and line/contour detection downstream need sharp stroke edges — Gaussian blur would soften exactly the detail those steps rely on.
3. **Threshold** — Otsu's method (`cv2.threshold(..., THRESH_OTSU)`). Auto-picks the binarization cutoff from each image's own histogram rather than a fixed value, since lighting/exposure will vary across different phones and classrooms.

Deskew is **not** part of this stage — it depends on guide-line detection (§4) running first.

---

## 4. Guide-Line Detection, Scale Normalization & Deskew

1. **First-pass detect & deskew** — detect baseline, midline, and topline as near-horizontal line segments via `cv2.HoughLinesP` on the thresholded image, using a fixed `12px` minimum line spacing so compact rulings on distant or lower-resolution captures are not dropped. Rotate the image level via `cv2.warpAffine` using only the guide-line angle (not handwriting slant). When color is available (`deskewed_color`), symmetric local **red prominence** (`r_ch - max(g_ch, b_ch)` minus vertical background) and **blue prominence** (`b_ch - max(r_ch, g_ch)` minus vertical background) are extracted (`> 8`, horizontally opened, ORed into `h_only`) so faint blue or red rulings on blue-red-blue pad paper survive under warm indoor lighting. When grouping 3-line triples, weak interior horizontal peaks (e.g., wide cursive strokes or ligatures) are skipped if the next peak is stronger and yields better ruling symmetry.
2. **Global spacing filter & interior row interpolation (`_interpolate_missing_rulings`)** — after filtering detected triples for global spacing consistency (`0.6 <= sp / med_sp <= 1.5`), `_interpolate_missing_rulings()` recovers occluded interior 3-line rows on regular grids (`len(baseline_y) >= 2`). Using median `med_sp1` / `med_sp2` and nominal single-row `unit_pitch`, gaps at integer multiples (`2×` or `3×`, within `±15%`) are filled **only** when the candidate core band (`[cand_mid:cand_base, 0.05*w:0.95*w]`) contains sufficient stroke-only handwriting ink (`>= max(40, int(0.12 * med_sp2**2))`). Intentionally blank skipped rows are never interpolated.
3. **Scale normalization (§3a)** — compute the median midline-to-baseline height (`unit_height`) across detected rulings and resize the source color image toward a canonical **100px** unit height (clamped to `0.33×–3.0×`, skipped within `±10%` of 100px, and capped at a **5200px** working long side so upscaling never blows up memory). If the first pass detects zero rulings (for example, `~1px` guidelines erased by the 3×3 median filter), the pipeline retries detection once on an upscaled copy (up to `2×`, within the 5200px cap) before falling through to `QUALITY_GATE_NO_GUIDELINES`. Downscaling uses `INTER_AREA`; upscaling uses `INTER_CUBIC`. Pass 2 re-runs preprocessing (`preprocess_array`) and guide-line detection/deskew on the resized image, falling back to pass 1 if guidelines are lost.
4. **Storage consistency** — whenever the image is resized or deskewed (`>= 0.1°`), `CVPipelineResult.normalized_image_bytes` carries the EXIF-free re-encoded JPEG so stored submission images match bounding boxes and guide-line overlays 1:1.
5. Post-deskew, the guide lines are horizontal and their y-positions become the reference geometry for everything downstream: line boundaries (§5.1), baseline deviation (§6.3), and size-consistency normalization (§6.4, §6.5). In §5.2 projection masking, horizontal ruling-remnant removal is restricted to thin horizontal structures (`>= max(120px, 0.22 × img_w)` wide and excluding tall stroke pixels `>= max(5px, 0.20 × unit_height)` tall) so thick letter stems are preserved at canonical scale.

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
1. **Color-aware + bridge-preserving ruling suppression** — when color is available, `_suppress_color_rulings` suppresses local chromatic red and blue ruling pixels (`prominence >= 12`) in `proj_mask` only where grayscale intensity is lighter than a dark-ink floor (`gray > 75`), preserving crossing pen strokes. `_erase_ruling_strip_preserving_bridges` then removes horizontal strips around `topline_y`, `midline_y`, and `baseline_y` while preserving columns that carry stroke ink both above and below the strip (or thick sloping ligatures), keeping baseline-riding cursive joins intact.
2. **Connected-component core-zone x-span grouping + floating diacritic attachment** — `_extract_line_core_groups` runs `cv2.connectedComponentsWithStats` per line band, discards micro-specks, borders, and descenders connected across `prev_base_y` to row `i - 1`, and extracts each core component's x-span inside the core zone (`[midline_y - 0.15 × unit_height .. baseline_y + 0.15 × unit_height]`). Horizontally overlapping core x-spans are merged into `_CoreGroup`s, and small floating diacritics (`i`-dots, `t`-crossbars) are attached to the nearest compatible group within `0.30 × unit_height` horizontally (`max(10, int(0.30 * unit_height))`).
3. **Worksheet-wide 1D bimodal gap thresholding** — `_compute_worksheet_split_threshold` pools all non-fissure inter-group core gaps (`gap_norm = gap_px / unit_height >= 0.08`) across all lines on the worksheet and runs 1D variance minimization (Otsu / 2-means) to separate intra-word pen-lift gaps from inter-word spaces. The threshold is bounded to `[0.42, 0.95] × unit_height` (`MIN_WORD_GAP_RATIO = 0.42`, `MAX_WORD_GAP_RATIO = 0.95`), falling back to `DEFAULT_WORD_GAP_RATIO = 0.60` when gaps are sparse or unimodal below `0.42` (or `0.42` when all pooled gaps are `>= 0.42`). Consecutive `_CoreGroup`s with `gap_norm < threshold` (or `gap_px < 12`) are grouped into `WordSegment` crops using full-word bounding boxes (retaining ascenders, descenders, and attached diacritics).

Tall, narrow word candidates are checked for straightness before being rejected as vertical margins: fit a line through their per-row ink centers and reject when the RMS deviation is below `max(2px, 0.04 × guideline unit height)`. This preserves curved single letters such as cursive `f` while retaining the core-zone ink requirement that prevents descender fragments from becoming words on neighboring rows.

### 5.2b Off-Guideline Placement Gate
If 3-line guidelines were detected on the page, but the student placed their writing in headers, margins, or white space outside the ruling bands:
- Compute stroke ink mass inside guideline bands vs. outside guideline bands (with printed ruling remnants suppressed).
- If $\ge 65\%$ of page handwriting ink is outside the guideline bands and 0 (or insufficient) words are detected inside the ruling core, reject with code `QUALITY_GATE_OFF_GUIDELINES` (`422 Unprocessable Entity`).

### 5.2c Target-Aware Bidirectional Reconciliation (`backend/app/cv/reconciliation.py`)
When `target_words` or `expected_word_count` is provided, `segmentation.py` invokes `reconciliation.py` across single- and multi-line worksheets before post-segmentation gates run:
1. **Pass A (`reconcile_over_split_words`, `N > M`)** — merges same-line over-split fragments (never across line breaks). Computes the worksheet median inter-word gap ratio `med_word_gap`, floored at `MIN_WORD_GAP_RATIO` (`0.42`, fallback `0.75`), and enforces a hard gap guardrail rejecting any pair with `g_norm > 0.85` OR `g_norm > 1.25 * med_word_gap`. When `target_words` is present, scores merges using `CHAR_WIDTH_PRIORS` alignment (`align_words_to_targets`) and a `1.65 × expected_px` merged-width ceiling (with a detached-fragment bonus for narrow pieces `< 1.10 × unit_height`); when only `expected_word_count` is present, merges narrow fragments with `g_norm <= 0.65`.
2. **Pass B (`reconcile_merged_words`, `0 < N < M`)** — uses width-prior alignment (`align_words_to_targets` plus oversized crops `>= 1.45 × expected_single`) to localize merged `(target[j], target[j+1])` slots, searches a `±22%` window around the expected prior split ratio `p_left / (p_left + p_right)` in the crop's **core-zone** vertical projection (`[midline_y - 0.15 × unit_height .. baseline_y + 0.15 × unit_height]`), and splits only where a physical clear gap or genuine low-ink valley exists (`<= 0.35 × med_core` and `<= max(ink_threshold + 2, int(0.08 * unit_height))`). Falls back to `_find_best_tight_split_x` when `target_words` is absent.
3. **Pass C (`htr_tiebreak_reconciliation`, optional HTR tie-breaker)** — invoked only when `target_words` is non-empty, `0 < |N - M| <= 2`, and `transcribe_fn` is provided (wired from `submissions.py` only when the HTR model is active, never in stub mode). Loops up to 2 steps, evaluating up to 3 top relaxed geometric proposals (`g_norm <= 1.15` merges when `N > M`, or widest-crop core-zone valley splits when `N < M`). Accepts a proposal only if candidate HTR texts are non-empty, target similarity improves by `>= +0.10`, and affected pieces match with similarity `>= 0.35`. If `validate_segmentation` (§5.3) still rejects with `SEGMENTATION_COUNT_MISMATCH`, `PostSegmentationRejection.detected_text` is populated from the HTR transcriptions and returned in `rejection["details"]["detected_text"]`.

### 5.3 Post-Segmentation Gate
A technically-fine photo can still yield unusable segmentation output — a blank/unfinished worksheet, the wrong sheet photographed, or handwriting too faint to have survived the quality gate but too faint to segment. Since the expected word count is already known from the Activity's target text:

- Compare detected word count to expected word count.
- If detected count is wildly off (e.g., less than half of expected, or zero), reject — reusing the same rejected-`Submission` pattern as the quality gate (§2), not a separate failure path.

### 5.4 Script Validation Check (Cursive Connectivity Gate)
WriteWise specifically evaluates cursive penmanship. To prevent printed (manuscript) handwriting from proceeding to scoring:
- Measure horizontal stroke connectivity across qualifying multi-letter words (ruling lines masked out to prevent guide lines from acting as false ligatures).
- In cursive handwriting, characters within a word are joined by continuous entry/exit ligatures across the core ruling zone, producing connected components that span the majority of the word bounding box ($\ge 60\%-100\%$).
- In printed handwriting, each letter is an isolated glyph, resulting in disconnected components ($\le 35\%$).
- If average connectivity ratio $< 0.40$ or $\ge 70\%$ of qualifying words fail the connectivity threshold, reject with code `QUALITY_GATE_SCRIPT_NOT_CURSIVE` (`422 Unprocessable Entity`), persisting a rejected `Submission` row.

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

### 6.2 Spacing
Reuses the column-gap data already computed during word segmentation (§5.2) — no additional segmentation work needed:
- **Word-to-word spacing** = mean/std over gaps classified as word boundaries.
- **Letter-to-letter spacing** = mean/std over the narrower within-word gaps.

**Caveat:** the within-word gaps are *candidate* inter-letter gaps, not verified letter boundaries — a messy loop or crossed "t" can create a spurious dip in the ink-density profile. This measures spacing **rhythm/regularity**, which is what the criterion actually needs (consistency of spacing pattern), but the letter-spacing number specifically should be documented as an approximation, not ground truth.

### 6.3 Baseline Alignment
For each word: vertical pixel distance from the word's lower ink boundary to the detected baseline guide line (§4), converted to a normalized ratio (§6.5).

### 6.4 Size Consistency
Worksheets have a printed midline in addition to baseline (3-line guide ruling). For each word:
1. Measure the "core" ink height — the ink mass between baseline and midline, excluding ascender/descender strokes that extend above midline or below baseline.
2. Express as a ratio to the printed baseline-to-midline distance (§6.5).
3. Size-consistency score = variance of this ratio across all words in the submission.

This avoids the unfair comparison that raw word-bounding-box height would create (a word containing an ascender like "b" or "l" is naturally taller than one without, regardless of the student's actual size control).

### 6.5 Normalization Reference
All ratios above (baseline deviation, size consistency) — and, implicitly, spacing — are normalized against the **detected baseline-to-midline pixel distance** for that worksheet, not "average letter height in the image" (an earlier ARCHITECTURE.md decision, superseded here now that guide lines are confirmed present). Guide-line spacing is a fixed external reference printed on the page, independent of how the student actually writes — using it avoids the circularity of normalizing handwriting-quality measurements against a reference derived from that same handwriting. It remains fully scale-invariant (guide-line spacing in pixels scales with camera zoom/distance exactly like letter height would), so this doesn't reintroduce the physical-scale-marker problem ARCHITECTURE.md's original decision was avoiding.

---

## 7. CNN Handoff

Per detected word, crop from the **deskewed grayscale image** (post-deskew, pre-binarization) using the word's bounding box — computed on the binarized image, but applied to the grayscale source. The binarized image stays internal to this pipeline's own geometric measurements (§6); the CNN gets the richer grayscale crop, since a hard black/white image throws away stroke-quality signal (smoothness, pressure variation, anti-aliased edges) a classifier can use to judge letter formation.

This crop format is the full extent of this document's involvement with the CNN — everything after receiving it (model architecture, inference, letter-formation output interpretation) belongs to `ML_PIPELINE.md`.

---

### 7b. Target Text Verification (HTR)

Before passing word crops to CNN scoring, the pipeline verifies that the student actually wrote the target words specified in the activity — not different words or garbled scribbles. Full architectural rationale is in **ADR 0003** (`docs/adr/0003-htr-and-target-text-verification.md`); this section covers the pipeline integration only.

**Step sequence** (runs after post-segmentation gate, before feature extraction):

1. **Ruling line suppression** — HSV color filtering (blue/red notebook lines) + morphological horizontal line extraction, preserving vertical stroke intersections. Prevents guide lines from being read as text.
2. **Preprocessing** — each word crop is resized to 32px height (aspect-ratio preserved), padded to 128×32 with white background, normalized to [0, 1]. Matches the fixed input shape of the CTC sequence model.
3. **CTC inference** — a lightweight SimpleHTR model (separate `.keras` artifact from the scoring CNN, loaded at startup from Supabase Storage) transcribes each word crop independently via greedy best-path decoding.
4. **Cursive-aware Levenshtein verification** — a custom similarity metric with reduced penalty (0.25 instead of 1.0) for known cursive confusion pairs (`a`↔`e`, `n`↔`u`, `l`↔`t`, etc.). Combined score = 50% global string similarity + 50% word-level average. Passes if ≥ 0.65 combined and no individual word < 0.60.

**Rejection:** submissions failing verification are rejected with error code `TARGET_TEXT_MISMATCH` (422), following the same rejected-`Submission` persistence pattern as the quality gate (§2) and post-segmentation gate (§5.3).

**Bypass:** the submission endpoint accepts an optional `bypass_text_check` flag (API_SPEC §3.3) allowing teachers to override HTR rejection when the handwriting is legitimate but the model misreads it.

**Stub mode:** in `ENVIRONMENT=test` or dev without `HTR_MODEL_ARTIFACT_PATH` configured, the HTR model falls back to a deterministic stub that accepts all submissions — unblocking development and CI without requiring a real model artifact. Unlike the scoring CNN (AGENTS.md §6 Rule #13), this graceful fallback is intentional: target text verification is a quality gate enhancement, not core scoring.

---

## 8. Output Schema

Stored as the `Measurement` record's raw JSON. Single unified structure — Phase 1's raw-measurement display, Phase 2's diagnostic overlay rendering, and the scoring engine (ARCHITECTURE.md §10) all read from this same shape, rather than each stage inventing its own partial output.

```json
{
  "guide_lines": {
    "baseline_y": [412, 498, 584],
    "midline_y": [438, 524, 610],
    "topline_y": [386, 472, 558]
  },
  "lines": [
    {
      "line_index": 0,
      "words": [
        {
          "word_index": 0,
          "bbox": [x, y, w, h],
          "slant_deg": 7.2,
          "baseline_deviation_ratio": 0.04,
          "size_ratio": 0.91
        }
      ],
      "word_gaps": [1.8, 2.1, 1.9],
      "intra_word_gaps": [0.3, 0.4, 0.35, 0.28]
    }
  ],
  "aggregate": {
    "slant": { "mean": 6.8, "std": 1.4 },
    "word_spacing": { "mean": 1.93, "std": 0.15 },
    "letter_spacing": { "mean": 0.33, "std": 0.06 },
    "baseline_deviation": { "mean": 0.05, "std": 0.02 },
    "size_consistency": { "mean": 0.89, "std": 0.08 }
  }
}
```

`word_gaps` / `intra_word_gaps` and all ratio fields are expressed relative to baseline-to-midline distance (§6.5).

---

## 9. Module Structure

```
backend/app/cv/
├── quality_gate.py       # §2
├── preprocessing.py       # §3
├── guide_lines.py         # §4
├── segmentation.py        # §5
├── reconciliation.py     # §5.2c
├── features/
│   ├── slant.py           # §6.1
│   ├── spacing.py         # §6.2
│   ├── baseline.py        # §6.3
│   └── size.py             # §6.4
├── pipeline.py             # orchestrator — chains stages, assembles §8 output
└── tracing.py              # §10 — stroke skeleton, SVG paths, letter zoning
```

- Each stage is a **plain function**, not a class — takes an image array (or the prior stage's structured output) in, returns structured data out. No shared mutable pipeline-object state between stages. This keeps every stage trivially unit-testable in isolation (see §12): `compute_slant(word_image)` can be tested standalone with a synthetic input and an expected angle, no pipeline scaffolding required.
- Errors are specific exception types raised from the relevant stage — `QualityGateRejection`, `SegmentationFailure`, etc. — caught once at the API layer and converted into ARCHITECTURE.md's standardized JSON error envelope (`{ error: { code, message, details } }`). Both gates in this pipeline (§2, §5.3) plug directly into error handling that already exists elsewhere in the system.

---

## 10. Stroke Tracing & Letter Zoning

Post-pipeline module (`backend/app/cv/tracing.py`) that generates explainable visual feedback artifacts from word crops, consumed by the diagnostic overlay engine (`backend/app/diagnostic/`).

### 10.1 Morphological Skeleton
Converts binary word crops into 1-pixel-wide stroke skeletons via iterative morphological thinning. The skeleton represents the pen's centerline path — used for SVG vector stroke rendering at arbitrary zoom levels without rasterization artifacts.

### 10.2 SVG Path Extraction
Traces the skeleton into ordered contour paths, simplified via `cv2.approxPolyDP`, and exported as canvas-space polyline coordinates. The frontend renders these as `<polyline>` SVG elements, enabling the letter tracing overlay to show the exact stroke path the student produced.

### 10.3 Letter Zone Segmentation
Segments a cursive word crop into approximate letter zones using vertical stroke-density projection. Each zone is a `LetterZone` with a character label (from the activity's target text), bounding box, and optional confidence. This provides spatially-anchored letter-level feedback without requiring the fragile full letter segmentation this pipeline deliberately avoids (§1, §5).

---

## 11. Performance Budget

**Target: under 5 seconds** for the full CV portion of this document (quality gate through feature extraction) on a typical single-worksheet photo. This does not include CNN inference time, which is `ML_PIPELINE.md`'s budget to define separately.

This number matters beyond raw UX: DESIGN.md's loading state is simulated/timed staged progress text, not real backend stage streaming — the fake progress sequence has to be calibrated against how long the backend actually takes, or the UI finishes "Analyzing..." before results actually arrive. It also needs to leave headroom for CNN inference on top of it, while keeping total end-to-end processing comfortably inside typical platform timeout windows (Railway/most reverse proxies default around 30–60s), since this is synchronous with no background job queue.

---

## 12. Testing Strategy

See **TESTING.md §4.1** — the single source of truth for this pipeline's unit test strategy (synthetic, ground-truth-asserting images, generated at test-run time) and how it fits into the full CI suite. (Superseded here; this section previously held that content directly.)

---

## 13. Known Risks & Open Items

- **Tunable constants** — the word-gap multiplier (§5.2, 2.5–3×) and all four quality-gate thresholds (§2) are starting defaults, not empirically validated. Flag for recalibration once real Phase 1 photos are flowing.
- **Letter-spacing approximation** — §6.2's within-word gap measurement is a rhythm/regularity proxy, not verified letter boundaries. Document this limitation wherever letter-spacing numbers are surfaced to teachers/parents.
- **Word-level CNN scope** — segmenting to word-level rather than letter-level (§1, §5) is a deliberate scope decision given cursive segmentation's difficulty, not an oversight. It does mean `ML_PIPELINE.md` needs to design around whole-word crops rather than isolated letters — flagged there, not resolved here.
