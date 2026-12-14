# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

**Primary user: Teachers** — basic education teachers (school-agnostic across Philippine classrooms) who manage class sections and rosters, create targeted cursive handwriting activities with deadlines and optional points, upload/review student worksheet submissions, return or release assessments, enter grades/comments, and monitor per-student and class-wide progress. They access the system via desktop/laptop browser for review and via phone browser (Android 9+/iOS 15+) for photo capture and upload.

**Secondary user: Parents/Guardians** — parents of enrolled students who view their own child's recent feedback, practice tasks, progress trends, growth badges, and released grades across a 4-tab portal (`Recent`, `Practice`, `Progress`, `Grades`), communicate via private submission comments, customize student avatars, and upload completed take-home worksheets. Same device profile as teachers.

**Students** (Learners, minors) — no account, no direct system access. They exist only as roster records a teacher creates and links submissions to. All student interaction happens on paper.

There is no separate admin role for the pilot. The teacher setting up the class is the local admin.

## Product Purpose

WriteWise is a web-based system that uses computer vision (OpenCV) and a fine-tuned MobileNetV2 CNN to automatically assess uploaded cursive handwriting activity sheets against five measurable criteria — **Letter Formation**, **Size Consistency**, **Spacing**, **Slant Uniformity**, and **Baseline Alignment** — generate explainable diagnostic feedback and dynamic writing tips, and track a student's handwriting development over time.

It gives teachers an objective, faster grading tool (replacing manual, time-consuming, subjective assessment-by-eye) and gives parents visibility into their child's progress that they otherwise lack, especially given post-pandemic cursive instruction gaps.

Success means: validated scoring correlation (Spearman's Rho ≥ 0.70 per criterion between system and teacher scores), CNN accuracy ≥ 90% on held-out test split, and ISO/IEC 25010 evaluation ≥ 4.0/5.0 across five quality characteristics.

## Positioning

Standard OCR transcribes text and discards the physical/structural quality of the handwriting — which is exactly what WriteWise evaluates. The core differentiator is CV + CNN-based objective cursive assessment with explainable, per-criterion diagnostic feedback (visual overlay annotations + text breakdowns), paired with a progress monitoring dashboard that tracks handwriting development over time. No comparable tool offers criterion-decomposed cursive assessment with this degree of transparency into the scoring.

## Operating Context

- **Target setting:** School-agnostic — any basic-education classroom in the Philippines
- **Academic context:** BSIT capstone/thesis project (Holy Cross of Davao College); **final defense completed and defended (December 2026)** — system is production-ready with ongoing polishes
- **Team:** Ryan Christopher B. Estoque, John Lawrence V. Monleon, James David B. Asoy, Saara Eliana G. Ibag
- **Live domain:** `writewise.tech` (`info@writewise.tech`), deployed on Vercel (frontend) + Railway (FastAPI backend + optional `ops/email-dispatch` cron container) + Supabase (PostgreSQL, Auth, Storage)
- **Workflow:** Teacher defines a targeted cursive activity (title, instructions, target text, take-home/in-class mode, due date, optional points) → students complete it on paper → teacher (or parent, for take-home) photographs the completed worksheet → uploads via phone or desktop browser → system processes synchronously (no background queue) → results appear as drafts until teacher releases or returns for resubmission
- **Delivery history:** Built across four phases — Phase 1 (teacher tooling, raw CV measurements, manual rubric calibration data collection), Phase 2 (calibrated auto-scoring, diagnostic overlays, parent portal, dashboards), Phase 3 (classroom assignments/deadlines, Return & Release, in-app notifications, optional email dispatch infrastructure, points & gradebook, private per-submission comments), and Phase 4 (student avatars, Growth badges, interactive cursive guide with Word Preview, expert-validated 5×4 rubric descriptors, dynamic writing tips, and legal pages)

## Capabilities and Constraints

**Capabilities:**
- **Teacher portal:** Class section management, roster CRUD with bulk add/move and parent invite/resend, targeted activities (deadlines, take-home/in-class mode, optional points, archive/duplicate/CSV export), multi-attempt worksheet upload & Return/Release/pinning workflows, calibrated assessment + raw CV inspection (with retained manual rubric scoring fallback behind `SCORING_ENGINE`), points Gradebook with CSV export, private per-submission comments, in-app notifications & email preferences, class-wide and per-student drill-down dashboards
- **Parent portal:** 4-tab layout (`Recent`, `Practice`, `Progress`, `Grades`), always-visible numeric scores alongside band badges, urgent practice banner, take-home worksheet upload & retry/delete for ungraded uploads, Growth badges & stationery avatar picker, private comments, notifications, and settings
- **Pedagogical reference tools:** Interactive SVG `CursiveGuideDialog` (animated stroke-by-stroke alphabet + custom single-line 3-rule `Word Preview`) and role-adapted `RubricReferenceDialog` (3-line geometry diagrams + expert-validated 5×4 analytic descriptors for teachers)
- **Public & auth surfaces:** Public landing page (`/`) with interactive assessment demo, self-service Teacher & Parent signup (`/signup`), `/login`, `/reset-password` (all protected by Cloudflare Turnstile), and public `/privacy` and `/terms` pages
- **CV & HTR pipeline:** 13-code image quality gate (blur, brightness, contrast, resolution, 3-line guideline presence, off-guideline check, cursive connectivity, word-count reconciliation), preprocessing + scale normalization + deskew, target-aware word segmentation, feature extraction (`lsd_stems_shear_v5` slant uniformity, chasm-filtered/nullable spacing, ligature-preserving baseline alignment, asymmetric core-zone size consistency), SimpleHTR transcription & CTC forced-alignment letter zoning, and vector stroke tracing
- **CNN:** MobileNetV2 fine-tuned on CCC/C-Cube (`52` case-sensitive classes, `79.96%` held-out test accuracy) with a Stage 2 letter-formation regression head calibrated on `611` real student word crops
- **Diagnostic engine:** Four qualitative bands (`Needs Improvement` / `Developing` / `Satisfactory` / `Excellent`, 25/50/75 cutoffs), interactive SVG visual overlay annotations (`Writing marks`), criterion-by-criterion text explanations, N/A handling for single-word spacing / unmeasured slant, deterministic audience-adapted dynamic writing tips (`Writing tip:` / `Keep it up:`), and assistive-tool disclosures

**Constraints:**
- Only standardized, teacher-predefined activities are assessed — no freeform compositions, essays, journals, or classroom notes
- System assumes uploaded images are clear, properly oriented, and of sufficient quality (quality gate rejects failures with actionable tips rather than reconstructing illegible photos)
- Synchronous worksheet processing only (no background job queue for CV/CNN inference)
- Mobile-responsive web app (not a native app)
- No automated dependency bots; updates are manual and deliberate
- Single Uvicorn worker; CNN and HTR models load from Supabase Storage at container startup with local disk caching
- RA 10173 (Data Privacy Act of 2012) compliant; EXIF stripping unconditional on every image write

**Undecided / deferred:**
- Dedicated multi-school admin role
- Curriculum-aligned template library
- Background/async CV processing queue
- Mobile push notifications
- Hosted outbound classroom email timer activation (code & container shipped; `EMAIL_DISPATCH_ENABLED=false` until operational smoke completes)

## Brand Commitments

- **Name:** WriteWise
- **Wordmark:** Poppins typeface paired with the calligraphic 'W' fountain-pen icon (`writewise-logo.png` / `writewise-app-icon-180.png`). Appears across the landing page, legal pages, auth screens, teacher sidebar, and parent navigation.
- **Voice:** warm, encouraging, never punitive — feedback language carefully avoids discouraging minors (students are the ultimate audience for the diagnostic notes, mediated through teachers and parents)

## Evidence on Hand

- CCC/C-Cube cursive character dataset (`34,344` train / `3,816` val / `19,133` test across `52` case-sensitive classes) — Stage 1 MobileNetV2 backbone achieved `86.11%` clean validation accuracy (`79.96%` untouched test accuracy)
- Expert-validated 5×4 analytic cursive handwriting rubric surfaced directly in the teacher `Scoring Rubric` dialog (`RUBRIC_DESCRIPTORS`)
- Phase 1 paired pilot dataset (`N = 52` worksheets across `13` students × `4` activities, `611` word crops) — Spearman correlation analysis completed (`research/output/correlation_analysis_report.md`) and Stage 2 regression head calibrated (`writewise-model.keras`, in-sample static crop $\rho = 0.8595$, end-to-end re-capture Letter Formation $\rho = +0.2931, p = 0.0349$, Spacing $\rho = +0.4136, p = 0.0023$, 88.5% / 84.6% within-one-band agreement)
- Deterministic audience-adapted diagnostic notes and dynamic writing tips (`frontend/lib/utils/writing-tips.ts`, covered by unit tests)
- No marketing testimonials or external press claims exist

## Product Principles

1. **Objective over subjective.** Replace gut-feel grading with measurable, reproducible, criterion-decomposed assessment — and show the work (overlay + breakdown), not just a number.
2. **Encouraging over judgmental.** Every piece of feedback a child eventually sees through their teacher or parent should be constructive, specific, and non-punitive.
3. **Privacy by default.** Students are minors with no login; real names are access-controlled by role; EXIF is stripped unconditionally; logs never contain identifiable data; anonymization happens only through a controlled export script.
4. **Calibration before automation.** The system earns the right to auto-score by calibrating against paired human expert judgment — transparent, explainable, and assistive rather than black-box.
5. **Focused scope over platform bloat.** Keep the classroom workflow cohesive, synchronous, and maintainable without premature multi-tenant complexity.
6. **No Institutional Endorsement Claims.** WriteWise is an independent developmental assessment instrument. The system is designed to be grade-level agnostic across basic penmanship instruction and never claims official DepEd curriculum alignment, certification, or institutional endorsement in user-facing UI or product copy. Formal curricular alignment is investigated solely within offline academic research validation instruments (`EXPERT_RUBRIC_VALIDATION_INSTRUMENT.md`).

## Accessibility & Inclusion

- WCAG 2.1 AA compliance (4.5:1 text contrast minimum, `--input-border` 3:1+ non-text contrast, semantic landmarks, visible keyboard focus, screen reader context for interactive elements)
- Color is never the sole signal — every band indicator pairs color with text label (accommodates the ~8% male color-blindness prevalence)
- `prefers-reduced-motion` respected throughout (CSS `@media (prefers-reduced-motion: reduce)` in `globals.css` / `landing.module.css`, `matchMedia` guards in SVG `CursiveStrokeCanvas`, and Web Animations API in `BadgeCelebration`)
- Mobile-responsive design for phone-browser access (Android 9+/iOS 15+) — teachers and parents in the Philippine basic-education context commonly access via smartphone
