# Results and Discussions — Section 3 Flow

**Title:** *Correlation Between WriteWise Assessment Scores and Teacher Rubric Ratings*  
**Aligned Objective:** Objective 3 — *To evaluate the diagnostic accuracy and reliability of the WriteWise assessment module by determining the statistical correlation between the system-generated assessment scores and the manual scores assigned by teacher evaluators using the adapted Zaner-Bloser handwriting rubric.* ([objectives-of-the-study.md](../objectives-of-the-study.md))

---

## Paragraph-by-Paragraph Flow

### Paragraph 1 — Validation Setup & Statistical Method *(Results)*
- Re-anchor to Objective 3: state that WriteWise's diagnostic accuracy and reliability were evaluated by correlating **system-generated calibrated scores (0–100)** from `CalibratedScoreProvider` ([provider.py](../../../backend/app/scoring/provider.py)) against **manual teacher ratings** on the **1–4 adapted Zaner-Bloser rubric bands** (*1 = Needs Improvement, 2 = Developing, 3 = Satisfactory, 4 = Excellent*).
- State the dataset scope: **52 unique cursive handwriting worksheets** from **13 student participants across 4 standardized activities** (`13 × 4 = 52`), processed end-to-end to produce five criterion scores plus an unweighted *Composite Score* (compared against the arithmetic mean of the five manual teacher rubric ratings).
- Justify **Spearman's rank-order correlation ($\rho$)** with two-tailed significance testing ($\alpha = 0.05$): because teacher rubric bands are ordinal developmental levels rather than continuous normally distributed intervals, Spearman's $\rho$ tests monotonic rank agreement against the project's $\rho \ge 0.70$ strong-correlation target ([CALIBRATION_SCORING_GUIDE.md](../../CALIBRATION_SCORING_GUIDE.md)).

### Paragraph 2 — End-to-End Calibrated vs. Teacher Rating Correlation Results *(Results)*
- Present the per-criterion Spearman's $\rho$ and two-tailed $p$-values from the end-to-end calibrated evaluation ([calibrated_n52_anonymized.csv](../../../research/output/section_3_figures/calibrated_n52_anonymized.csv)):
  - **Spacing:** $\rho = +0.4136$, $p = 0.0023$ ($N = 52$) — moderate positive, statistically significant ($p < 0.01$).
  - **Letter Formation:** $\rho = +0.2931$, $p = 0.0349$ ($N = 52$) — weak-to-moderate positive, statistically significant ($p < 0.05$).
  - **Size Consistency:** $\rho = +0.1660$, $p = 0.2394$ ($N = 52$) — weak positive, not statistically significant.
  - **Composite Score:** $\rho = +0.1665$, $p = 0.2382$ ($N = 52$) — weak positive, not statistically significant.
  - **Baseline Alignment:** $\rho = +0.0353$, $p = 0.8037$ ($N = 52$) — negligible, not statistically significant (ceiling effect: `57.7%` at `100.00`).
  - **Slant Uniformity:** $\rho = -0.0938$, $p = 0.5700$ ($n = 39$; `13` worksheets unmeasured where vertical stroke-stem coverage fell below threshold) — negligible negative, not statistically significant.
- Note that while none of the individual criteria reached $\rho \ge 0.70$ under full end-to-end re-capture conditions, statistically significant alignment in *Spacing* and *Letter Formation* confirms that WriteWise captures meaningful rank-order differences in core cursive handwriting quality.
- **Attach:** **Table 3.1** (*Spearman's Rank-Order Correlation Between WriteWise Calibrated Scores and Teacher Rubric Ratings*) and **Figure 3.1** (*Per-Criterion Spearman's Rank Correlation ($\rho$) Between WriteWise Calibrated Scores and Teacher Rubric Bands*).

### Paragraph 3 — Score Distributions Across Teacher Rubric Bands *(Results)*
- Inspect score distributions across the four teacher rubric bands to show how WriteWise differentiates quality beyond single $\rho$ coefficients:
  - **Monotonic median progression** in both significant criteria: *Spacing* rises from `28.81` (*Needs Improvement*) to `70.76` (*Excellent*); *Letter Formation* rises from `44.10` to `62.75`.
  - **Size Consistency** shows upward progression across *Developing* (`63.40`), *Satisfactory* (`72.85`), and *Excellent* (`86.95`), dampened primarily by a very small *Needs Improvement* group (`n = 3`, median `91.60`).
  - **Baseline Alignment** exhibits a pronounced ceiling effect (`30/52` worksheets, `57.7%`, scored `100.00`), compressing upper-band rank differences despite lower scores in *Needs Improvement* (median `68.00`); **Slant Uniformity** shows broad overlap across bands (`n = 39`).
  - **Composite Score** achieves its highest median in *Excellent* (`70.88`), while the lower three bands remain closely grouped (`62.72–63.45`).
- **Attach:** **Figure 3.2** (*Distribution of WriteWise Calibrated Scores Across Teacher Rubric Bands*). *(Prose-only for Stage 2 below; no Table 3.2.)*

### Paragraph 4 — Stage 2 Letter-Formation Regression Calibration Verification *(Results)*
- Bridge smoothly from Figure 3.2 (*"Zooming in specifically on the neural network component..."*): explain how the Stage 2 CNN regression head was verified against the **611 static word crops** extracted from the **52 Phase 1 teacher-scored pilot worksheets** prior to full end-to-end re-capture (rubric bands mapped to midpoint targets `12.5, 37.5, 62.5, 87.5`; trained on a 90/10 crop split with Mean Squared Error loss and early stopping; [verification_report.md](../../../research/output/model_verification/verification_report.md)).
- Contrast the **uncalibrated baseline head** (clustered near its `72.5` bias; submission averages `72.37–72.47`, $\rho = 0.0631$, $\text{MAE} = 25.35$) against the **calibrated Stage 2 model** (`writewise-model.keras`), which expanded predictions across `25.66–81.54` under production area-based resizing (`INTER_AREA`), achieving $\rho = 0.8595$ and $\text{MAE} = 12.90$.
- Report monotonic group-mean progression on the **initial Phase 1 calibration export**: `29.32` (*Needs Improvement*, `n = 5`) → `47.35` (*Developing*, `n = 19`) → `56.61` (*Satisfactory*, `n = 13`) → `66.73` (*Excellent*, `n = 15`).
- State the two diagnostic constraints transparently:
  1. Because the 90/10 partition occurred at the word-crop level (`550` training / `61` validation crops), all `13` students appeared in both subsets—making $\rho = 0.8595$ an **in-sample calibration check** rather than held-out generalization.
  2. An image resizing interpolation difference between training (`INTER_LINEAR`, $\rho = 0.9001$, $\text{MAE} = 12.41$) and production inference (`INTER_AREA`, $\rho = 0.8595$, $\text{MAE} = 12.90$) shifted submission-level averages by ~`2.40` points.

### Paragraph 5 — Discussion: Synthesis, Calibration Bottlenecks & Study Limitations *(Discussion)*
- Highlight practical band agreement: qualitative band assignments landed within one rubric level of teacher ratings on `88.5%` of worksheets for *Letter Formation*, `84.6%` for *Spacing*, and `84.6%` for the *Composite Score*.
- Diagnose the specific, fixable calibration bottlenecks in the remaining geometric criteria: overly permissive baseline tolerance (`57.7%` ceiling), three *Needs Improvement* outliers in *Size Consistency*, and `13` unmeasured worksheets + single-angle target sensitivity in *Slant Uniformity*—and explain how equal-weight averaging diluted the *Composite Score*.
- Explain the gap between end-to-end *Letter Formation* agreement ($\rho = 0.2931$) and controlled static-crop verification ($\rho = 0.8595$, $\text{MAE} = 12.90$): real-world smartphone lighting, camera angle, automatic word-crop framing, uneven band counts, and coarse four-level human rater subjectivity.
- Note the exploratory calibration validation caveat (same 13-student / 52-worksheet pilot cohort informed initial calibration) and recommend larger unseen student cohorts, multi-rater consensus scoring, and tightened baseline/slant calibration for future work.
- *(Transition sentence to Section 4:)* State that to isolate the neural network's intrinsic cursive feature-learning capability from these end-to-end capture factors, the standalone classification performance of the pretrained CNN backbone is evaluated next in Section 4.

---

## Attachments Checklist

| Label | Type | What It Shows | Source in Repo |
|---|---|---|---|
| **Table 3.1** | Statistical Table | Criterion, $N$ (`52`; `39` for Slant), Mean ± SD, Spearman's $\rho$, two-tailed $p$-value, and interpretation | [calibrated_n52_anonymized.csv](../../../research/output/section_3_figures/calibrated_n52_anonymized.csv) |
| **Figure 3.1** | Horizontal Bar Chart | Per-criterion Spearman's $\rho$ against the $\rho \ge 0.70$ threshold (`N = 52`, `n = 39` for Slant) | [figure_3_1_correlation_overview.png](../../../research/output/section_3_figures/figure_3_1_correlation_overview.png) |
| **Figure 3.2** | Box & Strip Plots | Calibrated WriteWise score distributions across the 4 teacher rubric bands for all 5 criteria + Composite | [figure_3_2_score_distributions.png](../../../research/output/section_3_figures/figure_3_2_score_distributions.png) |
