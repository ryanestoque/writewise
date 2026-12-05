# Results and Discussions — Section 5 Flow

**Title:** *ISO/IEC 25010 Software Quality Evaluation*  
**Aligned Objective:** Objective 5 — *To evaluate the developed system using the ISO/IEC 25010 Software Quality Model.* ([objectives-of-the-study.md](../objectives-of-the-study.md))

---

## Paragraph-by-Paragraph Flow

### Paragraph 1 — Evaluation Instrument, Scale & Respondent Profile *(Results)*
- Re-anchor to Objective 5: state that the finished WriteWise system was evaluated using an **ISO/IEC 25010** software quality questionnaire on a 5-point Likert scale (with a target mean rating of $\ge 4.0 / 5.0$, *"Very Satisfactory"*, per [PRD.md §11](../../PRD.md)).
- State the exact **evaluated characteristics**—either the five core characteristics scoped in [PRD.md §9](../../PRD.md) (**Functional Suitability, Performance Efficiency, Usability, Reliability, Compatibility**) or all eight if the final survey included *Security, Maintainability, and Portability*.
- Summarize the **respondent breakdown** (exact $n$ for **Teachers**, **Parents/Guardians**, and **IT Experts**, plus total $N$) and present the Likert interpretation scale.
- **Attach:** **Table 5.1** (*Respondent Profile and 5-Point Likert Verbal Interpretation Scale*).

### Paragraph 2 — Software Quality Results by Characteristic & Respondent Group *(Results)*
- Present the **grand mean, standard deviation, and verbal interpretation** for each ISO/IEC 25010 characteristic and overall system rating (and optionally broken down by respondent group: Teachers vs. Parents vs. IT Experts, or by sub-characteristic).
- Highlight the highest-scoring characteristics and note whether all characteristics met or exceeded the `4.00` (*Very Satisfactory*) benchmark.
- **Attach:** **Table 5.2** (*ISO/IEC 25010 Software Quality Evaluation Summary: Mean, SD, and Interpretation per Characteristic*) and **Figure 5.1** (*Bar/Radar Chart of Mean Ratings Across ISO/IEC 25010 Characteristics*). *(If sub-characteristics are reported in full, place the detailed item-by-item table in an Appendix or as Table 5.3.)*

### Paragraph 3 — Discussion: Linking Quality Ratings to System Evidence *(Discussion)*
- Interpret *why* the system earned its ratings by tying each characteristic directly to observable system behaviors ([PRD.md](../../PRD.md), [ARCHITECTURE.md](../../ARCHITECTURE.md), [DESIGN.md](../../DESIGN.md)):
  - **Functional Suitability:** End-to-end automated 5-criterion assessment, diagnostic overlays, and role-specific Teacher/Parent workflows.
  - **Performance Efficiency:** Synchronous, single-worker in-process CV + MobileNetV2 CPU inference returning results within the same upload session.
  - **Usability:** Mobile-responsive photo upload flow, plain-language diagnostic notes, accessible band badges (color + text), and clear quality-gate retake prompts.
  - **Reliability:** Fail-fast quality gate with persisted `rejected` submission logs, `/api/health` startup model verification, and automated CI regression testing.
  - **Compatibility:** Consistent behavior across desktop/laptop review browsers and mobile browsers (Android/iOS) without requiring a native app install.
  - *(If Security/Maintainability were included:)* Highlight Supabase RLS child-only isolation, unconditional EXIF stripping (RA 10173 compliance), and versioned SQL migrations.
- **Constructive reflection:** Address any relatively lower-scoring sub-characteristics honestly (e.g., sensitivity to poor lighting/unruled paper during photo capture, or occasional synchronous wait times on slower connections) and connect them to practical future improvements.

---

## Attachments Checklist

| Label | Type | What It Shows | Source |
|---|---|---|---|
| **Table 5.1** | Profile & Scale Table | Respondent groups ($n$ Teachers, Parents, IT Experts) + 5-point Likert scale ranges | Survey tally / thesis methodology |
| **Table 5.2** | Evaluation Summary Table | Weighted mean, SD, and verbal interpretation per ISO/IEC 25010 characteristic + overall grand mean | ISO/IEC 25010 survey results |
| **Figure 5.1** | Bar or Radar Chart | Visual comparison of mean ratings across characteristics against the `4.00` target | Generated from Table 5.2 |
| **Table 5.3** *(optional)* | Detailed Breakdown | Sub-characteristic item means (or place in Appendix if too long) | ISO/IEC 25010 survey results |
