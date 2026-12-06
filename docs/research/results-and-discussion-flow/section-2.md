# Results and Discussions — Section 2 Flow

**Title:** *Diagnostic Feedback and Progress Monitoring*  
**Aligned Objective:** Objective 2 — *To provide explainable diagnostic feedback and progress monitoring through criterion-based visualizations, handwriting activity management, submission tracking, and assessment records.* ([objectives-of-the-study.md](../objectives-of-the-study.md))

> **Integration Note:** Preserves the original 4-paragraph flow and existing attachment numbers (**Table 2.1**, **Figures 2.1–2.3**) so new features drop into the already-written draft without renumbering existing figures or rewriting transitions. Additions are marked with **`[INSERT]`**.

---

## Paragraph-by-Paragraph Flow

### Paragraph 1 — Criterion-Based Diagnostic Feedback & Qualitative Bands *(Results)*
- Introduce how WriteWise converts calibrated 0–100 criterion scores into four developmental bands (*Needs Improvement*, *Developing*, *Satisfactory*, *Excellent* at cutoffs `25 / 50 / 75`), pairing color indicators with explicit text labels (WCAG 2.1 AA / color-blind safe).
- Describe the **criterion-by-criterion diagnostic notes** ([DESIGN.md §8.2](../../DESIGN.md)): 20 structured feedback templates (5 criteria × 4 bands) written in a constructive, non-punitive tone (objective finding + actionable next step), alongside the shared **Rubric Reference** and **Animated Cursive Stroke Canvas** for pedagogical context.
- **Attach:** **Table 2.1** (*Qualitative Score Bands, Cutoffs, and Sample Criterion Diagnostic Notes*).

### Paragraph 2 — Interactive Visual Overlays, Stroke Tracing & Private Comments *(Results)*
- Explain how the diagnostic overlay engine (`backend/app/diagnostic/` and `app/cv/tracing.py` in [CV_PIPELINE.md §10](../../CV_PIPELINE.md)) generates **criterion-based visualizations** on top of the student's uploaded worksheet:
  - Morphological stroke skeleton extraction → simplified SVG `<polyline>` paths (`cv2.approxPolyDP`) → `LetterZone` bounding regions.
  - Visual annotations highlighting specific handwriting issues (baseline drift, spacing gaps, size proportion, and stroke formation paths) rendered crisply at any zoom level.
- **`[INSERT — End of Paragraph 2]` Private Submission Comments:** Explain that right beside the diagnostic overlay and breakdown inside each submission view, WriteWise provides a **submission-scoped private comment thread** (`backend/app/api/comments.py`, [API_SPEC.md §3.9](../../API_SPEC.md)) restricted strictly to the activity's owning teacher and the student's linked parents (`student_parent`). Note support for plain-text feedback (`1–1,000` characters) interleaved chronologically with inline **Return** notices, author deletion (scrubbed tombstone preserving order), teacher thread locking (independent of grade release), and body-free coalesced `comment_posted` bell notifications.
- **Attach:** **Figure 2.1** (*Interactive Diagnostic Feedback View*: worksheet with SVG overlay annotations, 5-criterion score/band breakdown, and private submission comment thread).

### Paragraph 3 — Activity Management, Longitudinal Progress Monitoring & Growth Badges *(Results)*
- **`[INSERT — Opening Bridge of Paragraph 3]` Handwriting Activity Management & Submission Tracking:** Before describing the dashboards, introduce how assessments are organized into teacher-managed activities ([API_SPEC.md §3.3, §3.6](../../API_SPEC.md)):
  - Teachers create, edit, archive/unarchive, and delete-guard handwriting activities targeted to **class sections and/or individual students**, with target cursive text, **take-home vs. in-class modes**, optional **deadlines (`due_at`)** (plus optional close-after-due), and optional **point values (`points_possible`)**.
  - Tracks counted attempts (`active_submission`), attempt pinning, per-student due overrides, **Return for resubmission** (with structured reason + note while keeping historical rubric data), and a **Draft → Released** publication gate (RLS-enforced so parents see only released assessments), paired with real-time **in-app bell notifications** (`activity_assigned`, `due_soon`, `activity_missing`, `submission_returned`, `submission_rejected`, `resubmitted_after_return`, `score_released`).
- *(Existing flow continues seamlessly:)* Describe how every evaluated, **released** submission is saved as a persistent assessment record, powering longitudinal tracking across two role-scoped views ([PRD.md §7.1–§7.5](../../PRD.md), [API_SPEC.md §3.8](../../API_SPEC.md)):
  - **Teacher View:** Class-wide roster table **sortable by weakest criterion** (with band-color indicators for quick identification of struggling learners), class-average trend charts, per-student drill-down trends across all five criteria **`[INSERT]` + Section Gradebook** (optional point scaling/overrides, *Excused*/*Assign 0*, and UTF-8 CSV class-record export).
  - **Parent View:** Strictly scoped via Row-Level Security (RLS) to their own child's released assessment history, per-criterion and composite progress trend charts (Recharts), latest diagnostic feedback **`[INSERT]` + child-scoped gradebook summary**.
- **`[INSERT — End of Paragraph 3]` Growth Badges & Progressive Avatar Borders:** Explain that on qualifying released, counted (`active_submission`) worksheets, WriteWise automatically awards **10 permanent (high-water mark) growth badges** across five categories ([badges.ts](../../../frontend/lib/badges.ts), [20261201160341_phase4_growth_badge_rules.sql](../../../supabase/migrations/20261201160341_phase4_growth_badge_rules.sql)):
  - *Participation:* **First Steps**; *Improvement:* **First Improvement**, **On a Roll**; *Criterion Breadth:* **Well-Rounded**, **Clean Sweep**; *Band Milestones:* **Reached Developing**, **Reached Satisfactory**, **Reached Excellent**; *Consistency:* **Steady Hand**, **Master Penman**.
  - Badges unlock **6 progressive avatar border tiers** (*Default*, *Starter*, *Growing*, *Strong*, *Outstanding*, *Mastery*) around stationery-themed student avatars, surfaced through an **inline celebration card** (`BadgeCelebration`) upon release, a collapsible **Growth Badges collection** (`BadgeSection` / `BadgePopover`) on both the Teacher Drill-Down and Parent Progress Portal, and **`badge_earned` bell notifications** for non-uploader parents.
- **Attach:** **Figure 2.2** (*Teacher Class-Wide Dashboard & Per-Student Progress Trend with Growth Badges*) and **Figure 2.3** (*Parent Portal Child Progress Dashboard, Assessment History & Growth Badges*). *(Optional without renumbering: **Figure 2.4** — Teacher Activity Management & Submission Tracking / Gradebook view.)*

### Paragraph 4 — Discussion: Explainability, Tone, Motivation & Privacy *(Discussion)*
- **Explainability over black-box scores:** Discuss how pairing visual overlays with plain-language notes helps teachers pinpoint *where* on the worksheet a criterion broke down and helps non-specialist parents understand what to practice at home.
- **Vector stroke tracing vs. Grad-CAM:** Note why vector morphological skeletons and letter zones replaced raster Grad-CAM heatmaps (eliminates neural activation blur and keeps SVG overlays crisp on mobile/desktop screens, [ML_PIPELINE.md §6.6](../../ML_PIPELINE.md)).
- **`[INSERT]` Closed-loop coursework & private collaboration:** Briefly note how Return/Release gating prevents unverified captures from skewing longitudinal trends, while submission-scoped private comments let teachers and parents clarify diagnostic findings without public class feeds.
- **Constructive tone, motivation & privacy:** Explain why encouraging, non-judgmental feedback language, **`[INSERT]` permanent high-water-mark growth badges** (later score dips never revoke earned badges, keeping motivation positive without student logins or peer leaderboards), and parent-mediated RLS-enforced views protect minor learners (RA 10173) while supporting continuous monitoring over time.

---

## Attachments Checklist

| Label | Type | What It Shows | Source in Repo |
|---|---|---|---|
| **Table 2.1** | Reference Table | Qualitative bands (`25 / 50 / 75`) + sample diagnostic notes | [DESIGN.md §8.2](../../DESIGN.md) |
| **Figure 2.1** | UI Screenshot | Diagnostic feedback view with interactive SVG overlay, criterion breakdown & private comments tab | Capture from Teacher/Parent submission detail view |
| **Figure 2.2** | UI Screenshot | Teacher class-wide dashboard + per-student progress drill-down & growth badges | Capture from Teacher Dashboard |
| **Figure 2.3** | UI Screenshot | Parent portal child progress trend chart, assessment history & growth badges | Capture from Parent Portal |
| **Figure 2.4** *(optional)* | UI Screenshot | Activity management, Return/Release status tracking & Section Gradebook | Capture from Teacher Activity Detail / Gradebook |
