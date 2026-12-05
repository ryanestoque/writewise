# Results and Discussions — Section 2 Flow

**Title:** *Diagnostic Feedback and Progress Monitoring*  
**Aligned Objective:** Objective 2 — *To provide explainable diagnostic feedback and progress monitoring through criterion-based visualizations, assessment records, and longitudinal progress tracking.* ([objectives-of-the-study.md](../objectives-of-the-study.md))

---

## Paragraph-by-Paragraph Flow

### Paragraph 1 — Criterion-Based Diagnostic Feedback & Qualitative Bands *(Results)*
- Introduce how WriteWise converts calibrated 0–100 criterion scores into four developmental bands (*Needs Improvement*, *Developing*, *Satisfactory*, *Excellent* at cutoffs `25 / 50 / 75`), pairing color indicators with explicit text labels (WCAG 2.1 AA / color-blind safe).
- Describe the **criterion-by-criterion diagnostic notes** ([DESIGN.md §8.2](../../DESIGN.md)): 20 structured feedback templates (5 criteria × 4 bands) written in a constructive, non-punitive tone (objective finding + actionable next step), alongside the shared **Rubric Reference** and **Animated Cursive Stroke Canvas** for pedagogical context.
- **Attach:** **Table 2.1** (*Qualitative Score Bands, Cutoffs, and Sample Criterion Diagnostic Notes*).

### Paragraph 2 — Interactive Visual Overlays & Stroke Tracing *(Results)*
- Explain how the diagnostic overlay engine (`backend/app/diagnostic/` and `app/cv/tracing.py` in [CV_PIPELINE.md §10](../../CV_PIPELINE.md)) generates **criterion-based visualizations** on top of the student's uploaded worksheet:
  - Morphological stroke skeleton extraction → simplified SVG `<polyline>` paths (`cv2.approxPolyDP`) → `LetterZone` bounding regions.
  - Visual annotations highlighting specific handwriting issues (baseline drift, spacing gaps, size proportion, and stroke formation paths) rendered crisply at any zoom level.
- **Attach:** **Figure 2.1** (*Interactive Diagnostic Feedback View*: worksheet with SVG overlay annotations and 5-criterion score/band breakdown).

### Paragraph 3 — Longitudinal Progress Monitoring & Assessment Records *(Results)*
- Describe how every evaluated submission is saved as a persistent assessment record, powering longitudinal tracking across two role-scoped views ([PRD.md §7.1–§7.5](../../PRD.md)):
  - **Teacher View:** Class-wide roster table **sortable by weakest criterion** (with band-color indicators for quick identification of struggling learners), class-average trend charts, and per-student drill-down trends across all five criteria.
  - **Parent View:** Strictly scoped via Row-Level Security (RLS) to their own child's assessment history, per-criterion and composite progress trend charts (Recharts), and latest diagnostic feedback.
- **Attach:** **Figure 2.2** (*Teacher Class-Wide Dashboard & Per-Student Progress Trend*) and **Figure 2.3** (*Parent Portal Child Progress Dashboard & Assessment History*).

### Paragraph 4 — Discussion: Explainability, Tone & Longitudinal Value *(Discussion)*
- **Explainability over black-box scores:** Discuss how pairing visual overlays with plain-language notes helps teachers pinpoint *where* on the worksheet a criterion broke down and helps non-specialist parents understand what to practice at home.
- **Vector stroke tracing vs. Grad-CAM:** Note why vector morphological skeletons and letter zones replaced raster Grad-CAM heatmaps (eliminates neural activation blur and keeps SVG overlays crisp on mobile/desktop screens, [ML_PIPELINE.md §6.6](../../ML_PIPELINE.md)).
- **Constructive tone & privacy:** Explain why encouraging, non-judgmental feedback language and parent-mediated access (no student accounts, RLS-enforced child-only views) protect minor learners while supporting continuous monitoring over time.

---

## Attachments Checklist

| Label | Type | What It Shows | Source in Repo |
|---|---|---|---|
| **Table 2.1** | Reference Table | Qualitative bands (`25 / 50 / 75`) + sample diagnostic notes | [DESIGN.md §8.2](../../DESIGN.md) |
| **Figure 2.1** | UI Screenshot | Diagnostic feedback view with interactive SVG overlay + criterion breakdown | Capture from Teacher/Parent submission detail view |
| **Figure 2.2** | UI Screenshot | Teacher class-wide dashboard + per-student progress trend chart | Capture from Teacher Dashboard |
| **Figure 2.3** | UI Screenshot | Parent portal child progress trend chart + assessment history | Capture from Parent Portal |
