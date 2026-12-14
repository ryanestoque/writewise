# WriteWise — Product Requirements Document

**A Computer Vision and CNN-Based Diagnostic Cursive Handwriting Assessment and Progress Monitoring System**

- **Document type:** Internal engineering PRD (companion to `ARCHITECTURE.md`, `DESIGN.md`, `CV_PIPELINE.md`, `ML_PIPELINE.md`, `DATABASE.md`, `API_SPEC.md`, `TECH_STACK.md`, `SECURITY.md`, `TESTING.md`, `DEPLOYMENT.md`, `LEGAL_PAGES.md`)
- **Team:** Ryan Christopher B. Estoque, John Lawrence V. Monleon, James David B. Asoy, Saara Eliana G. Ibag
- **Institution:** Holy Cross of Davao College, BSIT
- **Target setting:** School-agnostic — any basic-education classroom in the Philippines (`writewise.tech`)
- **Milestone:** **Final technical defense completed and defended (December 2026)** — system is production-ready with continuous polish
- **Status:** Production (Phases 1–4 implemented; see `IMPLEMENTATION_STATUS.md`)

---

## 1. Problem Statement & Vision

Cursive handwriting assessment in basic education is manual, time-consuming, and subjective — teachers evaluate letter formation, spacing, slant uniformity, baseline alignment, and size consistency by eye, across dozens of students, with no consistent standard. Parents, meanwhile, often lack the reference knowledge to judge whether their child's handwriting is on track, especially post-pandemic where cursive instruction gaps widened.

WriteWise is a web-based system that uses computer vision (OpenCV) and a fine-tuned CNN to automatically assess uploaded cursive handwriting activity sheets against five measurable criteria, generate explainable diagnostic feedback, and track a student's handwriting development over time — giving teachers an objective, faster grading tool and giving parents visibility into their child's progress.

Standard OCR is not a substitute: OCR transcribes text and discards the physical/structural quality of the handwriting, which is exactly what this system needs to evaluate.

---

## 2. Goals

1. Automatically assess uploaded cursive handwriting using five criteria: **letter formation, size consistency, spacing, slant uniformity, and baseline alignment**.
2. Provide explainable, criterion-based diagnostic feedback and a progress monitoring dashboard.
3. Statistically validate system-generated scores against manual teacher scores (Spearman's Rho).
4. Evaluate the fine-tuned CNN model (Accuracy, Precision, Recall, F1-Score).
5. Evaluate the finished system against the ISO/IEC 25010 software quality model.

---

## 3. Users & Roles

| Role | Who | What they do |
|---|---|---|
| **Teacher** | Basic education teacher (primary user) | Creates handwriting activities, uploads/reviews student submissions, views class-wide results and diagnostics, manages their class roster |
| **Parent/Guardian** | Parent of an enrolled student | Views their own child's assessment history and progress dashboard; can upload their child's completed sheet for a teacher-assigned activity |
| **Student** | Learner (minor) | No account, no direct system access. Exists only as a roster record a teacher creates and links submissions to. All interaction happens on paper. |

There is no separate admin role for the pilot — the teacher setting up the class is the local admin. (Flagged as a future enhancement if the system expands beyond a single class cohort or to multiple schools.)

**Access control:** a parent only ever sees their own child's record; a teacher only sees their own class roster and submissions.

---

## 4. Scope

### 4.1 In scope (shipped across Phases 1–4)
- Self-service Teacher & Parent signup (`/signup`, `/login`, `/reset-password` with Cloudflare Turnstile) plus teacher-invited parent onboarding, public landing page (`/`), and public legal pages (`/privacy`, `/terms`)
- Class section management (`public.section`) and roster CRUD with bulk add/move, stationery student avatars, and 10 Growth badges
- Teacher-defined targeted cursive handwriting activities (title, instructions, target text, take-home vs. in-class mode, section/student targeting, Asia/Manila deadlines, optional points, archive/duplicate/CSV export)
- Multi-attempt worksheet photo upload per activity with 13-code image quality gate, Return & Release workflow, attempt history, and teacher pinning
- OpenCV preprocessing, scale normalization, deskewing, target-aware word segmentation, feature extraction (size consistency, spacing, slant uniformity, baseline alignment), SimpleHTR transcription & CTC letter zoning, and vector stroke tracing
- MobileNetV2 CNN letter-formation analysis (Stage 1 on CCC/C-Cube; Stage 2 calibrated on pilot word crops)
- Diagnostic engine generating criterion scores (with N/A handling for single-word spacing and unsupported slant), qualitative bands (`25/50/75`), interactive SVG overlays (`Writing marks`), expert-validated 5×4 rubric descriptors, and deterministic dynamic writing tips
- Classroom gradebook with optional points, overrides, Assign 0, Excuse, and formula-safe CSV export; in-app notifications (plus optional email dispatch infrastructure); private per-submission comments; interactive SVG Cursive Guide with custom `Word Preview`
- Progress monitoring dashboards across Teacher Portal and 4-tab Parent Portal (`Recent`, `Practice`, `Progress`, `Grades`)

### 4.2 Out of scope
- Freeform compositions, essays, journals, or classroom notes (only standardized, teacher-predefined activities are assessed)
- Real-time handwriting capture/feedback while the student is physically writing on a tablet/stylus (pedagogical reference guides and post-upload dynamic writing tips *are* in scope)
- Auto-generated downloadable/printable handwriting worksheet PDFs
- Dedicated multi-school admin portal

---

## 5. Build Roadmap & Completed Phases

### Phase 1 — Instrumentation & Calibration Data Collection *(Completed)*
- Teacher portal, class sections, roster CRUD, activity creation, worksheet upload, raw CV measurement display, and manual 4-band rubric entry (`SCORING_ENGINE=manual`).

### Between Phases — Calibration & Model Training *(Completed)*
- Collected paired pilot dataset (`N = 52` worksheets across `13` students × `4` activities, `611` word crops).
- Completed Stage 1 MobileNetV2 fine-tuning on CCC (`34,344` train / `3,816` val / `19,133` test; `79.96%` test accuracy), Stage 2 regression calibration (`writewise-model.keras`), SimpleHTR (`simplehtr_iam.keras`), and Spearman's Rho analysis (`docs/CALIBRATION_SCORING_GUIDE.md` §7).

### Phase 2 — Calibrated Scoring & Full System *(Completed)*
- Activated `CalibratedScoreProvider` (`SCORING_ENGINE=calibrated`) alongside retained `ManualScoreProvider` / `manual_score` history (manual rubric UI entry is gated off in calibrated mode, not deleted from the schema).
- Shipped Parent Portal, progress dashboards, interactive SVG diagnostic overlay, and dynamic writing tips.

### Phase 3 — Classroom-Style Activities *(Slices 1–3, 5, 6 Verified; Slice 4 Code Merged, Dispatch OFF)*
- **Slice 1 (Targeting & deadlines):** Activity titles, instructions, owned section/student targeting, Asia/Manila deadlines, and parent upload closure.
- **Slice 2 (Return & release):** Multi-attempt history, Return (reason, note, optional resubmit deadline), per-student deadline overrides, attempt pinning, draft-by-default results, and single/bulk release.
- **Slice 3 (In-app notifications):** Header bell with 60s polling, 15-minute pg_cron deadline sweep, and deep links across 9 event types.
- **Slice 4 (Optional classroom email):** Privacy-safe generic Resend emails for `submission_returned` and `due_soon`, owner opt-out preferences, and external Node 24 Railway timer (`ops/email-dispatch/`). Code and retirement migration merged; hosted timer activation intentionally OFF (`EMAIL_DISPATCH_ENABLED=false`) pending operational smoke.
- **Slice 5 (Points & gradebook):** Optional activity points (`points_possible`), recorded composite conversion (`25/50/75` bands, manual `12.5/37.5/62.5/87.5` midpoints), overrides, Assign 0, Excuse, section gradebook grid, formula-safe CSV export, and parent released-only `Grades` tab.
- **Slice 6 (Private submission comments):** Separate per-upload Teacher ↔ Parent text-only threads (`1–1,000` chars), author deletion scrubbing, per-upload teacher locking, and version-checked coalesced unread alerts.

### Phase 4 — Student Avatars, Growth Badges & Production Polish *(Completed)*
- 16 stationery student avatars (+ `"auto"`), 10 Growth badges with 5 avatar border tiers and `badge_earned` alerts, nullable single-word spacing & 3-core-criteria dynamic composite, `lsd_stems_shear_v5` slant uniformity, expert-validated 5×4 rubric descriptors, interactive Cursive Guide with custom `Word Preview`, strict Base UI shadcn migration, and public `/privacy` & `/terms` pages.

*Live verification records and remaining optional ops items are tracked in `IMPLEMENTATION_STATUS.md`.*

---

## 6. Core User Flows

### Teacher — Create & Assess an Activity
1. Teacher logs in, selects/creates their class roster (student name + section)
2. Teacher creates a new activity: types target text (letters/words/sentence)
3. Students complete the activity on paper (outside the system)
4. Teacher (or parent, if take-home) photographs the completed worksheet and uploads it
5. System processes synchronously — teacher sees a short loading state ("Analyzing handwriting...") — no background queue for MVP
6. **Phase 1:** teacher sees raw measurements and manually enters their own rubric score
7. **Phase 2:** teacher sees the calibrated score, qualitative band, and diagnostic feedback (visual overlay + text breakdown) immediately
8. Result is saved to that student's assessment history

### Parent — View Progress (Phase 2 only)
1. Parent logs in, sees their child's profile
2. Views per-criterion score trend over time + overall composite trend
3. Views latest diagnostic feedback for the most recent submission
4. Can upload their child's completed sheet for a teacher-assigned take-home activity

---

## 7. Functional Requirements by Module

### 7.1 Teacher Portal
- Class sections (`public.section` CRUD) and roster management (add/edit/bulk-add/batch-move students, parent invites & resend, stationery avatars, Growth badge inspection, unenroll without deleting historical records)
- Targeted activity management (title, instructions, target text, take-home vs. in-class mode, section/student targeting, Asia/Manila deadlines, optional points, archive/unarchive, duplicate, CSV export, delete guard)
- Multi-attempt submission upload, Return (reason/note/resubmit deadline), single/bulk Release, attempt history & pinning, and single/batch hard deletion
- Calibrated assessment breakdown, interactive `Writing marks` SVG overlay, raw CV metrics inspection, and retained manual rubric fallback when `SCORING_ENGINE=manual`
- Section Gradebook (`/gradebook`) with overrides, Assign 0, Excuse, and formula-safe CSV export; in-app notifications; per-submission private comments; email preferences
- Class-wide dashboard (sortable by weakest criterion, class-average trend) and per-student drill-down drawer with dynamic writing tips
- Reference tools: `CursiveGuideDialog` (SVG Alphabet + custom `Word Preview`) and `RubricReferenceDialog` (with expert-validated 5×4 analytic descriptors)

### 7.2 Parent Portal
- Own linked child(ren) only, with multi-child switcher (centered dropdown on desktop, bottom drawer on phones)
- 4-tab `/progress` workspace (`Recent`, `Practice`, `Progress`, `Grades`) with always-visible numeric scores alongside band badges and urgent practice banner
- Growth badge collection (`BadgeSection`), stationery avatar picker (`Change avatar`), per-criterion & composite trend charts, and past worksheet archive
- Take-home submission upload, retry/delete for ungraded uploads, private submission comments, in-app notifications, and `/parent-settings`

### 7.3 Computer Vision, HTR & CNN Module
- Upload hardening (magic bytes, pixel-dimension cap, unconditional EXIF strip) and 13-code image quality gate (resolution, brightness, contrast, blur, 3-line guidelines, off-guideline, word-count reconciliation, cursive connectivity)
- Preprocessing, background illumination normalization, scale normalization, deskewing, and target-aware word segmentation
- OpenCV feature extraction: **size consistency**, **spacing** (nullable on single-word), **slant uniformity** (`lsd_stems_shear_v5`, nullable when unsupported), **baseline alignment** (ligature-preserving), and vector stroke tracing
- SimpleHTR (`simplehtr_iam.keras`) non-rejecting transcription, casing notes, optional Pass C tie-breaking, and CTC forced-alignment letter zoning
- MobileNetV2 CNN Stage 2 letter-formation regression (`writewise-model.keras`) + `ScoreProvider` (`CalibratedScoreProvider` active, with C1 hyperbolic tail floor `5.0` and dynamic 3/4/5-criterion composite)

### 7.4 Diagnostic Engine
- Converts numeric scores into four qualitative bands (`Needs Improvement` `< 25`, `Developing` `25–49`, `Satisfactory` `50–74`, `Excellent` `75–100`), with N/A support for single-word spacing / unsupported slant
- Generates interactive SVG visual overlay annotations (`Writing marks`) using vector stroke tracing and CTC letter zones
- Generates criterion-by-criterion text notes and deterministic audience-adapted dynamic writing tips (`Writing tip:` / `Keep it up:`)

### 7.5 Progress Monitoring Dashboard
- Teacher view: per-student trend + class-wide roster sortable by weakest criterion + class-average trend + Growth badges
- Parent view: own child's per-criterion trend + composite trend + Growth badges + released coursework grades

---

## 8. Data Model (key entities — 18 public tables, see `DATABASE.md`)

`teacher`, `parent`, `section`, `student` (with `avatar_id`), `teacher_student`, `student_parent`, `activity`, `activity_assignment`, `submission`, `measurement`, `manual_score` (retained history), `student_work`, `student_work_grade`, `notification`, `email_outbox`, `submission_comment_thread`, `private_comment`, and `student_badge` (plus views `active_submission` & `activity_work_state`).

---

## 9. Non-Functional Requirements

- **Performance:** synchronous processing; each submission should return results within the same session (no background job queue at pilot scale)
- **Platform:** mobile-responsive web app (not a native app) — accessed via phone browser on Android 9+/iOS 15+ for photo capture and upload, and via desktop/laptop browser for review
- **Privacy & data protection:** compliant with the Data Privacy Act of 2012 (RA 10173); real student names stored in-app for practical teacher/parent use, restricted by role-based access; anonymization applied only when exporting data for thesis analysis; informed consent collected via paper forms outside the app
- **Reliability & Usability:** evaluated post-build via the ISO/IEC 25010 questionnaire (Functional Suitability, Performance Efficiency, Usability, Reliability, Compatibility)

---

## 10. Technical Stack

| Layer | Choice |
|---|---|
| Frontend | Next.js 16, React 19, TypeScript, TanStack React Query |
| UI | Tailwind CSS v4, shadcn/ui (`base-luma` / `@base-ui/react`, Base UI Toast) |
| Backend | Python 3.13, FastAPI (`0.141+`), Pydantic v2 |
| Computer Vision | OpenCV (`opencv-python-headless`), Pillow |
| Machine Learning | TensorFlow/Keras (MobileNetV2 CNN + SimpleHTR) |
| Database / Storage / Auth | Supabase (PostgreSQL 17 + RLS + pg_cron, Storage, Auth) + Cloudflare Turnstile |
| Optional Email | Resend + `ops/email-dispatch` (Node 24 Railway timer, off by default) |
| Data Visualization | Recharts |
| API & Dev Tools | Antigravity / VS Code, Git, GitHub Actions CI, FastAPI Swagger UI (`/docs`) |
| Deployment | Vercel (`writewise.tech`), Railway (backend + optional email timer) |

---

## 11. Research Benchmarks & Defense Outcomes *(Completed December 2026)*

Original capstone benchmark targets vs. verified outcomes (full details in `docs/ML_PIPELINE.md` §5, `docs/CALIBRATION_SCORING_GUIDE.md` §7, and `docs/research/results-and-discussion-flow/`):

- **CNN Stage 1 letter-formation backbone (target ≥ 90%):** Achieved **`86.11%`** clean validation accuracy (Epoch 48) and **`79.96%`** untouched 52-class CCC test accuracy (`70.34%` macro F1, `79.78%` weighted F1).
- **Diagnostic correlation (target $\rho \ge 0.70$, $N = 52$ pilot):** End-to-end statistically significant positive agreement on **Spacing** ($\rho = +0.4136, p = 0.0023$; `84.6%` within one band) and **Letter Formation** ($\rho = +0.2931, p = 0.0349$; `88.5%` within one band; in-sample static crop $\rho = 0.8595$), with documented limitations on Baseline Alignment and earlier-cohort Slant Uniformity that motivated post-pilot `lsd_stems_shear_v5`, ligature preservation, and scale normalization upgrades.
- **ISO/IEC 25010 evaluation (target ≥ 4.0 / 5.0):** Completed for final defense (`docs/research/results-and-discussion-flow/section-5.md`).

---

## 12. Remaining Operational & Future Enhancements

- Dedicated multi-school Admin role
- Curriculum-aligned activity template library
- Background/async CV processing queue (if concurrency exceeds single-worker synchronous limits)
- Hosted activation of optional classroom email (`ops/email-dispatch/`, `EMAIL_DISPATCH_ENABLED=false` pending hosted timer/inbox smoke)
- Post-defense field calibration of `lsd_stems_shear_v5` and student-grouped Stage 2 retraining (`INTER_AREA` parity)
