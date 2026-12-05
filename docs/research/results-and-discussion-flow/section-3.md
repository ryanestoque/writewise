# Results and Discussions — Section 3 Flow

**Title:** *Correlation Between WriteWise Assessment Scores and Teacher Rubric Ratings*  
**Aligned Objective:** Objective 3 — *To evaluate the diagnostic accuracy and reliability of the WriteWise assessment module by determining the statistical correlation between the system-generated assessment scores and the manual scores assigned by teacher evaluators using the adapted Zaner-Bloser handwriting rubric.* ([objectives-of-the-study.md](../objectives-of-the-study.md))

---

## Paragraph-by-Paragraph Flow

### Paragraph 1 — Validation Setup & Statistical Method *(Results)*
- Re-anchor to Objective 3: state that WriteWise's diagnostic accuracy and reliability were evaluated by correlating **system-generated calibrated scores (0–100)** from `CalibratedScoreProvider` ([provider.py](../../../backend/app/scoring/provider.py)) against **manual teacher ratings** on the **1–4 adapted Zaner-Bloser rubric bands** (*1 = Needs Improvement, 2 = Developing, 3 = Satisfactory, 4 = Excellent*) across the same **52 paired worksheets**.
- Justify **Spearman's rank correlation ($\rho$)** with two-tailed $p$-values ($p < 0.05$): because teacher rubric bands are ordinal (1–4) rather than continuous normally distributed intervals, Spearman's $\rho$ tests monotonic rank agreement against the project's $\rho \ge 0.70$ target ([CALIBRATION_SCORING_GUIDE.md](../../CALIBRATION_SCORING_GUIDE.md)).

### Paragraph 2 — System-Generated vs. Teacher Rating Correlation Results *(Results)*
- Present the per-criterion Spearman's $\rho$ and $p$-value results comparing **WriteWise's calibrated 0–100 scores** against the **1–4 teacher rubric bands** for all five criteria (*Letter Formation*, *Size Consistency*, *Spacing*, *Slant*, *Baseline Alignment*) plus the *Composite Score*.
- Briefly contrast/reference the **Phase 1 raw-feature baseline** ([correlation_analysis_report.md](../../../research/output/correlation_analysis_report.md)) used to derive the calibration constants, and note the `writewise-model.keras` letter-formation correlation ($\rho = 0.8595$, MAE $12.90$ in [verification_report.md](../../../research/output/model_verification/verification_report.md)).
- **Attach:** **Table 3.1** (*Spearman's Rank Correlation Between WriteWise Calibrated Scores and Teacher Rubric Bands, $N = 52$*) and **Figure 3.1** (*Per-Criterion Correlation Overview Chart*).

### Paragraph 3 — Score & Feature Distributions Across the 1–4 Rubric Bands *(Results)*
- Show how WriteWise's scores (and underlying measurements) behave across each teacher band (*1 = Needs Improvement* through *4 = Excellent*) using median, IQR, and mean ± SD.
- Highlight clear band-separation trends (e.g., `letter_formation` mean predictions rising from `29.32` in *Needs Improvement* to `66.73` in *Excellent*, and median baseline deviation decreasing from `0.09` to `0.06`) alongside areas where adjacent bands overlap.
- **Attach:** **Table 3.2** (*WriteWise Score / Metric Distributions Across Teacher Rubric Bands*) and **Figure 3.2** (*Boxplots / Distribution Plots by Teacher Rubric Band*).

### Paragraph 4 — Discussion: Interpretation, Calibration Insights & Study Limitations *(Discussion)*
- **Calibrated scoring vs. raw measurements:** Explain why two-sided criteria like *Slant* (target `12.97°`) and *Word Spacing* (target `1.5–2.0×`) must be evaluated through calibrated penalty curves rather than raw linear values, because deviations in *either* direction lower handwriting quality.
- **Explaining modest/below-target correlations on geometric criteria:** Discuss the practical factors in the $N = 52$ dataset—limited sample size, uneven counts per band (fewer *Needs Improvement* samples), coarse 4-band human rater subjectivity, and phone-capture variance.
- **In-sample caveat & recommendation:** Explicitly state that because the calibration constants and Stage 2 regression head (`writewise-model.keras`) were fit using the 52 Phase 1 worksheets (with student/crop overlap across the 90/10 split), these correlations represent an **in-sample calibration check** rather than held-out generalization—and recommend validating on **new, unseen student worksheets** as future work.
- *(Transition sentence to Section 4:)* Note that the CNN backbone's standalone character classification performance on the benchmark dataset is evaluated next in Section 4.

---

## Attachments Checklist

| Label | Type | What It Shows | Source in Repo |
|---|---|---|---|
| **Table 3.1** | Statistical Table | Criterion, $N$, Spearman's $\rho$ (Calibrated 0–100 vs. 1–4 Band), $p$-value, target ($\ge 0.70$), and status | [correlation_analysis_report.md](../../../research/output/correlation_analysis_report.md) & [verification_report.md](../../../research/output/model_verification/verification_report.md) |
| **Figure 3.1** | Bar / Dot Chart | Per-criterion Spearman's $\rho$ against the $\rho = 0.70$ threshold | [01_correlation_overview.png](../../../research/output/presentation_visuals/01_correlation_overview.png) |
| **Table 3.2** | Descriptive Table | Median, IQR, and Mean ± SD per rubric band (1–4) | [correlation_analysis_report.md](../../../research/output/correlation_analysis_report.md) |
| **Figure 3.2** | Box / Violin Plots | Score/measurement spread across the 4 teacher rubric bands | [02_measurements_by_teacher_band.png](../../../research/output/presentation_visuals/02_measurements_by_teacher_band.png) & [03_letter_formation_output_range.png](../../../research/output/presentation_visuals/03_letter_formation_output_range.png) |
