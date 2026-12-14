# WriteWise — Spearman's Rho Calibration & Scoring Integration Guide

This guide details how **Spearman's Rank Correlation Coefficient ($\rho$)** is analyzed from Phase 1 paired data, how empirical grading constants are derived, and how those results are integrated into WriteWise's automated scoring engine (`CalibratedScoreProvider`).

---

## 1. Executive Summary & Problem Context

WriteWise assesses cursive handwriting across five core criteria:
1. **Letter Formation** (CNN classification & regression)
2. **Size Consistency** (OpenCV guideline height ratio)
3. **Spacing** (OpenCV word & letter gap ratios; nullable `N/A` on single-word samples)
4. **Slant Uniformity** (OpenCV two-tier LSD paired-stem + shear-projection detector; nullable when unsupported)
5. **Baseline Alignment** (OpenCV ligature-preserving vertical deviation ratio)

### The Core Problem
Computer vision feature extraction produces physical, geometric measurements (angles in degrees, ratios, pixel distances). However, educational grading requires standardized rubric scores on a 0–100 scale (or 4 qualitative performance bands: *Needs Improvement*, *Developing*, *Satisfactory*, *Excellent*).

Arbitrary mathematical formulas cannot be guessed up-front. They must be **empirically calibrated** against human expert ground truth (elementary school teachers using standard cursive rubrics).

### Why Spearman's Rho ($\rho$) Instead of Pearson ($r$)?
Handwriting rubric scores are **ordinal** (discrete ranked bands: 1 to 4 or 12.5 to 87.5), not continuous intervals with normal distribution assumptions. Furthermore, human grading is monotonic rather than strictly linear. **Spearman's Rho ($\rho$)** evaluates whether rank order is preserved:
> *As geometric deviation increases, does the teacher's rubric score monotonically decrease?*

Per [PRD.md §11](./PRD.md), the research benchmark target was **$\rho \ge 0.70$ ($p < 0.05$)**; verified pilot results ($N = 52$) are documented in §7 below.

---

## 2. End-to-End Workflow & Architecture

```mermaid
flowchart TD
    A[Student Submissions Uploaded] --> B[OpenCV & CNN Extraction]
    B --> C[(public.measurement\nRaw Metrics)]
    D[Teacher Manual Rubric Grading] --> E[(public.manual_score\nTeacher Bands)]
    
    C & E --> F[research/export_dataset.py\nExport Paired Dataset]
    F --> G[research/analyze_correlations.py\nSpearman's Rho Analysis]
    
    G --> H{Spearman ρ >= 0.70?}
    H -- No --> I[Refine CV Algorithms / Investigate Pipeline]
    H -- Yes --> J[Derive Empirical Calibration Constants]
    
    J --> K[Update backend/app/scoring/provider.py\nCalibratedScoreProvider]
    K --> L[Flip Env: SCORING_ENGINE=calibrated]
    L --> M[Real-Time Automated Grading Live]
    G --> N[correlation_analysis_report.md\nThesis Defense Documentation]
```

---

## 3. Data Collection (Phase 1 — Completed)

In Phase 1 (`N = 52` paired worksheets across `13` students × `4` activities, `611` word crops):
- `SCORING_ENGINE=manual` ([`ManualScoreProvider`](../backend/app/scoring/provider.py#L189)). Score columns in `public.measurement` default to `NULL` at upload time.
- Teachers independently evaluate worksheets using the 4-band rubric (`Needs Improvement = 12.5`, `Developing = 37.5`, `Satisfactory = 62.5`, `Excellent = 87.5`; `spacing_band` is nullable for single-word worksheets via migration `20261125000000`).
- [`research/export_dataset.py`](../research/export_dataset.py) compiles anonymized paired records (`research/output/paired_measurements.csv`, `paired_crops.csv`, and `crops/`), including `return_reason` and `is_active_attempt`. [`research/calibration_filters.py`](../research/calibration_filters.py) excludes invalid returns (`wrong_worksheet`, `blurry_or_cropped`, `wrong_target_text`) by default.

---

## 4. Correlation Analysis & Threshold Derivation

[`research/analyze_correlations.py`](../research/analyze_correlations.py) processes paired records through two routines:

### A. Exact Tie-Corrected Spearman's Rank Correlation
Because 4-band rubric scores contain frequent ties, `analyze_correlations.py` computes the **exact tie-corrected Pearson correlation on fractional ranks** (`cov(rx, ry) / sqrt(var(rx) * var(ry))`) rather than the no-ties approximation, with two-tailed $p$-values from Student's $t$-distribution ($t = \rho\sqrt{(n-2)/(1-\rho^2)}$).

### B. Empirical Band Distribution Analysis & Cohort Guards
For each metric, summary statistics (mean, std, median, Q25, Q75) are computed per rubric band. `validate_slant_methods()` requires homogeneous slant-method cohorts before deriving slant constants.

| Criterion | Metric Key | Empirical Target Derivation | Empirical Penalty Derivation |
| :--- | :--- | :--- | :--- |
| **Slant Uniformity** | `slant_mean`, `slant_std` | `SLANT_TARGET_DEG` = Median of *Excellent* band; `SLANT_STD_TOLERANCE_DEG = 2.0°` | `SLANT_PENALTY_FACTOR = clamp(35.0 / delta_dev, 1.0, 3.5)`; `SLANT_STD_PENALTY_FACTOR = clamp(40.0 / delta_std, 2.0, 6.0)` |
| **Word Spacing** | `word_spacing_mean`, `word_spacing_std` | `WORD_GAP_TARGET_RATIO = max(1.5, exc_med)`; `WORD_GAP_TARGET_MAX_RATIO = min(2.5, max(2.0, max(target, exc_q75)))`; `WORD_GAP_STD_TOLERANCE = 0.25` | Tight penalty `clamp(55.0 / delta_tight, 60.0, 160.0)`; wide penalty fixed at `50.0`; std penalty `clamp(40.0 / delta_std, 50.0, 140.0)` |
| **Letter Spacing** | `letter_spacing_mean` | `LETTER_GAP_TARGET_RATIO` = Median of *Excellent* band | `LETTER_GAP_PENALTY_FACTOR` fixed at `100.0` (not dynamically derived) |
| **Baseline Alignment** | `baseline_deviation_mean`, `baseline_deviation_std` | `BASELINE_DEV_TOLERANCE = clamp(exc_med, 0.03, 0.06)`; `BASELINE_DEV_STD_TOLERANCE = clamp(exc_std, 0.03, 0.06)` | Mean penalty `clamp(45.0 / delta_base, 150.0, 350.0)`; std penalty `clamp(30.0 / delta_std, 80.0, 250.0)` |
| **Size Consistency** | `size_consistency_mean`, `size_consistency_std` | `SIZE_RATIO_TARGET` = Median of *Excellent* band (ideal $\approx 1.0$); `SIZE_STD_TOLERANCE = 0.06` | `SIZE_DEV_PENALTY_FACTOR = clamp(75.0 / delta_dev, 20.0, 400.0)`; `SIZE_STD_PENALTY_FACTOR` fixed at `150.0` |

---

## 5. Live App Grading Integration (`CalibratedScoreProvider`)

Constants and formulas in [`backend/app/scoring/provider.py`](../backend/app/scoring/provider.py):

```python
SLANT_TARGET_DEG = 12.97
SLANT_PENALTY_FACTOR = 2.5
SLANT_STD_TOLERANCE_DEG = 2.0
SLANT_STD_PENALTY_FACTOR = 4.0

WORD_GAP_TARGET_RATIO = 1.5
WORD_GAP_TARGET_MAX_RATIO = 2.0
WORD_GAP_TIGHT_PENALTY_FACTOR = 120.0
WORD_GAP_PENALTY_FACTOR = 50.0
WORD_GAP_STD_TOLERANCE = 0.25
WORD_GAP_STD_PENALTY_FACTOR = 100.0
WORD_SPACING_WEIGHT = 0.85

LETTER_GAP_TARGET_RATIO = 0.12
LETTER_GAP_PENALTY_FACTOR = 100.0

BASELINE_DEV_TOLERANCE = 0.05
BASELINE_DEV_PENALTY_FACTOR = 300.0
BASELINE_DEV_STD_TOLERANCE = 0.05
BASELINE_DEV_STD_PENALTY_FACTOR = 150.0

SIZE_RATIO_TARGET = 1.0
SIZE_DEV_PENALTY_FACTOR = 120.0
SIZE_STD_TOLERANCE = 0.06
SIZE_STD_PENALTY_FACTOR = 150.0

# Spurious-zero guard: smooth C1 hyperbolic tail for severe penalties
MIN_CV_CRITERION_SCORE = 5.0
_CV_TAIL_START_SCORE = 15.0  # linear down to 15.0 (penalty <= 85.0), hyperbolic into [5.0, 15.0)
```

### Smooth Penalty-to-Score Mapping (`_score_from_penalty`)
To prevent severe outliers from collapsing into identical `0.0` scores across criteria, all four CV criteria pass their total penalty $p \ge 0$ through `_score_from_penalty(p)`:
$$s(p) = \begin{cases} 100.0 - p & p \le 85.0 \\ 5.0 + \dfrac{10.0}{1.0 + (p - 85.0)/10.0} & p > 85.0 \end{cases}$$

### Criterion Scoring Formulas (`CalibratedScoreProvider.compute_scores`)

1. **Slant Uniformity Score (Forward Lean + Inter-Word Consistency; Nullable):**
   If `slant_mean` is `None`/non-finite (insufficient stem evidence), returns **`None` (`N/A`)**. Otherwise:
   $$p = |\text{slant\_mean} - 12.97| \times 2.5 + \max(0.0,\; \text{slant\_std} - 2.0) \times 4.0,\quad \text{score} = s(p)$$

2. **Spacing Score (Asymmetric Word Plateau + Consistency + Secondary Letter Gap; Nullable):**
   If `word_spacing_mean` is `None`/non-finite (e.g., single-word worksheet), returns **`None` (`N/A`)**. Otherwise computes `word_score = s(word_mean_penalty + word_std_penalty)`. If `letter_spacing_mean` is `None`/non-finite, `spacing_score = word_score`; otherwise `spacing_score = 0.85 * word_score + 0.15 * s(|letter_spacing - 0.12| * 100.0)`.

3. **Baseline Alignment Score (Tolerance Plateau + Inter-Word Consistency):**
   $$p = \max(0.0,\; |\text{baseline\_dev\_mean}| - 0.05) \times 300.0 + \max(0.0,\; \text{baseline\_dev\_std} - 0.05) \times 150.0,\quad \text{score} = s(p)$$

4. **Size Consistency Score (Mean Ratio + Inter-Word Spread):**
   $$p = |\text{size\_mean} - 1.0| \times 120.0 + \max(0.0,\; \text{size\_std} - 0.06) \times 150.0,\quad \text{score} = s(p)$$

5. **Letter Formation Score (CNN Passthrough):**
   Clamps `raw_formation` to `[0, 100]` (falling back to `65.0` if unavailable). Qualitative bands across all five criteria use the shared **`25 / 50 / 75`** cutoffs (`backend/app/diagnostic/rules.py`).

6. **Dynamic Composite Score (3 Core Criteria Required):**
   Mirrored in Postgres generated column `measurement.composite_score` (migration `20261125224040`): requires the **three core criteria** (`letter_formation_score`, `size_consistency_score`, `baseline_alignment_score`) to be non-null; optional `spacing_score` and `slant_score` are excluded when `NULL`, so the denominator is **3, 4, or 5** (arithmetic mean of present non-null scores).

---

## 6. Activation & Production Deployment

1. **Verify Unit Tests:**
   ```bash
   cd backend
   uv run pytest tests/test_analyze_correlations.py tests/scoring/test_provider.py
   ```
2. **Production Configuration (Active):**
   `SCORING_ENGINE=calibrated` and `MODEL_ARTIFACT_PATH=writewise-model.keras`.
3. **Manual Rubric Retention:**
   Teacher manual-score UI editing is gated off when `SCORING_ENGINE=calibrated` (`403 MANUAL_SCORING_DISABLED`), while `ManualScoreProvider`, historical `manual_score` rows, `research/reset_scores.py`, and `backend/app/scoring/gradebook.py` (`resolve_recorded_score`) remain supported.

---

## 7. Thesis Defense Deliverables & Verified Pilot Results

Running `research/analyze_correlations.py` produces:
* **`research/output/correlation_analysis_report.md`**: Sample size ($N$), tie-corrected Spearman's $\rho$, two-tailed $p$-values, and rubric band distributions (note: does not output confidence intervals).
* **`research/output/calibration_constants.json`**: Machine-readable derived constants and statistics.

### Verified End-to-End Pilot Results (`N = 52`, `13` students × `4` activities — `section-3.md`, `verification_report.md`)

| Criterion | Spearman $\rho$ | $p$-value | Sample | Notes |
| :--- | :---: | :---: | :---: | :--- |
| **Spacing** | **+0.4136** | **0.0023** | $N = 52$ | Statistically significant; `84.6%` within one rubric band |
| **Letter Formation** | **+0.2931** | **0.0349** | $N = 52$ | Statistically significant; `88.5%` within one band (static crops in-sample: $\rho = 0.8595$, $\text{MAE} = 12.90$) |
| **Composite Score** | +0.1665 | 0.2382 | $N = 52$ | `84.6%` within one rubric band |
| **Size Consistency** | +0.1660 | 0.2394 | $N = 52$ | Positive monotonic trend |
| **Baseline Alignment** | +0.0353 | 0.8037 | $N = 52$ | `57.7%` ceiling effect at `100.00` (motivated post-pilot ligature/scale refinements) |
| **Slant Uniformity** | -0.0938 | 0.5700 | $n = 39$ | `13` unmeasured on earlier slant cohort (motivated `lsd_stems_shear_v5` upgrade) |

These verified outputs supported the completed BSIT final defense (December 2026) and document both validated strengths and honest calibration limitations against [PRD.md §11](./PRD.md).
