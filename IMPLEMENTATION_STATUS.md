# IMPLEMENTATION_STATUS.md

Live tracker of what's actually built, as opposed to what's planned. `docs/PRD.md` §5 is the authoritative *plan* (phases, timeline, build order) — this doc is the reality check against it. Update this whenever an item's status changes; don't let it drift.

**Last updated:** 2026-12-14 (Final defense completed and defended; system is production-ready with Phases 1–4 implemented and continuous UI/CV polishes ongoing. Optional hosted outbound email timer activation remains pending.)

## Summary

| Phase | Done / Total |
|---|---|
| Phase 0 — Setup | 17 / 19 *(2 optional ops items open: key-holder audit & health-ping workflow)* |
| Phase 1 — Teacher Tooling & Raw CV Pipeline | 26 / 26 |
| Between Phases — Calibration | 9 / 9 |
| Phase 2 — Calibrated Scoring & Full System | 14 / 14 |
| Phase 3 — Classroom-Style Activities | 5 / 6 slices verified *(Slice ④ code merged, dispatch OFF pending hosted timer activation)* |
| Phase 4 — Student Avatars, Growth Badges & Production Polish | 10 / 10 |

*Update this table whenever an item's status changes. Final defense completed in December 2026. Phase 3 Slice ④ email code, retirement migration, and `ops/email-dispatch/` container are merged and CI-verified, but hosted timer provisioning and live email activation remain intentionally OFF until operational smoke completes.*

---

## Phase 0 — Setup

One-time, shared-project-state facts. Not a place to track individual teammates' local `npm install`/`uv sync` — that's per-machine, not project state (see `AGENTS.md` §3 for local setup commands).

**Repo scaffolding**
- [x] GitHub repo created and pushed
- [x] Frontend skeleton (`create-next-app`)
- [x] Backend skeleton (FastAPI app structure — `ARCHITECTURE.md` §2)
- [x] shadcn/ui components installed
- [x] shadcn/ui theme tokens applied (`DESIGN.md` §2 — palette, type pairing, spacing scale)
- [x] Frontend lint/format configs committed (ESLint flat config, Prettier)
- [x] Backend lint/format configs committed (ruff)
- [x] `.env.example` templates committed (frontend + backend)
- [x] Initial Supabase migration files written (schema skeleton — `DATABASE.md`)
- [x] CI workflow committed (`.github/workflows/`)
- [x] Auth Portal Shell & Layout audited (Login, Teacher Sidebar, Sign-Out Modal, Rubric Dialog)
- [x] Self-service teacher & parent registration (`/signup`, email verification flow, role immutability, migration `0021_harden_auth_metadata.sql`)

**Cloud provisioning** (`DEPLOYMENT.md` provisioning order-of-operations)
- [x] `writewise-dev` + `writewise-prod` Supabase projects created
- [x] Railway project created (backend root, Nixpacks)
- [x] Railway env vars filled, Railway URL obtained
- [x] Vercel project created (frontend root), Preview/Production env vars set
- [ ] Railway + Supabase-prod access restricted to the two named key-holders
- [ ] Health-ping GitHub Action set up *(not committed to `.github/workflows/`; optional keep-alive)*
- [x] First CNN model artifact uploaded to Storage (`writewise-model.keras`, plus `simplehtr_iam.keras` for HTR)

---

## Phase 1 — Teacher Tooling & Raw CV Pipeline

*Target: live by September (`PRD.md` §5). No CNN-based auto-scoring yet — raw measurements + manual entry only.*

### Teacher Portal

| Item | Status | Blocked Reason | Doc Pointer |
|---|---|---|---|
| Class roster management (add/edit/remove student) | Done | | PRD §7.1, API_SPEC §3.1, DATABASE §5 |
| Class section relational subsystem (`public.section` CRUD, `ManageSectionsDialog`, `/api/sections`) | Done | | ADR 0004, DATABASE §5, API_SPEC §3.2, Migration `0020_class_sections.sql` |
| Parent invitation management & resend flow (`/api/students/{id}/resend-invite`, status tracking, sibling linking) | Done | | API_SPEC §3.1, DATABASE §4.1/§5, Migration `0015_parent_invite_status.sql` |
| Activity creation (freeform target text) | Done | | PRD §7.1, API_SPEC §3.3, DESIGN §6 screens 5–6 |
| Activity lifecycle & management (edit, archive/unarchive, bulk-archive, delete guard, CSV export) | Done | | API_SPEC §3.3, DESIGN §7.13, Migration `0012_activity_archive.sql` |
| Activity detail review workflow (unified student work, counted-attempt context, read recovery, release guidance, keyboard/touch controls) | Done | 2026-11-18 integration retains main's review queue, worksheet history and persistent navigation, with section point-grade inventory, scoped Gradebook links, mobile scored count and score-source labels. Merge checks: Ruff, ESLint, TypeScript and 14 review/selection tests passed. Signed-in browser smoke checks covered the student filters and worksheet round trip at desktop/phone widths. Prior branch QA below predates this merge; point-grade confirmation and notification interactions were not rechecked. Signed-in desktop/mobile read-only QA passed; browser-only point-grade fixtures verified override/zero previews, confirmation layout and read-failure blocking/retry. Actual release writes, unsectioned fallback, changed-revision behavior, mixed-source summaries and older pinned-attempt scenarios were not browser-verified. | docs/DESIGN.md Phase 3 Slice 2 |
| Submission upload (single photo per activity) | Done | | PRD §7.1, API_SPEC §3.4 |
| Submission deletion & attempt management | Done | | API_SPEC §3.4, DESIGN §7.10 |
| Batch submission deletion (multi-select, confirmation dialog, Storage-first cleanup + atomic database delete) | Done | Failure paths covered with controlled SDK HTTP responses; real Storage/cascade integration tests added. Full ephemeral-stack verification of the failure-handling update remains pending. | API_SPEC §3.4, TESTING §5, DESIGN §7.10 |
| Raw CV measurement display | Done | | PRD §7.1/§7.3, CV_PIPELINE §8, DESIGN §7.2 |
| Manual rubric score entry | Done | | PRD §7.1, DATABASE §9, DESIGN §7.9 |
| Interactive pedagogical reference tools (Animated Cursive Stroke Canvas & Unified Rubric Reference Dialog) | Done | | DESIGN §7.11–§7.12, `frontend/components/cursive-stroke-canvas.tsx` |
| Teacher account settings (profile & in-session password update) | Done | | PRD §7.1, DESIGN §6 screen 3, DATABASE §4 |


### CV Pipeline

| Item | Status | Blocked Reason | Doc Pointer |
|---|---|---|---|
| Quality gate (blur/brightness/contrast/resolution) | Done | | CV_PIPELINE §2 |
| Preprocessing (grayscale, denoise, threshold) | Done | | CV_PIPELINE §3 |
| Guide-line detection & deskew | Done | | CV_PIPELINE §4 |
| Line segmentation | Done | | CV_PIPELINE §5.1 |
| Word segmentation | Done | | CV_PIPELINE §5.2 |
| Post-segmentation gate | Done | | CV_PIPELINE §5.3 |
| Feature extraction — slant uniformity | Done | | `docs/CV_PIPELINE.md` §6.1; upgraded to `lsd_stems_shear_v5` (two-tier paired LSD stems + vertical-projection shear fallback, 25%/≥2 words evidence floor, nullable when unsupported). |
| Feature extraction — spacing | Done | | CV_PIPELINE §6.2 |
| Feature extraction — baseline alignment | Done | | CV_PIPELINE §6.3 |
| Feature extraction — size consistency | Done | | CV_PIPELINE §6.4 |
| CNN handoff crop generation | Done | | CV_PIPELINE §7 |
| Output schema persisted to `measurement` | Done | | CV_PIPELINE §8, DATABASE §8 |
| HTR target text verification | Done | | CV_PIPELINE §7b, ADR 0003 (CTC model + Levenshtein in `app/ml/htr.py`) |
| Stroke skeleton tracing & letter zoning | Done | | CV_PIPELINE §10 (`app/cv/tracing.py`) |

---

## Between Phases — Calibration *(offline)*

*Runs in parallel with Phase 1 being live and Phase 2 UI being built against placeholder data (`PRD.md` §5).*

| Item | Status | Blocked Reason | Doc Pointer |
|---|---|---|---|
| Threshold/correlation analysis (Spearman's Rho per criterion) | Done | Executed on N=52 paired pilot dataset (`research/output/correlation_analysis_report.md`) | PRD §5, PRD §11 |
| Calibration dataset export & anonymization (`research/export_dataset.py`) | Done | | ARCHITECTURE §16, SECURITY §6, training/README.md |
| Score maintenance & test seed utilities (`research/backfill_scores.py`, `research/reset_scores.py`) | Done | | AGENTS §6 Rule 11, research/README.md |
| ML Stage 1 — CCC dataset prep (format conversion, split) | Done | | ML_PIPELINE §2 |
| ML Stage 1 — fine-tuning (two-phase) | Done | | ML_PIPELINE §4 |
| ML Stage 1 — evaluation (Accuracy/Precision/Recall/F1) | Done | | ML_PIPELINE §5 |
| HTR model fine-tuning (SimpleHTR on IAM Words) | Done | | Training notebook `training/train_htr.ipynb`; artifact `simplehtr_iam.keras` uploaded to Storage | ML_PIPELINE §9, ADR 0003 |
| ML Stage 2 — regression-head training/calibration | Done | Trained on 611 word crops; best weights restored from epoch 24 (`checkpoints/stage2_calibrated.keras`) | ML_PIPELINE §6 |
| Export combined inference artifact (`.keras`) | Done | Exported `writewise-model.keras` (2.34M params), uploaded to Storage, and synced locally | ML_PIPELINE §7 |

---

## Phase 2 — Calibrated Scoring & Full System

*Built concurrently with Phase 1 against placeholder/manual scores; integrated once calibration completes (`PRD.md` §5).*

### Teacher Portal

| Item | Status | Blocked Reason | Doc Pointer |
|---|---|---|---|
| Calibrated score, qualitative band, diagnostic feedback display | Done | UI complete in `SubmissionDetailDialog` (5-criterion breakdown, band badges, coaching tips, diagnostic overlay); renders manual/placeholder scores until calibration | PRD §7.1, DESIGN §7.4–7.6 |
| Class-wide dashboard (sortable by weakest criterion, class-average trend) | Done | | PRD §7.1/§7.5, DESIGN §7.8 |
| Per-student drill-down trend | Done | | PRD §7.1/§7.5 |

### Parent Portal

| Item | Status | Blocked Reason | Doc Pointer |
|---|---|---|---|
| Parent login & own-child-only view | Done | | PRD §7.2, DATABASE §10 |
| Per-criterion trend chart + composite trend | Done | | PRD §7.2/§7.5, DESIGN §7.7 |
| Latest diagnostic feedback view | Done | | PRD §7.2 |
| Upload submission for teacher-assigned activity | Done | | PRD §7.2, API_SPEC §3.4 |
| Manage take-home submissions (delete un-graded upload to retry) | Done | | PRD §7.2, API_SPEC §3.4 |
| Parent account settings (profile & in-session password update) | Done | | DESIGN §6 screen 3, DATABASE §4 |

### Diagnostic Engine

| Item | Status | Blocked Reason | Doc Pointer |
|---|---|---|---|
| Numeric score → qualitative band conversion | Done | | PRD §7.4 |
| Visual overlay annotation generation | Done | Full backend generator (`app/diagnostic/`) + interactive SVG overlay in Teacher/Parent portals (uses vector stroke tracing; Grad-CAM saliency superseded) | PRD §7.4, DESIGN §7.4, ML_PIPELINE §6.6 |
| Criterion-by-criterion text explanation | Done | | PRD §7.4, DESIGN §8.2 |

### Integration

| Item | Status | Blocked Reason | Doc Pointer |
|---|---|---|---|
| ScoreProvider abstraction (`ManualScoreProvider` & `CalibratedScoreProvider`) | Done | Built in `backend/app/scoring/`, integrated with `create_submission` | ARCHITECTURE §10, ML_PIPELINE §6.5 |
| Activate calibrated scoring; verify manual-score entry UI gating | Done | Stage 2 training (`writewise-model.keras`, 611 crops) and calibrated scoring are active in production (`writewise.tech`, `/api/health` shows `scoring_engine=calibrated`, `model_stub=false`). Teacher manual-score entry UI gating is deployed and historical manual scores are retained for calibration/export and gradebook fallback. | `docs/PRD.md` §5, `docs/DATABASE.md` §9.1 |

---

## Phase 3 — Classroom-Style Activities

**Audit date:** 2026-11-01. **Baseline:** local checkout at `3377875`; no Phase 3 application changes were present in the inspected files. This is a repository audit, not a hosted-database or deployment audit. The calendar date does not establish that the defense has happened or authorize a production rollout.

**Design reference:** [Phase 3 proposal](docs/next_steps/PHASE_3_CLASSROOM_ACTIVITIES.md), especially §2 decisions, §8 slices, and §9 open details. Promoted contracts for implemented slices live in `docs/API_SPEC.md` and `docs/DATABASE.md`; later-slice sketches remain proposals.

**Implementation records:** Slices ①–③, ⑤ and ⑥ are verified by their dated CI and user QA records below. All six slices' application code is merged to remote `main`; Slice ④ email remains Partial with hosted rollout and activation pending. Older checkpoints retain their status at the time and are superseded by the current integration record below.

### Current integration and remaining rollout (2026-11-13)

Read-only GitHub API checks confirmed [email PR #9](https://github.com/ryanestoque/writewise/pull/9), [gradebook PR #7](https://github.com/ryanestoque/writewise/pull/7) and [private-comments PR #8](https://github.com/ryanestoque/writewise/pull/8) are merged. They merged on 2026-11-12 (UTC and Asia/Singapore). The final remote `main` commit is `43117d54714e8d99f3ad8d578cac2fb6c3474949`; its tree matches the reconciled private-comments application head `565701e`.

[Final merged-main CI 43246028765](https://github.com/ryanestoque/writewise/actions/runs/43246028765) completed successfully on that exact commit. The run and job-step results were freshly checked on 2026-11-13: full backend pytest, all eight upgrade proofs, Ruff/ESLint/TypeScript, generated API/database contract comparisons, security advisors, external caller tests and the disabled timer container passed. This closes the previously pending combined-head integration check. It does not add a new real-portal walkthrough or establish a hosted deployment.

Phase 3 remains **5/6 verified**. The remaining Slice ④ work follows [DEPLOYMENT.md's activation sequence](docs/DEPLOYMENT.md#phase-3-slice-4---external-email-timer-activation): verify backend delivery configuration and configure the external timer disabled; review the eligible recipient/queue scope and sender configuration; then perform an authorized hosted timer/inbox smoke before reviewing ongoing activation. Fresh due-soon delivery remains user-skipped and unverified. The hosted dev checkpoint below supersedes the earlier unperformed-retirement gate; backend dispatch remains recorded as off, but Railway variables have not been independently inspected.

**Hosted dev checkpoint (2026-11-13):** The user identified `https://writewise-production-f0be.up.railway.app` as the backend connected to `writewise-dev`. Its `/api/health` returned HTTP 200 with `environment=dev`, and its public OpenAPI schema includes gradebook, comments and the internal email route. The service's name does not establish a production database target. Cached linked-project metadata independently names `writewise-dev`; its project reference matches the backend env's Supabase origin and session-pooler username. A read-only pooler preflight and pinned CLI dry run found exactly one pending migration, `20261112094548_retire_database_email_dispatch.sql`, with no remote-only history. Applied that checked-in migration using CLI 2.115.0 `db push` with `--skip-vault`, without seeds, roles or a reset. Fresh read-only verification found retirement recorded, the old helper/job absent, the deadline job active and no pending migrations. Unrelated job IDs/schedules/active states were unchanged; outbox and notification counts stayed at 11 and 65 respectively. No provider request or email send was performed. External timer provisioning/execution, Railway delivery settings, eligible recipient/queue review and hosted inbox smoke remain unverified.

### Status and evidence rules

- **Not started:** no implementation of the Phase 3 deliverable found in the inspected repository. Existing reusable infrastructure does not make a new feature Partial.
- **Partial:** some required behavior exists; list precisely what remains.
- **Implemented, verification pending:** code and contracts exist, but a required check or manual flow has not passed.
- **Verified:** relevant lint/type checks, backend tests against the ephemeral stack, generated types, documentation, and applicable teacher/parent manual QA have passed with dated evidence. Deployment is tracked separately; Verified does not imply deployed.

Only count a slice in the summary after all its deliverables are Verified. Update evidence with file paths and actual check results; do not infer Done from a plan, a checked design decision, or a migration file alone.

### Existing foundation (reuse, not Phase 3 completion)

| Capability | Repository evidence | Boundary |
|---|---|---|
| Teacher activity create/edit/archive/delete | `backend/app/api/activities.py`; `frontend/lib/hooks/use-activities.ts`; `frontend/components/activities/` | Create/edit payloads contain target text and take-home mode; archive is separate. No targeting, title, instructions, or deadline contract. |
| Sections and roster relationships | `supabase/migrations/0020_class_sections.sql`; `backend/app/api/sections.py`; `frontend/lib/hooks/use-sections.ts` | `student.section_id` is nullable. Sections alone do not assign activities. |
| Parent activity listing and uploads | `frontend/lib/hooks/use-parent-data.ts` (`useTakeHomeActivities`); `backend/app/api/submissions.py`; `supabase/migrations/0009_rls_policies.sql` | Activities are selected by the child's teacher, not by an assignment to that child/section. Parent uploads require take-home mode and roster/parent links. |
| Submission history, scoring, diagnostics, trends | `frontend/lib/hooks/use-submissions.ts`, `use-dashboard.ts`, `use-parent-data.ts`; `backend/app/scoring/provider.py` | No shared active-attempt view, Return state, release gate, or gradebook points. |
| CSV download and account email | `frontend/lib/utils/csv-export.ts`; `backend/app/api/students.py`; teacher/parent settings pages | Roster/activity exports and Auth invitation emails are not the Phase 3 gradebook export or notification email system. |
| Backend integration tests and CI | `backend/tests/api/test_activities.py`, `test_submissions.py`, `test_submissions_parent.py`; `.github/workflows/ci.yml` | Existing tests are reusable patterns; they do not verify new assignment or release policies. `tests/conftest.py` queries Supabase during collection. |

### Slice ① — Assignment and deadlines

**Dependency:** approved Slice ① contract and reproducible ephemeral-stack setup. **Status: Verified.** The user confirmed on 2026-11-02 that Slice 1 is all good, closing the signed-in portal QA requirement. This is user-reported sign-off; the portal walkthrough was not independently observed in this repository audit.

**Initial prerequisite record (2026-11-01, superseded by CI evidence below):** User approved proceeding after the defense milestone. Work is isolated on `feat/phase3-assignment-deadlines` in `.worktrees/phase3-assignment-deadlines`; the original checkout's pending changes were preserved. Supabase CLI 2.115.0 generated `supabase/config.toml`; CI anonymous-key capture and local reset configuration are prepared, with reproduction commands in `docs/TESTING.md` §3.1.1. Startup failed with `LegacyDockerLifecycleInspectError` because Docker/Podman is unavailable. At that point the migration baseline and feature work were pending. The user subsequently approved CI-only verification; current results follow below.

**Setup checks (2026-11-01):** Generated TOML parsed with Python `tomllib`; project ID, migration/seed enablement, and seed file path were checked. The documented PowerShell block passed syntax parsing. CLI 2.115.0 help confirmed `db reset --local` and `stop --no-backup`. `git diff --check` passed. Ruff, ESLint, and `tsc --noEmit --incremental false` passed using the original checkout's installed tools (application source has no changes in this worktree). These checks do not establish database, migration, Auth, Storage, RLS, or feature correctness.

| Deliverable | Status | Evidence / remaining work |
|---|---|---|
| Activity title, instructions, due date, close-after-due | Verified | Migration `20261101132822_phase3_assignments.sql`, `activity_contracts.py`, shared `activity-assignment-fields.tsx`; request models and date conversion smoke checks passed locally. CI migration replay passed; user signed off on Slice 1 portal behavior on 2026-11-02. |
| Section/student assignments and ownership validation | Verified | Assignment table, scoped helper and service-only transactional RPCs; Python validates ownership before writes. Signed-in RLS/rollback tests in `tests/rls/test_activity_assignments.py` passed in CI. |
| Backfill and RLS-scoped reads | Verified | Migration backfills owned sections plus direct targets for uncovered roster children. Parent policy includes assigned in-class metadata; `use-parent-data.ts` scopes targets to the selected child. Synthetic upgrade proof covers null/foreign-section and empty-roster cases and passed in CI. |
| Upload eligibility and deadline enforcement | Verified | `assignment_access.py` checks both-role assignment and parent-only closure after existing authorization and before image work. Real-route/SDK tests against controlled HTTP responses passed, including exact-boundary and denial-before-decode cases. Full backend suite passed in CI. |
| Teacher/parent UI, types, documentation, verification | Verified | Forms, duplicate clearing, assignment-filtered uploads, child-scoped listing and latest-completed work status are implemented. OpenAPI types regenerated locally; database types generated from the migrated CI stack and committed in `116818b`. Contract docs updated. Static review findings on stale targets/invalid prefills fixed; user signed off on Slice 1 portal behavior on 2026-11-02. Full Phase 3 status precedence waits for Slice ②. |

**Implementation evidence (2026-11-01):** User approved CI-only database verification and publishing the feature branch to public `ryanestoque/writewise`. [CI run for `116818b`](https://github.com/ryanestoque/writewise/actions/runs/41313820267) passed migration/reset, the synthetic old-schema upgrade proof (including empty-roster edits), generated types and the full backend suite: **363 passed, 15 dependency deprecation warnings**. Tests include authenticated parent/teacher isolation, denied browser/RPC writes, roster/section changes, atomic rollback and upload regressions. The initial run's test-module naming collision was fixed by packaging `tests/rls/`; it was a test-collection failure rather than a migration failure.

Local Ruff, ESLint and TypeScript checks passed using installed-tool equivalents; 28 database-free contract/SDK transport cases passed (one upstream TestClient warning). The production frontend build passed at `116818b` with dummy localhost settings; the later parent-dialog eligibility guard passed lint/type checking. Manual helper smoke checks passed under America/New_York and UTC, both displaying the same Manila deadline. Static schema/backend and UI reviews found no remaining material issue after fixing stale-target edits and invalid-prefill recovery.

**Verification closeout (2026-11-02):** The user confirmed Slice 1 is all good, providing sign-off for the remaining signed-in portal QA. The earlier computer-use attempt did not yield an independently observed browser pass. The temporary synthetic preview route/server were removed/stopped. Slice 1 was merged into `main` as `30d2a4e`; hosted migration and deployment were not assessed by this repository audit. The final push added parent-dialog eligibility feedback and a CI check requiring generated database types to match the committed contract.


### Slice ② — Return and release

**Dependency:** Slice ①. **Status: Verified.** After receiving the manual QA checklist and pinning instructions, the user reported Slice 2 was all good and explicitly requested closeout on 2026-11-02. This closes the portal QA gate as user-reported sign-off; the walkthrough was not independently observed by the agent.

**Authorization and design (2026-11-02):** User approved the [full return/release design](docs/superpowers/specs/2026-11-02-phase3-return-release-design.md) after confirming that Return keeps work Returned/Missing until a new completed upload or explicit teacher pin. Work is isolated on `feat/phase3-return-release` in `.worktrees/phase3-return-release`. Local Supabase startup confirmed Docker/Podman is absent. Automatic approval review initially rejected publishing to an unapproved destination; the user then explicitly authorized publishing this branch to `https://github.com/ryanestoque/writewise.git` and using its CI stack. No hosted database reset, migration, merge, or deployment was performed.

| Deliverable | Status | Evidence / remaining work |
|---|---|---|
| Returned submission lifecycle and retained rubric history | Verified | Enum migration `20261102112153_phase3_returned_status.sql`, lifecycle migration `20261102112156_phase3_return_release.sql`, typed lifecycle router and transactions. Return preserves scored history; new uploads are drafts. Backend/RLS cases passed in CI; user-reported portal QA signed off on 2026-11-02. |
| Student work, due override, pinning, active-attempt view | Verified | `student_work`, `active_submission`, and `activity_work_state` centralize selection/status. Per-student due, pin/unpin, historical metadata, dashboard/latest/trend consumers implemented. Deadline boundary/override, pin, rollback, section-move and lock-coordinated Return/release tests passed in CI; user-reported portal QA signed off on 2026-11-02. |
| Activity review usability follow-up (2026-11-17) | Locally verified | Shared filtered/sorted student traversal retains its session across worksheet routes; per-student read-only worksheet history includes failed attempts; sharing guidance and mobile insights/filter disclosures implemented. Eleven helper checks, ESLint, TypeScript and installed backend Ruff pass. Desktop/mobile browser QA verified history/focus, disclosures, jump navigation and a simulated sharing-status transition across Next/Previous without application writes. See `docs/DESIGN.md`, activity queue continuity. |
| Draft/released score authorization | Verified | Both score-table parent policies and parent upload response are gated. Existing results backfilled released; changed rubric bands redraft atomically. Direct/embedded/view isolation and synthetic release-upgrade proof passed in CI. |
| Return/release UI and verification | Verified | Teacher Return/single/bulk release/work-settings controls and parent returned/draft/released/history flows implemented. API/database types generated, production build passed, and static review findings fixed. User-reported portal QA signed off on 2026-11-02. |
| Calibration export compatibility | Verified | Authorized exporter retains scored returns and writes return/active flags to measurement and crop CSVs. Analysis/Stage 2 filter invalid return reasons by default with explicit opt-in and legacy CSV support. Builder, actual CSV writer, and real loader tests passed locally and in CI. |

**Implementation evidence (2026-11-02):** [CI run for `d262007`](https://github.com/ryanestoque/writewise/actions/runs/41448467286) passed migration replay, both synthetic upgrade proofs, generated-contract comparison, security-advisor gating, and the full backend suite: **429 passed, 21 dependency warnings**. Coverage includes lock-coordinated Return/release, completion authorization revocation, deterministic ordering, pin cleanup/cross-child denial, incomplete-grade denial, and upload acceptance across the deadline. Security advisors reported no errors and one pre-existing warning: mutable search path on `public.set_updated_at`.

Earlier red runs proved draft-score exposure, missing lifecycle functions, and the processing-across-deadline bug before their fixes; a PL/pgSQL parameter ambiguity was corrected during implementation. The deadline fix captures the trusted server acceptance time before image processing and persists it for closure/lateness. A subsequent test correction explicitly selects the intended child rather than relying on an unordered multi-child result. The migrated CI stack generated database types (artifact `13138445152`), committed in `d1af1ef`; final OpenAPI regeneration produced no drift. Work is published as [draft PR #4](https://github.com/ryanestoque/writewise/pull/4).

Local database-free route/contract/deadline/research checks passed (**88 tests**, one upstream TestClient warning). Backend Ruff, changed research/calibration Ruff, whole-frontend ESLint/TypeScript, and the production build with dummy localhost configuration (`next build --webpack`) passed. An extra broad lint sweep found 75 existing issues in untouched Stage 1/HTR scripts and notebooks; see TESTING.md §13. Read-only code reviews covered API authorization/contracts, migrations, active/released UI, research compatibility, acceptance timestamps, and dialog focus. Material findings were fixed: historical parent work after reassignment, counted-score display after pinning, neutral deletion-conflict recovery, omission of untouched work fields, and actual crop CSV lifecycle columns. No real export or training run was performed.

**Verification closeout (2026-11-02):** The user subsequently reported QA was all good and requested Slice 2 closeout, superseding the earlier pending-QA record. [CI on PR head `7790687`](https://github.com/ryanestoque/writewise/actions/runs/41450044024) passed the full 429-test suite, migrations, both upgrade proofs, generated types and security-advisor error gate. Computer Use had stopped because it could not confidently determine the Windows browser URL; user sign-off does not imply an independently observed agent walkthrough. The temporary preview route/servers were removed/stopped. Local QA in this worktree uses `npm run dev -- --webpack` because its `node_modules` junction points outside Turbopack's inferred root. [PR #4](https://github.com/ryanestoque/writewise/pull/4) is the integration record; hosted migration and deployment are assessed separately. Preserve the worktree for the user's local environment.

### Slice ③ — In-app notifications

**Dependency:** Slices ①–② for assignment, effective due dates, return, release, and active-attempt events. **Status: Verified.** On 2026-11-03, after receiving the local setup and portal test checklist, the user reported the slice was all good. This closes the manual gate as user-reported overall sign-off; it is not an independently observed, itemized browser walkthrough. Hosted migration/deployment and PR integration remain separate.

| Deliverable | Status | Evidence / remaining work |
|---|---|---|
| Notification schema and recipient-only reads | Verified | Five migrations starting `20261103010000`; IDs-only public rows, private durable delivery receipts, recipient-only SELECT RLS, denied browser writes/helpers. Full ephemeral CI passed, including schema/RLS proofs, generated-type drift and the security-advisor error gate. User-reported portal QA sign-off received on 2026-11-03. |
| Event emitters and mark-read API | Verified | Explicit assignment/Return/rejection/release/completion RPC emission and verified-identity single/all-read endpoints; generated OpenAPI types. CI passed rollback for assignment and every lifecycle event, release/retry/pin, cross-parent delivery dedupe, read snapshots and both corrected roster races. User-reported portal QA sign-off received on 2026-11-03. |
| Due-soon/missing scheduler and deduplication | Verified | Private fixed-time sweep and one named 15-minute pg_cron job; exact effective deadline, live roster/assignment, archive and active-attempt predicates. Boundary, concurrent-sweep and completion-lock tests passed in CI. Excused suppression belongs to Slice 5, where that field is introduced. |
| Header bell, deep links, contracts, verification | Verified | Shared teacher/parent bell, 60-second foreground polling, retained keyset pages, read actions, account cleanup and exact child/activity/attempt destinations. Local lint/types/production build, controlled SDK race checks, final CI and all three upgrade proofs passed. Focused reviews found no remaining blocker after fixes. Overall portal QA sign-off received from the user on 2026-11-03. |

**Evidence (2026-11-03):** [Initial red run](https://github.com/ryanestoque/writewise/actions/runs/41486464310): 429 passed, nine new tests failed on absent storage. [Event run](https://github.com/ryanestoque/writewise/actions/runs/41490582078): 463 passed, one intentionally missing release-emitter case failed. [Race run](https://github.com/ryanestoque/writewise/actions/runs/41494149833): 473 passed, two concurrent-roster assignment cases failed; metadata edits now skip fanout and explicit target edits compare against one frozen roster snapshot. Final verification is recorded in the execution plan. Browser inventory exposed no connected browser for this slice's walkthrough; no signed-in portal QA is claimed. Keep the summary at **2/6 verified** until that gate closes.

**Automated closeout (2026-11-03):** [PR CI on `a13098a`](https://github.com/ryanestoque/writewise/actions/runs/41500638054) passed **481 tests**, all three legacy upgrade proofs, Ruff/ESLint/TypeScript, generated API/database comparisons and security advisors. Additional lock-observed cases cover activity-deadline and student-override edits committed before a waiting sweep. A raw-session rollback fixture was corrected to carry transaction-local service JWT claims, and cross-parent fixture teardown now deletes uploads before their Auth account. Both changes were reviewed. Local database-free tests passed 73 cases; production webpack build and controlled SDK/source race checks passed. [Draft PR #6](https://github.com/ryanestoque/writewise/pull/6) remains open for the manual portal gate; no hosted migrations or deployment were performed. The implementation worktree is `.worktrees/phase3-in-app-notifications` on `feat/phase3-notifications-implementation`.

**Verification closeout (2026-11-03):** The user's subsequent overall QA sign-off supersedes the pending manual-gate records above. [Final documentation-head CI on `d578116`](https://github.com/ryanestoque/writewise/actions/runs/41502563699) completed successfully, including the full suite and existing upgrade/contract/advisor gates. Phase 3 is now **3/6 verified**. [PR #6](https://github.com/ryanestoque/writewise/pull/6) is still open/draft and unmerged at this closeout; no merge or deployment is claimed. Preserve the implementation worktree and local env files for further testing.

**Integration follow-up (2026-11-03):** The local checkout's `main` now contains merge commit `c3369cd` for PR #6. This supersedes the earlier unmerged integration note; it does not establish hosted migration or deployment status.

### Slice ④ — Email notifications

**Historical closeout boundary (2026-11-10; pending-only statements superseded by the 2026-11-12 follow-up):** The user asked whether Slice 4 closeout can be deferred while closing Slice 6. Its remaining QA/provisioning/activation can be deferred independently; it remains **Partial**, not Verified. Core uploads, scoring/gradebook, comments and in-app notices do not require active outbound delivery. Keep `EMAIL_DISPATCH_ENABLED=false` until email gates pass, and retain the email migrations/outbox/preferences/helpers because later gradebook SQL references them. Due-soon/Return email delivery remains unavailable or unverified; no live delivery configuration was inspected or changed at this closeout. Review pending outbox eligibility before later activation.

**Dependency:** Slice ③. **Status: Partial — implemented and automated checks passed; guided portal checks confirmed; hosted activation pending.**

**Implementation (2026-11-03):** The approved [email design](docs/superpowers/specs/2026-11-03-phase3-email-notifications-design.md) and [execution record](docs/superpowers/plans/2026-11-03-phase3-email-notifications.md) were implemented inline in `.worktrees/phase3-email-notifications`, branch `feat/phase3-email-notifications`. The user authorized branch pushes for disposable CI because Docker/Podman are absent locally. [CI on c7ccf76](https://github.com/ryanestoque/writewise/actions/runs/41644323667) passed **671 tests**, all four upgrade proofs, synthetic post-commit/rollback callback, fail-closed/owner-provisioned network checks, actual browser-role denials, generated API/database comparisons and security advisors. Local Ruff, ESLint, TypeScript and production webpack build passed; eight controlled preference transport checks passed. Signed-in portal QA remains open because computer-use reported no native pipe or browser surfaces. Phase 3 remains **3/6 verified**. Hosted migrations, owner/support provisioning, sender credentials/tracking review and live email are not established; the verified domain is user-reported. The branch is unmerged and email activation remains off.

| Deliverable | Status | Evidence / remaining work |
|---|---|---|
| Service-only email outbox and preferences | Guided portal checks confirmed; full slice Partial | Parent off/on persistence, event-time opt-out and no replay verified on dev. User subsequently confirmed teacher persistence, both-role keyboard/mobile/failed-save/repeated-save checks, teacher-to-parent switching and symmetric linked-parent independence. See the dated follow-up record for limits. |
| Dispatcher and Resend integration | Partial | Live Return event reached the selected test inbox through real queue RPCs, dispatcher and Resend using a recipient-restricted local QA adapter. Mounted HTTP endpoint and automatic scheduling were not exercised live. |
| External email timer and database retirement | Code CI verified; hosted activation pending | Dependency-free Node 24 caller, minimal Railway container/configuration and migration `20261112094548` retire the old email job/helper on application. Disposable CI passed the boundary, data-preservation upgrade and three mounted-route caller cases. Hosted rollout and timer activation remain unperformed; existing hosted migration history covers only the original six email migrations. |
| Privacy-safe templates and verification | Partial | Direct template/provider smoke and Return inbox receipt confirmed; expired notice skipped with zero attempts. Fresh queued due-soon delivery remains user-skipped. Read-only Resend domain API checks on 2026-11-12 confirmed open_tracking=false and click_tracking=false; no provider setting changed. |

**QA session closeout (2026-11-12):** The user requested closeout after explicitly skipping fresh due-soon delivery. This closes this manual session only; Slice 4 remains **Partial**, Phase 3 remains **3/6 verified**, and normal dispatch stays disabled. The dated [execution record](docs/superpowers/plans/2026-11-03-phase3-email-notifications.md#manual-qa-session-closeout-2026-11-12) supersedes earlier statements that no hosted migration evidence, provider request or inbox delivery existed. Current main was merged into the local QA branch as `e7912aa` to restore its existing Turnstile auth support; email has not been merged into main or deployed by this session. No production operation is claimed.

**Scheduler replacement planning (2026-11-12):** The user approved the [written external-caller design](docs/superpowers/specs/2026-11-12-phase3-email-scheduler-replacement-design.md); its [implementation plan](docs/superpowers/plans/2026-11-12-phase3-email-scheduler-replacement.md) is written. It specifies a dependency-free Node 24 caller, retirement of the old database email job/helper, revised boundary tests and a fifth upgrade proof. This is planning evidence only: no replacement caller, retirement migration, hosted service or activation is implemented by these documents. Slice 4 stays Partial and Phase 3 stays 3/6 verified.

**Implementation checkpoint (2026-11-12):** The external caller is implemented and passes nine local Node tests, including real loopback HTTP and the production 30-second timeout. Focused review found and corrected a post-email upgrade-fixture key mismatch. [The real database red run](https://github.com/ryanestoque/writewise/actions/runs/43192576100) passed 677 tests and failed only the two new retirement assertions. Checkpoint `3f10a02` adds the CLI-generated retirement migration, removes unsupported owner replay/callback fixtures, retains actual browser API/Vault/business boundaries, and adds a fifth data-preservation proof and three caller-to-mounted-route cases. [Migrated CI](https://github.com/ryanestoque/writewise/actions/runs/43195421062) passed on that exact commit: 668 backend tests, nine Node caller tests, all five upgrade proofs, the disabled container, lint/type checks, regenerated public contracts with no drift, and the security-advisor gate. Focused review of the implementation and promoted docs found no unresolved material issue; no hosted migration, timer service, live route activation or new email send is claimed.

**Guided QA and merge-scope follow-up (2026-11-12):** The user confirmed the remaining guided portal checklist; the [dated execution record](docs/superpowers/plans/2026-11-03-phase3-email-notifications.md) names each check and distinguishes user reports from independent observation. Read-only provider API checks confirmed both open and click tracking disabled. After reviewing these results, the user authorized merging PR #9 with dispatch OFF while keeping hosted retirement/backend/timer rollout separate. Fresh due-soon remains skipped; precise separate in-flight timings, screen-reader and unchanged-bell walkthrough evidence are not inferred. This supersedes the earlier draft-only/portal-pending scope. Slice 4 remains Partial, Phase 3 remains 3/6 verified, and actual final CI/merge results belong to the PR integration record.

### Slice ⑤ — Points and gradebook

**Dependency:** Slices ①–② for coursework and Slice ④ for the email eligibility extension. **Status: Verified.**

**Verification closeout (2026-11-09, Asia/Singapore):** Following the teacher/parent QA checklist and discussion of Unexcuse and decimal scoring, the user reported Slice 5 was all good and explicitly requested closeout. This closes the manual acceptance gate as overall user-reported sign-off; no independently observed or itemized real-portal walkthrough is claimed. [Final implementation-head CI 42474197080](https://github.com/ryanestoque/writewise/actions/runs/42474197080), exact head `404474682de1f67dd997915ffb7cd01b219908e4`, completed successfully. Its full backend pytest, five upgrade proofs, frontend/backend lint, TypeScript, actual API/database contract comparisons, network guard and security-advisor gates were confirmed through the GitHub Actions API at closeout. Phase 3 is **4/6 verified**. Slice 4 email manual/operational gates remain pending. The feature branch and worktree are retained; this closeout does not claim a main merge, hosted migration/reset, deployment or live email activation.

**Prior verification:** [CI 42472687939](https://github.com/ryanestoque/writewise/actions/runs/42472687939), code head `8d7e5c9`, passed **870 tests**, all five upgrade proofs, actual API/database generation comparisons and security advisors. The implementation record reports **274 local unit cases**, Ruff, ESLint, TypeScript and a production webpack build passing. Controlled localhost browser checks covered sibling preservation, inactive-account book/dialog suppression, phone overflow, cell keyboard/focus, draft zero and nested work settings. The final UI follow-ups clarified activity release scope and preserved reviewed bulk selections through error/refresh; their previously pending final-head CI and real-portal acceptance gates are superseded by the closeout above.

**Execution start (2026-11-08):** The user approved the [design](docs/superpowers/specs/2026-11-07-phase3-points-gradebook-design.md), requested the [plan](docs/superpowers/plans/2026-11-07-phase3-points-gradebook.md), and selected inline execution. The isolated feature branch locally combines newer main with the unmerged email foundation. The first 61 new pure scoring/contract cases passed after their missing-feature red run. Initial storage/read RLS tests and the CI trigger are prepared, but no schema is implemented or verified. Local Docker/Podman is unavailable; publishing this branch for disposable CI requires separate authorization. Slice 4 manual QA remains pending and Phase 3 remains **3/6 verified**.

| Deliverable | Status | Evidence / remaining work |
|---|---|---|
| Optional activity points, overrides, excused/Assign 0 | Verified | Atomic guards, draft zero, publication/recovery, lifecycle races, deletion and reminder eligibility passed the disposable stack. Overall user-reported manual acceptance signed off on 2026-11-09. |
| Provider-owned points and overall percentage | Verified | Recorded values/manual midpoints and shared cutoffs are retained. ScoreProvider owns Decimal arithmetic; shared assembly excludes hidden parent drafts and excused work. |
| Teacher section grid and parent child row | Verified | Grid, existing work controls, archived filtering, released-only Grades and points-only destinations passed controlled browser checks and overall user-reported manual acceptance on 2026-11-09. |
| FastAPI CSV export and verification | Verified | Caller-JWT/RLS JSON/CSV share one assembler; real-JWT family denial and a 1,092-cell request passed CI. Overall user-reported manual acceptance signed off on 2026-11-09; no itemized CSV walkthrough is claimed. |

**Historical execution evidence:** The user authorized feature-branch CI pushes and subsequent checkpoints. [Mutation checkpoint 42451508183](https://github.com/ryanestoque/writewise/actions/runs/42451508183) passed **828 tests**, existing upgrade proofs and advisors; its exact generated database artifact was paired into schema commit `d6b26c5`. [Lifecycle red checkpoint 42452183751](https://github.com/ryanestoque/writewise/actions/runs/42452183751) passed **838 tests** and reproduced missing publication/reminder work. Later green runs and the closeout above supersede these intermediate pending-gate records. See the [execution record](docs/superpowers/plans/2026-11-07-phase3-points-gradebook.md) for exact heads. Slice 4 manual QA remains pending; Phase 3 is **4/6 verified**. No main merge, hosted migration/reset, deployment or live email is claimed.

**Main reconciliation (2026-11-12):** PR #9 email code is merged to main. This branch incorporates resolved Slice 5 `ce64ac8` and current main while preserving verified per-submission comment behavior. The combined workflow retains all eight upgrade proofs, caller/container checks, legacy-conversation cutover rejection and service-only boundaries; obsolete owner replay/callback stay removed. Retirement snapshots start at final pre-retirement comment migration `20261110123214`, isolating that retirement from earlier schema changes. Historical migrations and generated public contracts are not hand-edited. Prior Slice 5/6 QA sign-offs remain evidence for their tested versions; combined-head CI is required before PR integration. Phase 3 remains 5/6 verified and email remains Partial/off. The historical advice to retain all email helpers does not restore the obsolete HTTP helper removed by the new retirement migration.

### Slice ⑥ — Private comments

**Dependency:** Slices ②–③; gradebook unread dot also needs Slice ⑤. **Status: Verified.**

**Verification closeout (2026-11-10):** After receiving the rollout and teacher/parent QA instructions, the user reported that everything was good and explicitly requested closeout on 2026-11-10 (Asia/Singapore). This closes the manual portal acceptance gate as **overall user-reported sign-off**; no independently observed or itemized teacher/two-parent/two-sibling walkthrough is claimed. [Current-head CI 42830142069](https://github.com/ryanestoque/writewise/actions/runs/42830142069), exact head `786210308420facd18fbacbb519bf6c05ca3bb60`, completed successfully: **1,038 tests**, all seven upgrade proofs, Ruff/ESLint/TypeScript, generated API/database comparisons, network guard and security advisors. This was rechecked through the GitHub Actions API at closeout; application/schema/test/workflow sources are unchanged from the previously verified application head `2eb8b7d`. Phase 3 is now **5/6 verified**. Slice 4 email remains Partial with its manual/operational gates open. The feature branch/worktree and local environment files are retained. The user supplied the zero/zero legacy-data result during rollout preparation; hosted migration history, production deployment and live email activation were not independently inspected or performed by the agent. Closeout does not authorize a main merge or deployment.

| Current deliverable | Status | Evidence |
|---|---|---|
| Separate submission threads and participant privacy | Verified | Exact-source storage/RLS/API, no-before-upload behavior, independent lifecycle/Return context and privacy regressions passed CI; overall user QA accepted. |
| Posting, author deletion and per-source locking | Verified | Atomic fanout, actual membership checks, observed first-post/lock and deletion races, rollback and grade isolation passed CI. |
| Source unread alerts, history, destinations and deletion cleanup | Verified | Version-aware single/all-read, peer-source isolation, both-portal targets, cache cancellation and late-history red/green checks passed; overall user QA accepted. |
| Teacher/parent UI and generated contracts | Verified | Production build, controlled browser/SDK/cache checks, exact generated API/database comparisons and overall user portal sign-off. |

**Submission redesign execution checkpoint (2026-11-10, before user sign-off; superseded above):** Inline implementation now provides separate threads per actual upload, independent lock/version/unread/Return, explicit upload picker, exact-source portal/bell destinations and authorized source deletion with thread/cache cleanup. Three forward migrations fail closed on any old comment/comment notice. Existing deletion permissions are preserved. The user confirmed only test/no conversations; hosted cleanup/reset remains unauthorized. Actual generated API/DB contracts are paired. Focused CI passed 90 then 95 cases; actual-source SDK/cache/browser checks and production build passed. A delayed-history deletion race was reproduced in the real hook and fixed. Final regression is green: [CI 42827341087](https://github.com/ryanestoque/writewise/actions/runs/42827341087) on exact application source `2eb8b7dee85c02912162eacb0c1ecce1449b4486` passed **1,038 tests**, all seven upgrade proofs, Ruff/ESLint/TypeScript, actual API/database drift checks, network guard and security advisors. Signed-in user portal acceptance remains open. See [approved design](docs/superpowers/specs/2026-11-10-submission-private-comments-design.md) and [execution record](docs/superpowers/plans/2026-11-10-submission-private-comments.md). Phase 3 remains **4/6 verified** and email gates remain separate.

**Historical activity-thread implementation/evidence below is superseded for the redesign.**



**Approved planning (2026-11-09):** After approving [the private-comments design](docs/superpowers/specs/2026-11-09-phase3-private-comments-design.md), the user explicitly requested the [implementation plan](docs/superpowers/plans/2026-11-09-phase3-private-comments.md). It covers readable history after unassignment, read-only archived activities, author deletion while posting is disabled, comment-only historical discovery, Return ordering, version-checked unread acknowledgment and a lock mutation that preserves grade publication. The ten-task plan defines exact shared interfaces and verification gates; all execution boxes remain unchecked. Planning is isolated on `docs/phase3-private-comments`, based on gradebook closeout `cb23d5c`; no Slice 6 application code or migration has changed. Phase 3 remains **4/6 verified** and Slice 4 retains its pending manual/operational gates.

**Execution checkpoint (2026-11-09):** The user selected inline execution and authorized feature-branch CI checkpoints. Work proceeds in the retained private-comments worktree on `feat/phase3-private-comments`. Initial storage/RLS tests and the CI trigger are published at `ca8e158`; no database red/green result is claimed yet. Independently, strict models, actual relationship prechecks, fixed privacy-safe failures, write routes and version-aware notification reads passed **338 database-free unit cases**, including 40 new contract and 24 mounted-route cases, after their missing-feature red runs. Actual OpenAPI types were regenerated. No comment migration, SQL transaction, real-JWT API proof or portal UI is delivered at this checkpoint; no execution task is complete. Phase 3 remains **4/6 verified**, with Slice 4's gates separate.

| Deliverable | Status | Evidence / remaining work |
|---|---|---|
| Student-work thread, participants, text-only comments | Implemented | Storage/RLS, current links, retained history, strict text, caller-scoped feed, pagination/generic labels and upgrade preservation passed final application-head CI. |
| Transactional posting, author deletion, thread locking | Implemented | Real SQL transactions, scrubbing, both-role locks, atomic fanout failures, grade preservation, real-JWT API and observed revocation/recipient/post locks pass. |
| Coalesced unread notifications and return timeline | Implemented | Coalescing, own-post exclusion, Return chronology, guarded single-read in both observed lock orders and all-read snapshot races pass. |
| Teacher/parent panels and privacy verification | Implemented; user QA pending | Shared panel/history, work tab/dots, parent activity actions and deep links are delivered. Controlled browser/data/render checks, CSV/log sentinel, lint/types and production build pass. User acceptance in the real portals remains open. |

**Earlier read/write checkpoint:** [CI 42621732528](https://github.com/ryanestoque/writewise/actions/runs/42621732528) finished **1000 passed, 3 expected receipt failures**, after all five existing upgrade proofs. Later receipt and full-head evidence below supersedes its pending gates. Exact-source actual database artifacts are paired in schema commits; OpenAPI types are generated from the real app.

**Earlier combined candidate:** [CI 42624126430](https://github.com/ryanestoque/writewise/actions/runs/42624126430) passed **1007 tests, all six upgrade proofs and advisor/network/API gates**. Its expected provisional database drift was paired from exact-source artifact `13677294098`. Independent localhost browser checks caught and verified fixes for Strict Mode cancellation, long-text composer overflow and stale bodies after a denied read.

**Final application-head verification:** [CI 42627290823](https://github.com/ryanestoque/writewise/actions/runs/42627290823), exact paired head `ec580782fb454884e58e55bf2776c27feef8b301`, completed **successfully: 1011 tests**, all six legacy upgrade proofs, Ruff/ESLint/TypeScript, API/database drift checks, network guard and security advisors. The real CSV/log sentinel, both observed single-read/post orders and recipient unlink race pass. Production webpack build and controlled browser checks pass; temporary fixtures/processes are removed and dependencies are unchanged. This documentation closeout changes no application/schema/test source. Focused user portal QA remains open, so Slice 6 is **not Verified** and Phase 3 remains **4/6 verified**. Slice 4's gates, main integration, hosted migrations/deployment and email activation remain separate. The feature branch/worktree are retained.

### Findings to resolve before the affected slice

These are audit findings and planning recommendations, not silent amendments to the agreed design.

| ID | Slice | Finding | Recommended resolution / acceptance evidence |
|---|---|---|---|
| A1 | ① | Q18 says parents see no change, while §4.7 adds in-class activity visibility. | Preserve every previously visible take-home activity; explicitly document in-class metadata visibility as an intentional expansion. Keep parent upload limited to take-home work. Verify both roles and modes. |
| A2 | ① | Section-only backfill misses roster students with null or mismatched `section_id`. | Backfill all owned sections plus direct student targets for existing roster students not covered by those sections. Compare pre/post-upgrade take-home visibility sets using synthetic legacy fixtures. |
| A3 | ① | Parent RLS returns activities for any linked child; the existing selected-child hook filters only by teacher. | Filter assignment targets for the selected child before fetching activities. Test siblings in different sections under the same teacher. |
| A4 | ①–② | Slice ① promises status chips, but effective due overrides and the active-attempt view arrive in ②. | In ① derive only Assigned/Missing and a Late badge from the latest completed attempt and activity due date; retain processing/rejection feedback separately. In ② switch consumers to the shared view and full precedence table. |
| A5 | ① | Activity/target mutations use separate REST operations unless explicitly made transactional. | Add service-only database RPCs for create/update plus target replacement, with application authorization before every write and DB ownership validation in the transaction. Failure must preserve the previous activity and assignments. |
| A6 | ① | `supabase/config.toml` is absent although CI invokes `supabase start`; tests query a DB during collection. | Establish checked-in local configuration and seed prerequisites as part of Slice ① verification setup. Never point test resets at hosted dev/prod or interpret service-role API tests as RLS proof. |
| A7 | ⑤ | Q-A originally left manual-score-to-points scaling open. | Resolved 2026-11-07: existing recorded composites for both sources, unchanged manual midpoint values and shared portal cutoffs. Conversion stays behind ScoreProvider. |
| A8 | ⑥ | §4.8 originally ordered merged thread entries by `created_at`, but a Return occurs after upload. | Resolved in the approved 2026-11-09 design and implementation plan: Return entries use `returned_at`, comments use `created_at`, with deterministic kind/ID tie-breaking. Application work remains unstarted. |

The proposal's Q-B–Q-F remain slice-specific decisions; carry them into the relevant plan rather than treating their recommended defaults as implemented behavior. Its post-defense scheduling statement remains a product constraint until explicitly revisited.

### Audit and verification record

- Inspected all 21 versioned migration files through `0021_harden_auth_metadata.sql`, activity/submission API paths, portal read hooks and forms, scoring/export boundaries, existing test modules, CI, and generated-type locations.
- A repository search across backend source/tests, frontend source/types, migrations, research, and workflows found none of the proposed `activity_assignment`, `student_work`, `active_submission`, `private_comment`, `email_outbox`, deadline, release, points, or dispatcher identifiers. This supports Not started in this checkout; it does not prove hosted environments match the repo.
- Generated files live at `frontend/types/database.ts` and `frontend/types/api.ts`; the setup examples naming `frontend/src/types/` do not match this checkout. Use the real paths in the Slice ① plan.
- Phase 0–2 summary arithmetic was reconciled with existing rows. No historical Done claim was upgraded to fresh verification. Calibration activation and cloud/artifact checklist inconsistencies still need owner/runtime evidence.
- At audit baseline `3377875`, Phase 3 features and their integration/RLS/portal QA did not exist. Slice 1 is verified by user sign-off; Slice 2 implementation and remaining verification are recorded above. Slices ③–⑥ remain unimplemented.
- Documentation-change checks on 2026-11-01: Ruff, ESLint, and TypeScript type checking passed using `.venv/Scripts/ruff.exe check .` from `backend/` and `node node_modules/eslint/bin/eslint.js .` / `node node_modules/typescript/bin/tsc --noEmit --incremental false` from `frontend/`. These are equivalent installed-tool fallbacks: the `uv run` wrapper hit an inaccessible cache and PowerShell blocked `npx.ps1`. No execution-policy or global configuration changes were needed. These checks do not verify Phase 3 functionality.

---

## Phase 4 — Student Avatars, Growth Badges & Production Polish (Nov–Dec 2026)

Implemented and merged to `main` ahead of and through the completed December 2026 final defense.

| Item | Status | Notes / Evidence | Doc Pointer |
|---|---|---|---|
| Public legal pages (`/privacy`, `/terms`) | Done | Server-rendered RA 10173 Privacy Policy & Terms of Service linked from landing, signup, portal footers, teacher sidebar, and assistive notices. | `docs/LEGAL_PAGES.md` |
| Auth hardening & Cloudflare Turnstile | Done | `ResponsiveTurnstile` active on `/login`, `/signup`, and `/reset-password`; self-service signup streamlined with School/Institution field and legal links. | `docs/SECURITY.md` §3, `docs/DESIGN.md` §8.4 |
| Nullable spacing score & 3-core-criteria composite | Done | Migrations `20261125000000` & `20261125224040`; single-word submissions yield `spacing_score = null` (`N/A` in UI and overlay) and average remaining 3–5 non-null criteria. | `docs/DATABASE.md` §§8–9, `docs/CALIBRATION_SCORING_GUIDE.md` §5 |
| Strict shadcn / Base UI & Base UI Toast migration | Done | Teacher & Parent portals standardized on `base-luma` / `@base-ui/react` primitives; app-wide toasts migrated from `sonner` to `@base-ui/react/toast`; full-width fluid canvas across routes. | `DESIGN.md`, `AGENTS.md` §4 |
| Student avatars (`GET /api/avatars`, `PATCH /api/students/{id}/avatar`) | Done | Migration `20261128164739`; 16 stationery SVG avatars + `"auto"`, `update_linked_student_avatar` RPC, `AvatarPickerPopover`, API & RLS tests (`test_avatars.py`, `test_student_avatars.py`). | `docs/API_SPEC.md` §3.1, `docs/DATABASE.md` §5 |
| Growth badges (10 badges, 5 avatar border tiers, `badge_earned` notice) | Done | Migrations `20261201105709`–`20261201160341`; `public.student_badge`, `badge_type` 10-value enum, `BadgeSection`/`BadgePopover`/`BadgeCelebration` accordion, RLS & rule tests (`test_growth_badge_*.py`). | `docs/DATABASE.md` §19, `docs/DESIGN.md` |
| Dynamic measurement-aware Writing Tips engine | Done | Deterministic synthesis engine (`frontend/lib/utils/writing-tips.ts`, 13 unit tests) wired into teacher submission detail, student drill-down drawer, parent worksheet view, and take-home focus. | `docs/DESIGN.md` §8.2 |
| CV segmentation, slant v5, & spurious-zero scoring hardening | Done | Faint blue ruling recovery & occluded row interpolation, bimodal log-space gap thresholding, target-aware bidirectional word reconciliation + optional HTR tie-breaker, CTC letter zoning, `lsd_stems_shear_v5` slant detector, ligature-preserving baseline, scale normalization, and C1 hyperbolic tail (`MIN_CV_CRITERION_SCORE = 5.0`). | `docs/CV_PIPELINE.md`, `docs/CALIBRATION_SCORING_GUIDE.md` |
| Expert-validated 5×4 rubric descriptors & Slant Uniformity standardization | Done | Criterion 4 standardized to `Slant Uniformity`; letter formation diagnostic cutoffs aligned to `25/50/75`; 5×4 analytic descriptors surfaced in teacher `Scoring Rubric` dialog (`RUBRIC_DESCRIPTORS`). | `docs/DESIGN.md` §7.11, `DESIGN.md` |
| Interactive Cursive Guide — custom Word Preview | Done | SVG `CursiveStrokeCanvas` alphabet tab (`Upper`/`Lower`, zone filters) + `Word Preview` tab (`CursiveTextPreview`, single-line 3-rule sheet, up to 120 chars). | `docs/DESIGN.md` §7.12 |

### Final Defense Milestone (December 2026)

- **Status:** Final capstone defense completed and defended.
- **Verified research outputs:** Stage 1 CNN evaluation (`79.96%` untouched CCC test accuracy, Epoch 48 `86.11%` clean val accuracy), Stage 2 calibration (`611` crops, in-sample static crop $\rho = 0.8595$, $\text{MAE} = 12.90$), and end-to-end pilot correlation analysis (`N = 52`, Spacing $\rho = +0.4136, p = 0.0023$; Letter Formation $\rho = +0.2931, p = 0.0349$; `88.5%` / `84.6%` within-one-band agreement) are archived in `research/output/` and `docs/research/results-and-discussion-flow/`.
- **Ongoing work:** Continuous UI/UX and CV polishes; optional hosted activation of Phase 3 Slice ④ outbound email timer (`ops/email-dispatch/`) when desired.
