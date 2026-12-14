# WriteWise — DESIGN.md

## Phase 3 Slice 6 - private submission conversations

Each actual upload has its own thread. Scored submission viewers use `Assessment | Comments` tabs (Teacher Phase 1 uses `Rubric | CV Metrics | Comments`; ungraded/pending/rejected viewers use `Status | Comments`). Processing, rejected, draft, released and returned attempts retain separate conversations. Activity/gradebook shortcuts use an explicit upload picker, initially the counted upload or newest upload; an open selection stays fixed across uploads/pin changes. Older attempts remain selectable. No-upload work says "Comments are available after a worksheet is uploaded." Point grades alone never create threads.

Retained activity/selected-child history lists sources separately with upload timestamps. Per-source unread indicators appear in picker/history/view tabs; gradebook cells aggregate across all attempts for the student/activity. Details alone never acknowledges messages. The shared Message/Bubble/Marker/Scroller view renders escaped text, chronological entries, Load older/Jump to latest, exact-source Return markers and author tombstones. Author deletion is confirmed inline. Teacher lock/unlock affects only this source. Show all assignment/archive/lock reasons while retaining readable history and authorized author deletion.

The composer says "Visible to the teacher and all linked parents immediately, even before results are released." It counts 1-1000 trimmed Unicode code points, preserves line breaks, bounds textarea height and disables pending writes without retry. Closing/changing account, child or upload clears drafts. Label controls, support keyboard dismissal/opener focus, and show safe errors. Successful source deletion cancels reads and clears private bodies only for returned deleted IDs; denied/failed deletes retain comments. Every source-deletion confirmation names permanent comment removal.

Teacher destinations: /activities/{activity}/submissions/{submission}?view=comments. Parent destinations: /progress?child={student}&activity={activity}&submission={submission}&view=comments. Duplicate/invalid/conflicting parameters and old pair-only links never guess an upload. Derived child/activity must match before body rendering/acknowledgment. Historical-owner comment access does not broaden worksheet access. Existing tab=grades behavior and sibling selection remain. Bell navigation alone never marks read: exact alerted source/version must be loaded, with single/all-read guards. [Approved design and acceptance matrix](superpowers/specs/2026-11-10-submission-private-comments-design.md).

## Phase 3 Slice 5 — gradebook surfaces

Teacher navigation includes Gradebook. Choose a section, search students and filter current/archived activities; those display filters never recalculate totals or narrow the CSV. The grid alone scrolls horizontally on a phone, with student labels retained. Cells expose student/activity context to assistive technology and support arrow-key movement. Show coursework status, automatic/final points, override state and publication separately from the handwriting assessment band. Totals explicitly include drafts for teachers.

Opening a cell shows its reviewed revision, override/clear/Assign 0, excuse/unexcuse and release controls, plus existing deadline, counted-attempt and Return controls. Work details load only while open. Saved grade changes require another review/release; a revision conflict refreshes data and asks the teacher to reopen and review, without automatically releasing a newer revision. Bulk confirmation names selected/currently eligible counts and authoritative changed/skipped results. Activity-wide release explicitly names its cross-section scope. Removing points uses a confirmation explaining cleared overrides and withdrawn point grades.

Parent Progress includes `Grades`, grouped by teacher with released-only totals. Pending point grades say "Not yet released" and retain their public maximum; no hidden value, synthetic zero or Draft badge appears. Bands-only work keeps its released handwriting assessment. Excused work is labelled and excluded. No-upload/points-only result notices open `Grades`; an unavailable target offers a return to `Grades`. Clearing a notification destination preserves the selected sibling. Inactive accounts suppress rendered grades/dialogs as well as clearing caches. Existing `Recent`, `Practice`, and `Progress` tabs and upload permissions are retained.

The student avatar appears beside the name in the roster, dashboard, worksheet review, and parent progress header. The roster form offers an optional avatar field. On the parent progress header, open the avatar’s badge details and choose **Change avatar**. The shared picker puts **Automatic** first, supports arrow keys and touch, and restores focus to its trigger when it closes. A failed save leaves the picker open with a retry message. Automatic uses the student ID and the fixed first 16 catalog options. **Add Another** resets the avatar to Automatic and keeps the selected section.

Avatar badge details show the student’s border tier and all ten Growth badges, with the requirement and either the award date or a Locked label. The teacher drill-down and parent Progress tab also show the collection. A badge notification checks the parent’s current link to the child, selects that child, opens Progress, and scrolls to their badges.

Teacher worksheet review and the parent’s released worksheet details highlight the badges earned on that worksheet alongside the student’s current avatar and border. Each badge animates once per viewing account per tab when it comes into view. The card stays visible on revisits and shows its final state immediately with reduced motion.

**A Computer Vision and CNN-Based Diagnostic Cursive Handwriting Assessment and Progress Monitoring System**

- **Document type:** Internal design guide (companion to `PRD.md`, `ARCHITECTURE.md`, `CV_PIPELINE.md`, `ML_PIPELINE.md`, `DATABASE.md`, `API_SPEC.md`, `TECH_STACK.md`, `SECURITY.md`, `TESTING.md`, `DEPLOYMENT.md`, `LEGAL_PAGES.md`)
- **Design Tokens & Theme Tokens Source:** see [DESIGN.md (root)](../DESIGN.md) for the active YAML tokens, CSS variables, and Impeccable specifications.
- **Team:** Ryan Christopher B. Estoque, John Lawrence V. Monleon, James David B. Asoy, Saara Eliana G. Ibag
- **Status:** Production (Post-Defense, December 2026) — reflects the shipped Phases 1–4 UX, screen inventory, interaction patterns, and copy, while [DESIGN.md (root)](../DESIGN.md) is the single source of truth for **visual tokens and component styling**.
- **Secondary use:** this document is written to be readable both as a build spec (concrete tokens/values a developer implements directly) and as source material for an AI UI-generation prompt (Figma AI / Google Stitch), if one is drafted later from it.

---

## Browser tab titles

Page titles use `Page Name | WriteWise`, with the suffix supplied by the root Next.js metadata template. Server pages export their page name as metadata; client pages use a server layout for metadata. Nested activity and submission routes declare their own titles so they do not inherit the activity list title.

The homepage retains `WriteWise | Cursive practice, turned into next steps` as an absolute title. Submission assessment retains its contextual student-and-prompt title once data loads, with `Submission Assessment | WriteWise` as the fallback.

Validation: ESLint, TypeScript (after regenerating Next.js route types), and backend Ruff pass. Local HTTP checks confirmed rendered titles for the homepage, sign in, sign up, password reset, invitation acceptance, privacy policy, and terms. Authenticated portal navigation and contextual submission titles still need browser QA; the available browser session was locked.

## 1. Design Principles

WriteWise sits between two audiences with genuinely different needs from the same screens: **teachers** need to trust it as a credible diagnostic instrument, and **parents** need it to feel supportive rather than alarming about their own child's developing skill. Almost every design decision in this document resolves that same tension — precision where it builds trust, warmth where it prevents anxiety — rather than picking one tone and applying it everywhere.

Three principles run through the whole system:

1. **Diagnostic, not evaluative.** This is a developmental tool tracking a skill in progress, not a pass/fail grade. Color, layout, and copy consistently avoid alarm-coded signals (no red, no "failing" language) in favor of a growth framing.
2. **Precision where it counts, warmth where it helps.** Data-dense surfaces (score tables, roster views, raw numbers) stay sharp-edged and flat. Human-facing surfaces (feedback panels, cards, buttons) get rounded corners and soft shadows. This split is a repeating pattern across shape, elevation, and even color — not a one-off choice.
3. **Two devices, two jobs.** Photo capture happens on a phone, in a classroom or at home. Review and analysis happens at a desk. The system is designed context-first, not as one generic responsive layout stretched across both.

---

## 2. Design Tokens

> **Single source of truth for visual tokens:** All active color hex values, typography scale, spacing steps, radii, shadows, and iconography rules live in [DESIGN.md (root)](../DESIGN.md) (paired with `.impeccable/design.json` and implemented in `frontend/app/globals.css`). Do not duplicate token tables here.

### 2.1–2.5 Visual System Rationale

- **Color System (§2.1 — see root `DESIGN.md` > Colors):** Brand accent is deep pine-teal, kept deliberately far from the 4-band warm developmental gradient (`Needs Improvement → Developing → Satisfactory → Excellent`) so interactive controls are never mistaken for diagnostic signals. Traffic-light red is never used on student scores because this tool assesses a developing skill, not pass/fail. **Color is never the only signal** — every band indicator pairs color with its text label (see §9, Accessibility). High-contrast `--destructive` (`#9C4A2F` light / `#E69875` dark, >6:1 WCAG AA) is reserved strictly for system errors and irreversible deletes.
- **Typography (§2.2 — see root `DESIGN.md` > Typography):** Poppins for headings, Inter with `tabular-nums` for body copy and dense data/scores, and Learning Curve for cursive specimens and penmanship accents.
- **Spacing Scale (§2.3 — see root `DESIGN.md` > Layout):** Constrained 4px-based Tailwind subset so 4 developers building screens in parallel keep consistent rhythm.
- **Shape & Elevation (§2.4 — see root `DESIGN.md` > Elevation & Depth, Shapes):** Sharp, flat surfaces (`0–4px` radius, 1px border, no shadow) on data tables signal precision; rounded, soft-shadowed surfaces (`12–16px` radius, `shadow-warm`) on cards, feedback panels, and dialogs signal warmth.
- **Iconography (§2.5 — see root `DESIGN.md` > Iconography & Visual Semantics):** Lucide outline icons paired with grounded domain semantics (no generic AI sparkle/magic icons, and no decorative icons on non-interactable headers, pill badges, or stat cards).

### 2.6 Motion

Motion is implemented without `framer-motion` (not installed), using lightweight native primitives scoped to purposeful moments:
- **CSS transitions, `@keyframes`, and View Transitions (`tw-animate-css`, `frontend/app/globals.css`, `next.config.ts` `experimental.viewTransition`)** for dialogs, drawers, hovers, and route transitions.
- **Web Animations API (`element.animate`)** in `BadgeCelebration` for one-time Growth badge reveals.
- **`requestAnimationFrame`** in SVG `CursiveStrokeCanvas` for stroke-by-stroke letter drawing.

All motion respects `prefers-reduced-motion` (`motion-reduce:*` utilities, `@media (prefers-reduced-motion: reduce)`, and `matchMedia` checks).

---

## 3. Component Strategy

**Strict shadcn/ui (`base-luma` / `@base-ui/react`) + Tailwind CSS v4.** Visual identity is expressed through CSS variables and `@theme inline` in `frontend/app/globals.css` (no `tailwind.config`). App-wide notifications use **Base UI Toast** (`frontend/components/ui/toast.tsx`, not Sonner).

**Dark mode tokens:** `frontend/app/globals.css` defines a complete `.dark` variable palette alongside light mode tokens (no user-facing theme toggle is exposed in the portals).

---

## 4. Responsive & Layout Strategy

Two primary contexts, not one generic responsive layout:

| Flow | Primary context | Reasoning |
|---|---|---|
| Submission upload/capture | **Mobile-first** | Real-world device is a phone camera, per PRD §9 (Android 9+ / iOS 15+) |
| Dashboard, roster, review, diagnostics | **Desktop-first** | PRD §9 explicitly names desktop/laptop as the review context |

Both remain functional (not broken) at the non-primary size — this is about which breakpoint gets primary design attention, not about excluding either device.

**Full-Width Portal Canvas (No Maximum-Width Caps):** Both the Teacher Portal and Parent Portal use the full available viewport width (`w-full min-w-0`) with consistent horizontal page gutters (`px-4 sm:px-6`). Never apply centered maximum-width constraints (`max-w-7xl`, `max-w-5xl`, `max-w-4xl`, `container`, etc.) to layout shells or individual page containers. Every route must occupy the same edge-to-edge fluid canvas without width jumps between pages.

**Touch Target Standard (WCAG 2.5.5 / 2.5.8):** All interactive controls (buttons, form inputs, dialog triggers/actions, and sidebar nav links) must maintain a minimum touch target height of 40px (`h-10`) on mobile viewports (<640px/768px), scaling to desktop `h-9` (`h-10 sm:h-9` or `h-10 md:h-9`).

---

## 5. Navigation & Information Architecture

Role-differentiated, matching how much "surface area" each role actually manages:

- **Teacher:** persistent left sidebar (desktop) structured into two functional groups:
  - **Classroom Navigation:** Dashboard (`/dashboard`), Class Roster (`/roster`), Activities (`/activities`), Gradebook (`/gradebook`). Classroom and reference groups share a named `Teacher navigation` landmark.
  - **Reference Guides:** Triggers for the interactive Cursive Guide and Scoring Rubric dialogs. Scoring Rubric uses a scales icon to remain distinct from Gradebook's book icon in collapsed mode.
  - **Collapsed Desktop Mode:** Icon-only navigation with rich Base UI tooltips, preserving the teacher's identity indicator via an initials avatar (`getInitials`) that reveals full name and email on hover/focus. The existing `sidebar_state` cookie restores the expanded/collapsed preference on reload; missing or invalid values default to expanded.
  - **Mobile Drawer:** Sheet drawer auto-dismisses (`setOpenMobile(false)`) immediately upon link navigation to prevent background trapping. The header toggle, drawer close button, upload button, navigation/reference rows, and account-menu actions retain at least 40px targets below the 768px desktop breakpoint.
  - **Sidebar Toggle:** The header toggle and desktop rail expose expanded state and identify the controlled sidebar. The header toggle's label and tooltip describe the current action: Open/Close navigation on mobile and Expand/Collapse sidebar on desktop.
  - **Keyboard Shortcuts:** A visible account-menu entry (`Keyboard shortcuts` with inline `<Kbd>?</Kbd>`) opens the shortcut guide. Sidebar upload and reference shortcut hints (`Ctrl/⌘+K`, `Alt/⌥+C`, `Alt/⌥+R`) appear inside Base UI Tooltips rather than inline on the sidebar buttons.
  - **Sign-out Recovery:** Failed sign-out keeps the confirmation open and re-enables its action for retry. The notification uses plain language with connection/retry guidance and never displays raw authentication error messages.
  - **Subroute Matching:** Prefix-aware active state highlighting (`pathname === href || pathname.startsWith(href + '/')`) maintains parent tab highlighting on nested detail pages (e.g. `/activities/[id]`, `/activities/[id]/submissions/[submissionId]`).
  - **Constrained-height navigation:** The collapsed floating desktop rail (`variant="floating"`) preserves vertical scrolling so reference actions remain reachable in short windows. Settings marks the account trigger active and its menu link as the current page.
  - **Upload setup guidance:** The upload details step distinguishes loading, failed reads, missing activities, missing roster students, unassigned students, and unmatched searches. Missing setup includes a destination to Activities, Class Roster, or the selected activity's assignments; navigation closes the upload dialog first.
  - **Stationery Student Avatars & Growth Badge Frames (Phase 4):** Illustrated `StudentAvatar` portraits (wrapped in `BadgePopover` with Tier 1–5 Growth badge frames) appear beside student names across the roster, class dashboard table, drill-down drawer, submission cards, badge celebrations, parent header, and progress views.
- **Parent:** lightweight top nav (`ParentNav`), mobile-first.
- **Multi-child parents:** When a parent has only one linked child, the center of `ParentNav` stays clean (no redundant pill). When multiple children are linked, tablet/desktop (`>= sm`) shows a centered dropdown switcher in `ParentNav`, and phones (`< sm`) show a centered pill button in `ParentNav` that opens a bottom sheet `Drawer` ("Switch student").

Class-related management (which roster/section a teacher is linked to) lives on the Roster screen, not in Settings — one source of truth for "class" information.

---

## 6. Screen Inventory

**Public & Auth**
1. Public Landing Page (`/`) — interactive assessment studio demo, 5 criteria, growth strip, role signup CTAs
2. Sign In (`/login`), Self-Service Sign Up (`/signup`), Password Reset (`/reset-password`), Parent Invite Accept (`/accept-invite`) — all auth forms protected by Cloudflare Turnstile
3. Public Legal Pages (`/privacy`, `/terms`) — server-rendered RA 10173 disclosures (`docs/LEGAL_PAGES.md`)

**Teacher Portal**
4. Dashboard (`/dashboard`) — class-wide roster table sortable by weakest criterion, class-average trend, per-student drill-down drawer (with Growth badges & dynamic writing tips)
5. Class Roster (`/roster`) — student CRUD, bulk add/move, `ManageSectionsDialog`, parent invite/resend, stationery avatar picker
6. Activities (`/activities`) & Activity Detail (`/activities/[id]`) — targeted activity creation/editing/archiving/duplication, unified student work review queue, release controls, worksheet history
7. Submission Assessment Workstation (`/activities/[id]/submissions/[submissionId]`) — full-width studio inspector, `Writing marks` SVG overlay, calibrated `Assessment | Comments` tabs (or Phase 1 `Rubric | CV Metrics | Comments`; rejected `Status | Comments`), Return/Release/pinning controls, Growth badge celebration accordion
8. Gradebook (`/gradebook`) — section coursework grid, cell editor (`WorkGradeSheet`), overrides, Assign 0, Excuse, bulk release, formula-safe CSV export
9. Teacher Settings (`/settings`) — profile, School/Institution, password update, and email notification toggle (`NotificationSettingsCard`); sign out lives in the sidebar account menu

**Parent Portal**
10. Child Progress Workspace (`/progress`) — 4-tab layout (`Recent`, `Practice`, `Progress`, `Grades`), urgent practice banner, take-home upload dialog, `WorksheetViewDialog` (`Assessment | Comments`), `PendingWorksheetDialog` (`Status | Comments`), `BadgeSection`, and `AvatarPickerPopover`
11. Parent Settings (`/parent-settings`) — profile, password update, email notification toggle; sign out lives in `ParentNav`

**Parent progress hierarchy (`/progress`):** Desktop uses the full viewport width with normal page gutters (`px-4 sm:px-6`). The view is organized into a sticky 4-tab bar (**`Recent`**, **`Practice`**, **`Progress`**, and **`Grades`**):
- **`Recent` (default once scored worksheets exist, or when no take-home practice is assigned):** `LatestSubmissionCard` pairs the latest worksheet photo with prompt, date/trend, composite `BandBadge` + always-visible percentage (`Math.round(score)%`), composite `BandPositionBar`, and **`View worksheet & marks`** / **`Comments`** actions. Below it, the 5-row `Skill breakdown` card lists each criterion (with optional `Top strength` / `Practice focus` label, `BandBadge`, `%`, and chevron); tapping a row opens `WorksheetViewDialog` focused on that criterion.
- **`Practice` (default on zero-result onboarding when open take-home worksheets exist; shows live open-work count):** Displays assigned take-home worksheets (`TakeHomeActivities`) in a responsive grid alongside the current practice-focus tip, Cursive Guide trigger, and inline `WorkCommentsButton`.
- **`Progress`:** Leads with **`BadgeSection`** (all 10 Growth badges + collapsible full collection), followed by full-width longitudinal `CriterionTrendChart` (always showing numeric score details — no percentage toggle) and `PastWorksheetsSection`.
- **`Grades`:** Renders `<ParentGrades />` grouped by teacher with released-only totals and inline `WorkCommentsButton` on rows.

Below the sticky tab bar and page header (hidden on `Practice`), `UrgentPracticeBanner` appears when an open worksheet needs a replacement photo, is overdue but still open, or is due within 48 hours. Replacement photos take priority, then overdue work, then the nearest upcoming deadline. Numeric percentages are **always visible** alongside band badges across both portals (no percentage toggle switch).

---

## 7. Key Interaction Patterns

### 7.1 Submission Upload Flow

1. **Capture:** native file input (`<input type="file" capture>`) opens the device's own camera/photo picker. No custom in-browser camera UI — the backend quality gate (ARCHITECTURE §8) is already the real validation layer; a client-side camera guide would duplicate that work for a 9–10 week runway with no spare margin.
2. **Preview & confirm:** the selected photo is shown full-size with **Retake** and **Submit**, alongside an explicit re-display of which student and activity this submission will attach to (e.g. "Student: Juan Dela Cruz · Activity: Week 3 Cursive Practice").
3. **Submit** → processing state.

> **Why the confirm step names the student and activity, not just the photo:** the real risk here isn't just a bad photo — it's a teacher moving fast through a class of 30 and attaching the right worksheet to the wrong student. That kind of mis-attribution corrupts the Phase 1 calibration dataset as seriously as a blurry image does, and a one-line confirmation catches it for free.

### 7.2 Processing / Loading State

A single `Spinner` with rotating, staged progress copy tailored by role:
- **Teacher (`quick-upload-dialog.tsx`):** `"Checking image quality…" → "Analyzing handwriting…" → "Calculating scores…"`
- **Parent (`parent-upload-dialog.tsx`):** `"Checking photo clarity…" → "Reading handwriting lines…" → "Sending to teacher…"`

### 7.3 Quality-Gate Rejection State

Inline `QualityErrorCard` (`frontend/components/submissions/quality-error-card.tsx`) maps **13 quality-gate and pipeline codes** (`BLUR`, `BRIGHTNESS`, `LIGHTING`, `CONTRAST`, `RESOLUTION`, `SKEW`, `OCCLUDED`, `NO_TEXT`, `NO_GUIDELINES`, `OFF_GUIDELINES`, `SCRIPT_NOT_CURSIVE`, `SEGMENTATION_COUNT_MISMATCH`, `TARGET_TEXT_MISMATCH`) to role-specific teacher/parent guidance, actionable multi-bullet tips, a zoomable photo inspection modal, and an immediate **Retake** action. Capture tips preserve the original worksheet (never asking students to retrace existing writing).

### 7.4 Diagnostic Overlay (`Writing marks`)

Five annotation layers — one per criterion (`Letter Formation` via vector stroke tracing & CTC letter zones, `Size Consistency`, `Spacing` with N/A handling on single-word samples, `Slant Uniformity`, and `Baseline Alignment`) — rendered as an interactive SVG layer over the worksheet photo via `CalmOverlayToolbar` (`Writing marks` toggle, `Paper lines` toggle, floating `Guide` popover; Teacher adds a practice-area focus stepper). Parent `WorksheetViewDialog` defaults to the child's `practiceFocus` criterion to keep the photo calm; selecting any criterion spotlights its marks (`0.92` opacity) and dims others (`0.25`).

### 7.5 Composite Score Display

A **horizontal band-position indicator** (`BandPositionBar`) spanning the four bands (`Needs Improvement` / `Developing` / `Satisfactory` / `Excellent`, `25 / 50 / 75` cutoffs) with an always-visible numeric percentage alongside the `BandBadge`.

### 7.6 Criterion Breakdown Panel

A vertical stacked list in canonical criterion order (**Letter Formation, Size Consistency, Spacing, Slant Uniformity, Baseline Alignment**) rendered via `Collapsible` accordion rows (`CriterionFeedbackRow`). Expanding a row highlights its corresponding `Writing marks` on the worksheet photo and reveals the diagnostic sentence plus the deterministic dynamic **`Writing tip`** / **`Keep it up`** coaching callout. Unmeasurable criteria (single-word spacing or unsupported slant) display an `N/A` badge with an explanation.

### 7.7 Trend Charts

Recharts line charts with the **band zones shaded in the background** (each horizontal zone tinted with its band color from §2.1), so a viewer can gauge which band a point falls in by vertical position alone, without reading the axis. Legend pairs each shaded zone with its band name (accessibility, §10).

### 7.8 Class-Wide Dashboard Table

A standard sortable data table (student rows × criterion columns), matching the PRD's explicit "sortable by weakest criterion" requirement — not a card grid, which would lose the column-scan behavior that requirement depends on. Each score cell shows a small band-color indicator alongside the number, so scanning a sorted column for at-risk students is a fast visual scan, not a read-every-number exercise.

### 7.9 Manual Rubric Entry (Phase 1)

Five rows (one per criterion), each a **segmented button group** showing all rubric options as tappable buttons — no dropdown menu-opening step. Optimized for the actual repetitive task: one teacher, many submissions, five criteria each, done fast and precisely.

> **Why this screen gets its own optimization pass:** this input directly feeds the Spearman's Rho calibration study — the PRD's own top-flagged project risk. A segmented button group is faster than a dropdown (no menu-open step) and safer than a slider (no accidental drift), which matters more here than on almost any other screen in the product.

### 7.10 Submission Attempt Management & Deletion

Provides safe, role-scoped removal of mistaken, illegible, or duplicate submissions:

- **Teacher portal:** From the submission detail modal/page, an accessible **"Delete Attempt"** button opens a high-contrast confirmation `AlertDialog` using the `--destructive` token (§2.1). Confirming permanently removes the attempt, raw CV measurements, rubric scores, and stored photo, invalidating dashboard queries and returning to the activity or student view.
- **Parent portal:** For take-home activities, parents who uploaded a worksheet photo can select **"Delete Upload"** from the assignment view or worksheet dialog *only while the submission is un-graded* (`canDelete = true`). This allows retaking an accidental or blurry upload before the teacher reviews it. Once graded, deletion is disabled/hidden to preserve evaluated school records.
- **Confirmation dialog:** Uses clear, unambiguous copy stating that deletion is permanent and cannot be undone, avoiding vague warning language (§8.1).

### 7.11 Unified Scoring Rubric Reference

A shared interactive modal (`frontend/components/rubric-reference-dialog.tsx`) accessible from both the teacher sidebar (`Scoring Rubric`) and parent portal (`Score Guide`). Covers all 5 canonical criteria (**Letter Formation, Size Consistency, Spacing, Slant Uniformity, Baseline Alignment**) and the 4 developmental bands (**Needs Improvement** `0–24%`, **Developing** `25–49%`, **Satisfactory** `50–74%`, **Excellent** `75–100%`) with expandable 3-line SVG geometry diagrams. For teachers, Section 3 also surfaces the expert-validated **5×4 Analytic Rubric Descriptors** matrix (`RUBRIC_DESCRIPTORS`).

### 7.12 Interactive Cursive Guide & Custom Word Preview

`CursiveGuideDialog` (`frontend/components/cursive-guide-dialog.tsx`) offers two tabs:
- **`Alphabet`:** Powered by the SVG stroke animation component `frontend/components/cursive-stroke-canvas.tsx` (`<svg viewBox="0 0 400 115">`, animated via `requestAnimationFrame` with `prefers-reduced-motion` support). Includes search, 5 zone filters (`All`, `Ascenders`, `Midline`, `Descenders`, `High Joiners`), mobile filter drawer + swipe/stepper detail view, and `Upper (A–Z)` / `Lower (a–z)` toggle (slant guide and pairs mode were intentionally removed for visual clarity).
- **`Word Preview`:** Powered by `CursiveTextPreview` (`frontend/components/cursive-text-preview.tsx`), allowing teachers and parents to type custom text (up to 120 characters) or pick quick sample pills to preview joined cursive words on a single-line 3-rule `.cursive-preview-rules` sheet in the Learning Curve typeface.

### 7.13 Minimalist Dialog & Header Hierarchy

In accordance with visual hierarchy polish:
- **Card and Dialog Headers:** Decorative icon badges and redundant subheadings have been removed from header bars to create clean, high-density modal surfaces.
- **Activity Filter Controls:** Horizontal filter pills (`FilterPills`) support smooth edge gradients, horizontal scrolling on narrow viewports, and clean active/archived state toggles.

---

## 8. Content & Voice Guidelines

### 8.1 Language & Copy Register

English only — no i18n system (not in PRD/ARCHITECTURE scope, and full localization would be scope creep against the compressed timeline). Copy itself is written in **short, plain, jargon-free language** regardless — this covers the real comprehension gap for a Davao City parent audience without the engineering cost of a second-language system.

General writing rules:
- Active voice, plain verbs: "Add Student," not "Submit Student Record."
- Name things by what the person controls, not backend structure: "Upload a photo," not "Create submission."
- A button's label matches the confirmation it produces: "Submit" → "Submitted."
- Errors state what happened and how to fix it — never vague, never apologetic.
- No em dashes (`—`) in user-facing UI copy, diagnostic notes, tooltips, or labels. Use periods, commas, or colons instead (reserve standalone `"—"` strictly for empty numeric/score cells).

### 8.2 Diagnostic Note Voice

**Hybrid tone:** one clause states the objective measurement finding, a second short clause adds encouraging, next-step framing. Never uses judgment-coded language ("poor," "bad," "fails to"). This balances the teacher's need for diagnostic credibility with the parent's need for a non-alarming read.

Twenty template notes — five criteria × four bands:

**Letter Formation**
| Band | Note |
|---|---|
| Needs Improvement | Several letters aren't fully formed yet. Tracing practice on individual letters usually helps build this up. |
| Developing | Letter shapes are taking form but still inconsistent. Regular practice should smooth this out over the next few activities. |
| Satisfactory | Most letters are well-formed with only minor inconsistencies. Steady practice will sharpen the remaining details. |
| Excellent | Letters are consistently well-formed across the page, showing a strong, reliable foundation. |

**Spacing**
| Band | Note |
|---|---|
| Needs Improvement | Spacing between letters and words varies a lot. Practicing with spacing guides can help build a steadier rhythm. |
| Developing | Spacing is becoming more even but still uneven in places. Continued practice should even this out. |
| Satisfactory | Spacing is mostly even and easy to read. Small refinements will make it even more consistent. |
| Excellent | Spacing is even and consistent throughout, which makes the writing easy to read at a glance. |

**Slant Uniformity**
| Band | Note |
|---|---|
| Needs Improvement | Letter slant varies noticeably across the page. Slower, more deliberate strokes often help even this out. |
| Developing | Slant is becoming more consistent but still shifts in places. This typically steadies with more practice. |
| Satisfactory | Slant is mostly consistent with only slight variation, which is a good sign of developing pen control. |
| Excellent | Slant is consistent throughout the page, a clear sign of strong pen control. |

**Baseline Alignment**
| Band | Note |
|---|---|
| Needs Improvement | Letters drift above or below the line often. Practicing on lined paper with a visible baseline can help. |
| Developing | Letters are staying closer to the baseline but still drift in places. This usually improves with continued practice. |
| Satisfactory | Letters mostly sit on the baseline with only occasional drift, a solid sign of control. |
| Excellent | Letters consistently sit on the baseline throughout, showing strong control of line placement. |

**Size Consistency**
| Band | Note |
|---|---|
| Needs Improvement | Letter sizes vary a lot across the page. Practicing within guided size boxes can help even this out. |
| Developing | Letter sizes are becoming more even but still vary in places. This typically steadies with more practice. |
| Satisfactory | Letter sizes are mostly consistent with minor variation. Small refinements will make this even steadier. |
| Excellent | Letter sizes are consistent throughout the page, showing a strong, steady hand. |

**Dynamic Writing Tips Engine (`frontend/lib/utils/writing-tips.ts`):** Alongside the 20 baseline notes above, a deterministic synthesis engine inspects scalar CV measurements, per-word anomalies, and CTC letter zones (with 26 per-letter cursive cues) to generate audience-adapted **`Writing tip:`** and **`Keep it up:`** callouts across teacher submission detail, student drill-down drawers, parent worksheet views, and parent take-home practice focus (omitting raw numeric CV formulas from user-facing prose).

### 8.3 Empty States

Built using the Base UI / shadcn `Empty` primitive pattern: `EmptyMedia` (Lucide icon enclosed in a `bg-secondary text-secondary-foreground` badge) + `EmptyTitle` + `EmptyDescription` + `EmptyContent` with direct CTAs (e.g., Roster offers **Bulk Add** and **Add Student**). Treated as an invitation to act, not a dead end.

### 8.4 Self-Service Signup Flow

A unified `/signup` view sharing the practice-paper background (`.hero-practice-paper`) and warm card layout of `/login`:

- **Role Selection:** Two-segment toggle (`Teacher | Parent`, defaulting to Teacher; supports `?role=parent` query param):
  - *Teacher:* `"Manage your class roster, activities, and cursive assessments."`
  - *Parent:* `"Your child's teacher will link your account to their student record."`
- **Input Fields:**
  - *Full Name:* Required string input.
  - *School / Institution (Teacher only, optional):* Stored on `public.teacher.school_name`.
  - *Email address:* Validated email.
  - *Password:* Minimum 10 characters with live validity indicator (`text-band-4-text`). *(No separate Confirm Password input.)*
  - *Bot Protection:* `ResponsiveTurnstile` (Cloudflare Turnstile, also active on resend confirmation, `/login`, and `/reset-password`).
  - *Legal Links:* `"By signing up, you agree to our Privacy Policy and Terms of Service."` (each opening `/privacy` or `/terms` in a new tab).
- **Verification & Confirmation State (In-Card):**
  - `"We sent a verification link to [email]."` with spam-folder & already-registered notes, 60-second resend cooldown, `"Go to Sign in"` CTA, and `"Use a different email"` escape hatch.

---

### 8.5 Public Landing Page

The public `/` route introduces cursive assessment to teachers and parents before account creation. Signed-in teachers continue to `/dashboard`; signed-in parents continue to `/progress`.

- **Hero ("The Interactive Assessment Studio"):** Two-column asymmetric split pairing the headline ("Classroom to home, stroke by stroke." in Poppins with a Learning Curve accent), concise product summary, and primary Teacher/Parent CTAs on the left with the live interactive `AssessmentPreview` studio card on the right. Visitors toggle **`Assessment marks`** (a single `Switch` toggling both marks and guidelines) or select any of the five criteria via keyboard-accessible tabs (`role="tablist"` / `role="tab"` / `role="tabpanel"`, plus mobile accordion) to inspect geometric overlays (`620×340`, `aspect-[62/34]`) and two-part coaching feedback.
- **Workflow ("How it works"):** Three structured cards with custom schematic illustrations (`UploadArt`, `AssessArt`, `ProgressArt`).
- **Five Criteria & Developmental Bands:** Four-tier non-punitive developmental spectrum plus five-row illustrated specimen ledger (`FormationSpecimen`, `SizeSpecimen`, `SpacingSpecimen`, `SlantSpecimen`, `BaselineSpecimen`).
- **Longitudinal Progress (`GrowthStrip`):** Interactive three-week comparison card (Week 1, Week 4, Week 8 of *"kites fly high"*) connected by a visual progress thread.
- **Role Signup & Privacy Trust Strip:** Closing pine-teal section with Teacher (`/signup`) and Parent (`/signup?role=parent`) cards, three-pillar privacy strip, and underlined `"Read our Privacy Policy"` link.
- **Navigation:** Desktop header (`>= 768px`) links to **`How it works`**, **`Five criteria`**, and **`Progress`** (hidden below `768px` to keep mobile headers uncluttered); Sign in and Sign up stay visible at every size.

### 8.6 Assistive-Tool Disclosure

WriteWise discloses that it is an assistive diagnostic tool through `frontend/components/shared/assistive-notice.tsx` and `frontend/components/shared/portal-footer.tsx`:
- **Point of decision (`variant="inline"`):** Muted caption below calibrated `Skill breakdown` cards in `SubmissionAssessmentPane`, `WorkGradeSheet`, `BatchReleaseDialog`, `LatestSubmissionCard`, and `WorksheetViewDialog`, linking to `/terms#assessment` via `"How assessments work"`.
- **Reference (`variant="rubric"`):** Explanatory footer inside `RubricReferenceDialog`.
- **Ambient footers (`variant="footer"`):** Single muted line inside `PortalFooter` and the public landing page footer.

---

## 9. Accessibility

- **Color is never the sole signal.** Every band indicator (badges, chart zones, overlay legend, table cells) always pairs its color with the band's text name — covers the largest real accessibility gap (color-blindness affects roughly 1 in 12 men) without needing a secondary pattern/texture system.
- **Accessible Text Contrast (WCAG 2.1 AA):** All foreground text meets or exceeds the 4.5:1 ratio against light/dark card backgrounds. System destructive and error states enforce >6:1 contrast (`#9C4A2F` in light mode, `#E69875` in dark mode).
- **Semantic Landmark Hierarchy:** Enforce a single `<main>` landmark per view (outer `SidebarInset` serves as `<main>`, nested page wrappers inside use `<div>` or `<section>`). Navigation menus are wrapped in `<nav aria-label="...">` with dynamic `aria-current="page"` active bindings.
- **Screen Reader Context for Row Actions:** Interactive table actions provide dynamic, student-specific labels (e.g. `aria-label="Actions for [Student Name]"` and `<span className="sr-only">Actions for [Student Name]</span>`) per WCAG 2.4.4.
- **Visible Keyboard Focus:** Visible focus rings on all interactive elements (`focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2`).
- **Reduced Motion Respected:** CSS animations (`globals.css`, `landing.module.css`), Base UI modal/drawer transitions (`motion-reduce:animate-none motion-reduce:transition-none`), SVG stroke animations (`CursiveStrokeCanvas`), and Web Animations API badge reveals (`BadgeCelebration`) all honor `prefers-reduced-motion`.

---

## 10. Branding

**Wordmark:** `BrandLogo` and `BrandIcon` (`frontend/components/brand-logo.tsx`) render WriteWise's PNG brand assets (`/images/app_icons/writewise-logo.png` and `/images/app_icons/writewise-app-icon-180.png`, pairing the calligraphic 'W' fountain-pen icon with Poppins typography) across the landing page, legal pages, auth screens, teacher sidebar, and parent navigation.

---

## 11. Continuous Polish Notes

All Phase 1–4 UX specifications are implemented and live. Ongoing visual and ergonomics refinements focus on responsive polish, accessibility hardening, and keeping `writing-tips.ts` / portal copy strictly aligned with §8.1 (no em dashes in user-facing UI strings).


## Phase 3 Slice 1 — Assignment and deadline flow

Contract implemented on the feature branch; verification status is in IMPLEMENTATION_STATUS.md. Create/edit retains the existing modal visual system and adds required title, optional plain-text instructions, section checkboxes, optional individual targets, and a datetime-local input labelled "Due date and time (optional)". Due-date labels and displays omit the timezone name; conversion still uses Asia/Manila. Clearing due clears closure. Empty target selection receives inline feedback; no targets links to roster management. Retained targets no longer in the current roster have explicit removal controls. Unchanged targets are omitted from unrelated PATCH edits. Failed saves preserve entered values.

Duplicate copies title, prompt, instructions, mode and targets, clearing due/closure. Cards/details use title as the primary heading and retain the cursive prompt. The teacher activity page lists every assigned roster child, including children with no uploads, with Assigned/Missing/Turned in and Late. Quick upload filters choices by assignment and unlocks invalid prefills with explanatory recovery copy.

Parent activity reads are scoped to the selected child before fetching activity rows. Cards show title, instructions, mode, due date in Manila and coursework status; newer rejection/processing feedback is separate. In-class cards have no visible upload action. Closed take-home cards explain closure and disable upload; history remains available. Assignment/closure server errors refresh the list, close invalid upload flows and use error.code. Read errors show a retry state instead of an empty assignment list.

Statuses use the latest completed attempt ordered by created_at then ID descending. Without one, work is Assigned through the deadline and Missing strictly afterward. Late compares the completed attempt's persisted creation time with due. Timers refresh displayed status/closure while open. No draft/release/return/excused status is introduced in this slice.

Manual QA must cover create/edit/duplicate, section/direct/overlapping targets, roster removal/reselection, empty legacy activity edits, sibling isolation, both modes, open/closed/exact-boundary deadlines, processing/rejection after a completed attempt, timezone changes, keyboard controls, narrow screens, and archive/delete regressions. Component-only checks do not substitute for signed-in portal QA.

## Phase 3 Slice 2 — Return and release flow

Teacher submission detail shows the work state and whether the inspected attempt is counted/pinned. Completed attempts offer Return; the active graded draft offers Release result. Count this attempt pins a completed historical attempt; Use automatic selection clears the pin. Returned attempts retain their reason, note, photo and historical assessment, with rubric editing disabled.

The Return dialog requires a reason (wrong worksheet, blurry/cropped photo, wrong target text, incomplete, other), allows a plain-text parent note of up to 2,000 characters, and optionally sets a Manila-time resubmission deadline. Leaving the deadline blank preserves it. Returning an attempt requests fresh work without automatically counting an older attempt. A valid teacher pin can deliberately count an older completed attempt.

Assigned-student rows show the shared work status and Deadline & attempt controls. Settings change only fields the teacher edits: clear the student deadline to restore the activity deadline, or select an eligible completed attempt to pin. Past deadlines explain the resulting Missing state. Release results shows the draft count and confirms before bulk sharing; the server rechecks eligibility and reports the actual count.

The activity workspace retains the unified review queue, including assigned students without uploads, counted worksheet context, latest-upload status, worksheet history and persistent navigation sessions. Needs attention, Awaiting upload and All students combine with latest-upload filters, search and sorting. Worksheet inspection and return preserve this queue. Release review is activity-wide and independent of these filters.

The activity header displays the full ruled worksheet prompt and any instructions, with a Copy action beside the prompt heading and the created date and word/upload totals below it. The compact header keeps the activity title, deadline and upload action visible. The class summary exposes its next practice focus without opening the detailed chart; a measured zero remains a valid practice focus. Names wrap in both uploaded and no-upload rows. When worksheet drafts are absent and the activity has no point grades, release readiness appears as quiet status text rather than a disabled release button.

Activity-wide release starts with Review release, listing the currently ready worksheet results and student sections. Page filters do not limit release. Point-bearing activities load the existing section Gradebook reads while the dialog is open and show eligible draft point grades with their values, overrides and zeros, including work without uploads. Uncovered students are named and explicitly require manual review; a partial inventory never claims a complete count. Failed reads block confirmation and provide retry, and students missing from the loaded roster block confirmation until identified. Changes to worksheet state or fetched grade values/revisions require reviewing again. Activity/section links open the relevant Gradebook view. The server's returned release counts remain visible after success; this UI does not change publication eligibility or the scoring provider.

Roster, worksheet and work-state reads have distinct loading/error states. Progress totals wait for their dependencies; failed work-state reads fall back to newest uploads and label status unavailable, with retry. Empty assignment guidance opens activity editing. Release controls explain readiness and distinguish worksheet results from point grades; activities with points can open confirmation even with no worksheet drafts. The confirmation retains the point-grade inventory, discloses cross-section scope and any uncovered students, and stacks its actions to fit phone and desktop dialogs. Grouping, layout and sorting use keyboard-accessible radio groups in the View menu. The activity toolbar, attempt switcher and inspection actions have 44px phone targets.

Diagnostic scores identify Teacher rubric or Calibrated as their source. Class performance retains its scored-student count on phones and identifies its source; mixed summaries show the count from each source. These labels use the existing score resolver and do not change which attempts enter the aggregate.
