# WriteWise — TESTING.md

**Software Testing Strategy — Build & Verification Guide**

- **Document type:** Internal engineering verification guide (companion to `PRD.md`, `ARCHITECTURE.md`, `DESIGN.md`, `CV_PIPELINE.md`, `ML_PIPELINE.md`, `DATABASE.md`, `API_SPEC.md`, `TECH_STACK.md`, `SECURITY.md`, `DEPLOYMENT.md`)
- **Scope:** the single source of truth for how this system's *code* is verified — unit tests, integration tests, RLS/security tests, migration upgrade proofs, contract drift checks, external email caller tests, and manual QA.
- **Explicitly out of scope:** offline statistical/research validation (Spearman's Rho correlation against teacher scores, CNN Stage 1 CCC metrics), which live in `PRD.md` §11, `ML_PIPELINE.md` §5, and `CALIBRATION_SCORING_GUIDE.md` §7.
- **Status:** Production (Post-Defense, December 2026)

---

## 1. Testing Philosophy & Scope Boundary

**Targeted, not exhaustive.** Testing effort is concentrated on the parts of the system whose *correctness* the thesis's own statistics depend on — the OpenCV feature-extraction math and the scoring layer, where a silent bug (e.g. a slant-angle formula off by a systematic factor) wouldn't just break a feature, it would quietly invalidate the Spearman's Rho correlation study and the CNN accuracy/precision/recall/F1 figures the defense depends on. This isn't a new principle — it's ARCHITECTURE.md §13's original framing, carried forward here as the organizing idea for the whole document.

**Two different questions, two different owners.** "Does the code behave correctly" (this document) and "is the system's judgment accurate against real teachers" (PRD.md §5, ML_PIPELINE.md §5) sound similar but need different evidence: the first is answered by deterministic, ground-truth-asserting tests that can run today, against synthetic data, in CI, on every PR. The second can only be answered offline, later, against real Phase 1 submissions and real teacher scores — it's inherently a statistics question, not a software-correctness one. Collapsing them into one document would blur exactly the distinction a thesis panel is most likely to probe. This document stays in the first lane.

> **Why this matters enough to say explicitly:** CV_PIPELINE.md §11 and ML_PIPELINE.md §10 both already drew this line correctly (synthetic-ground-truth unit tests vs. offline real-data evaluation) — but neither said so as a stated scope rule, just as a fact about their own document. Stating it once, here, means a future contributor doesn't accidentally try to make this document "prove the model is good," which is a different, offline, PRD-owned deliverable.

---

## 2. Testing Overview

| Test type | Verifies | Environment | Trigger | Detail |
|---|---|---|---|---|
| CV unit tests | OpenCV feature-extraction functions (`app/cv/`) | Local / CI, synthetic images, no DB | Every PR | §4.1 |
| ML unit tests (Stage 2 plumbing) | Inference wrapper shape/plumbing (`app/ml/inference.py`) | Local / CI, no DB, no real model | Every PR | §4.2 |
| ML Stage 1 evaluation | CNN classifier accuracy/precision/recall/F1 | Offline (Colab, CCC test split) | Once, after fine-tuning | **Out of scope** — see ML_PIPELINE.md §5 |
| Scoring layer unit tests | `ManualScoreProvider` / `CalibratedScoreProvider` | Local / CI, no DB | Every PR | §4.3 |
| Integration tests | Full submission pipeline: upload → gates → CV → CNN → score → response | CI, ephemeral local Supabase stack, mocked CNN | Every PR | §5 |
| Security tests (automated) | Negative-auth paths (cross-role, cross-family access) | CI, ephemeral local Supabase stack | Every PR | §6.1 |
| Security tests (manual) | RLS-gated direct-read paths FastAPI never touches | Manual, against dev data | Pre-defense | §6.2 |
| Manual QA checklist | Every DESIGN.md §6 screen against its spec | Manual, dev/preview deploy | Pre-launch & pre-defense | §7 |
| Dependency audit | Known CVEs in current dependencies | Manual (`pip-audit`, `npm audit`) | Pre-launch & pre-defense | §8, §9 |
| Backup/restore test | Weekly backup script actually restores | Manual, against realistic data | Pre-launch | §8 |
| Spearman's Rho / diagnostic correlation | System scores vs. teacher scores | Offline, real Phase 1 data | "Between Phases" (PRD §5) | **Out of scope** — see PRD.md §5, ARCHITECTURE.md §16 |

---

## 3. Test Environment & CI Mechanics

### 3.1 Backend Test Environment — Ephemeral Local Supabase Stack

Integration and security tests need a real Postgres + Auth + Storage to run against — but not the shared `writewise-dev` project. Running CI against the same hosted dev project every teammate also does manual testing against risks two failure modes: CI runs colliding with a teammate's manual click-through session, and test-inserted rows accumulating in a project meant to stay a clean sandbox.

**Decision:** every CI run spins up its own disposable Postgres/Auth/Storage stack via the Supabase CLI (`supabase start`), applies `supabase/migrations/*.sql` (the same migration files DATABASE.md treats as the schema's source of truth — no second schema definition to maintain), runs the full pytest suite against it, then tears it down. Nothing persists between runs.

> **Why not the shared `writewise-dev` project, and why not a fourth environment either:** ARCHITECTURE.md §3 is explicit that there is no third staging environment. The disposable local/CI stack is not another hosted project. Everyday development still uses hosted dev without Docker; running integration tests locally requires a Docker-compatible runtime, as required by AGENTS.md §5 for API, scoring, or migration changes.

### CI-only database verification exception (Slice 1)

On 2026-11-01 the user approved continuing without local Docker and using GitHub Actions for the disposable Supabase checks instead of AGENTS.md §5's local run. The suite, real authenticated RLS checks and migration-upgrade proof remain required; only their location changes. Local lint/type checking and database-free contract/HTTP-transport checks still run. Do not use hosted dev for destructive test resets or claim Verified until the CI checks and portal QA pass.

CI replays migrations through 0021, prepares synthetic legacy visibility fixtures, applies the new migration, checks visibility preservation (including sectionless/foreign-section and empty-roster cases), resets again, regenerates database types and uploads them as an artifact, then runs the full suite. Commit the resulting database contract to this same feature branch/PR. The full-suite conftest refuses hosted or implicit .env URLs before importing application clients.

Run the database-free checks from backend with explicit dummy local Supabase variables and ENVIRONMENT=test using `uv run pytest --confcutdir=tests/unit tests/unit`. These tests exercise request models and real routes/SDK against controlled HTTP responses. They do not establish Postgres constraints, RLS or rollback.

### 3.1.1 Reproduce CI locally (PowerShell)

Install and start Docker Desktop (or another Docker-compatible runtime), install backend dependencies with `uv sync`, and use Supabase CLI **2.115.0**, matching `.github/workflows/ci.yml`. The checked-in `supabase/config.toml` was generated with that CLI. Its `writewise-test` project ID names local containers only; it does not link a hosted project. `db.seed` loads `supabase/seed.sql`, which supplies the synthetic teacher and parent currently required during test collection.

Run the following from the repository root in a **fresh PowerShell window**, then close that window afterward to discard its test-only environment. The commands obtain credentials from the local stack rather than the development `.env`. Run them in the same checkout as the migrations being tested. On Windows, `npx.cmd --yes supabase@2.115.0` also works when no standalone CLI is installed.

```powershell
# When using npx, replace each `supabase` below with:
# npx.cmd --yes supabase@2.115.0
try {
    supabase start
    if ($LASTEXITCODE -ne 0) { throw 'Local Supabase startup failed' }

    $localStackJson = supabase status -o json
    if ($LASTEXITCODE -ne 0) { throw 'Cannot read local Supabase status' }
    $localStack = $localStackJson | ConvertFrom-Json
    $localApi = [uri]$localStack.API_URL
    $localDb = [uri]$localStack.DB_URL
    if ($localApi.Host -notin @('localhost', '127.0.0.1', '::1') -or
        $localDb.Host -notin @('localhost', '127.0.0.1', '::1')) {
        throw 'Tests require localhost Supabase URLs'
    }
    foreach ($key in @('SERVICE_ROLE_KEY', 'ANON_KEY', 'JWT_SECRET')) {
        if ([string]::IsNullOrWhiteSpace($localStack.$key)) {
            throw "Local Supabase status is missing $key"
        }
    }

    $env:SUPABASE_URL = $localStack.API_URL
    $env:SUPABASE_DB_URL = $localStack.DB_URL
    $env:SUPABASE_SERVICE_ROLE_KEY = $localStack.SERVICE_ROLE_KEY
    $env:SUPABASE_ANON_KEY = $localStack.ANON_KEY
    $env:SUPABASE_JWT_SECRET = $localStack.JWT_SECRET
    $env:ENVIRONMENT = 'test'
    $env:SCORING_ENGINE = 'manual'
    $env:MODEL_ARTIFACT_PATH = 'test/model.keras'
    $env:HTR_MODEL_ARTIFACT_PATH = ''
    $env:CORS_ALLOWED_ORIGINS = 'http://localhost:3000'

    # --local is explicit: never use --linked or --db-url here.
    supabase db reset --local
    if ($LASTEXITCODE -ne 0) { throw 'Local migration/seed reset failed' }

    Push-Location backend
    try {
        uv run pytest
        if ($LASTEXITCODE -ne 0) { throw 'Backend tests failed' }
    } finally {
        Pop-Location
    }
} finally {
    supabase stop --no-backup
}
```

For the pre-Slice-1 baseline, replace `uv run pytest` with `uv run pytest tests/api/test_activities.py tests/api/test_submissions_parent.py`. Do not print the captured status JSON or put its credentials in committed files. Anonymous-key clients are needed for forthcoming authenticated RLS tests; service-role API tests alone do not verify RLS.

**Setup verification, 2026-11-01:** CLI initialization succeeded with 2.115.0. Startup stopped with `LegacyDockerLifecycleInspectError` because neither Docker nor Podman was installed. Migrations, seeding, and the baseline/full suites remain unverified; configuration presence is not proof those checks pass.

### 3.2 CNN Mocking in Tests

`ML_PIPELINE.md` §8 has the deployed container **fail startup entirely** if a configured model artifact can't load. In tests (`ENVIRONMENT=test`), `app.ml.inference.run_letter_formation_inference` runs in deterministic stub mode — returning a fixed, in-range score per word crop with no real forward pass or `.keras` download required.

**HTR model mocking** follows the same pattern: `app.ml.htr` activates stub mode automatically in `ENVIRONMENT=test` or whenever `HTR_MODEL_ARTIFACT_PATH` is empty/unset (or fails to load).

> **Why mock rather than require real models in CI:** keeps CI fast, deterministic, and independent of external Storage downloads while testing pipeline wiring end-to-end. Real `.keras` artifacts (`writewise-model.keras`, `simplehtr_iam.keras`) are verified offline (`training/`, `research/output/model_verification/`) and at container startup on Railway.

### 3.3 CI Job Steps

Actual steps executed by `.github/workflows/ci.yml` on every PR and push to `main`:

1. **Email timer unit & container check:** `node --test ops/email-dispatch/dispatch.test.mjs` (9 tests) + `docker build` & `docker run --rm` verifying default disabled mode.
2. **Frontend static checks:** `npm ci`, `npm run lint` (ESLint), `npx tsc --noEmit`.
3. **Backend lint:** `uv sync`, `uv run ruff check .`.
4. **Ephemeral Supabase stack:** `supabase start` (CLI `2.115.0`) + `supabase db reset --local`.
5. **8 legacy migration upgrade proofs:** `assignment`, `release`, `notification`, `email`, `gradebook`, `comment`, `submission_comment` (+ legacy-data cutover rejection), and `email_scheduler` retirement (`backend/tests/migrations/`).
6. **Generated contract drift checks:** regenerates `frontend/types/api.ts` (`openapi-typescript@7.13.0`) and `frontend/types/database.ts` (`supabase gen types`) and enforces `git diff --exit-code`.
7. **Full backend suite:** `uv run pytest` with `ENVIRONMENT=test` (87 `test_*.py` files / 837 `def test_` functions expanding to >1,050 collected test cases across API, RLS, CV, ML, scoring, diagnostic, core, and unit suites).
8. **Security advisors gate:** `supabase db advisors --local --type security --level warn --fail-on error`.
9. **Teardown:** `supabase stop --no-backup`.

*(Note: Frontend utility logic also has 3 Node `node:test` files — 30 tests under `frontend/lib/utils/`: `activity-review.test.mjs`, `attempt-selection.test.mjs`, and `writing-tips.test.mjs` — runnable locally via `node --test frontend/lib/utils/*.test.mjs`; training notebook regression suites live in `training/tests/` with 25 tests.)*

---

## 4. Backend Unit Tests

**No numeric coverage target.** A line-coverage percentage measures code *executed*, not correctness *verified* — it's possible to hit high coverage on a feature-extraction function while never actually asserting its math is right. Instead, coverage is tracked as a **named checklist**: every function listed below needs at least one test that asserts a known ground-truth result, not just that the function runs without error.

### 4.1 CV Feature-Extraction Tests (`backend/app/cv/`)

Per CV_PIPELINE.md §11: unit tests use **synthetic, programmatically-generated images with known ground truth** — not real handwriting samples, which don't exist yet and are inherently messy even once they do.

Synthetic images are generated **at test-run time**, not committed as fixture files — a shared helper module (`backend/tests/synthetic.py`, see §10) holds the generator functions (`draw_line_at_angle()`, `draw_guide_lines()`, `draw_shapes_at_distance()`, etc.), and each test calls them directly so the ground truth is visible right next to the assertion, not in a separate file a reader has to cross-reference.

| Module | Function(s) | Ground-truth test |
|---|---|---|
| `quality_gate.py` | blur / brightness / contrast / resolution checks | Synthetic images crossing each threshold in both directions — asserts pass/reject matches CV_PIPELINE §2's table |
| `preprocessing.py` | grayscale, denoise, Otsu threshold | Known input → expected pixel-level output shape/range |
| `guide_lines.py` | baseline/midline/topline detection | Guide lines drawn at known y-positions → detected within tolerance |
| `segmentation.py` | line segmentation, word segmentation, post-segmentation gate | Known word/line layout → correct count and boundaries; word-count mismatch → correct rejection |
| `features/slant.py` | `compute_slant()` | Line drawn at a precise angle → returned angle within tolerance |
| `features/spacing.py` | word/letter gap classification | Shapes a known pixel distance apart → returned spacing matches |
| `features/baseline.py` | baseline deviation ratio | Known ink-to-baseline distance → expected ratio |
| `features/size.py` | size-consistency ratio | Known ink height vs. known baseline-to-midline distance → expected ratio |

### 4.2 ML Stage 2 Plumbing Tests (`backend/app/ml/`)

Per ML_PIPELINE.md §10: Stage 2 has no equivalent ground truth the way CV_PIPELINE faked known angles — "how good is this handwriting" isn't fakeable the way "what angle is this line" is. So `inference.py` gets **shape/plumbing tests only**, verifying the code doesn't break, not that the model is good:

- `run_letter_formation_inference()` accepts a word crop and returns a float in `[0, 100]`.
- Handles an empty word-crop list without crashing.
- Output clamping (ML_PIPELINE §8's failure-handling decision) actually clamps out-of-range values.

Stage 1's real evaluation (CCC held-out test set, Accuracy/Precision/Recall/F1) stays exactly where ML_PIPELINE.md §5 puts it — offline, in `training/`, run once after fine-tuning, not a CI check. It answers a different question than this section does (§1).

### 4.2b HTR / Target Text Verification Tests (`backend/app/ml/htr.py`)

| Function | Ground-truth test |
|---|---|
| `suppress_notebook_rulings()` | Synthetic image with colored horizontal lines → lines removed, vertical strokes preserved |
| `preprocess_word_crop_htr()` | Known input dimensions → output shape `(128, 32, 1)`, values in `[0, 1]` |
| `ctc_greedy_decode()` | Known probability matrix → expected decoded string (tests blank collapsing and repeated-character merging) |
| `levenshtein_similarity()` | Known string pairs → expected similarity scores; confusion pairs (`a`↔`e`) → reduced penalty verified |
| `verify_target_text()` in stub mode | Returns `(True, target_text, 1.0)` regardless of input |

### 4.3 Scoring Layer Tests (`backend/app/scoring/`)

- **`ManualScoreProvider`:** returns `null` automated scores while preserving teacher-entered `manual_score` ratings.
- **`CalibratedScoreProvider` (`backend/tests/scoring/test_provider.py`):** deterministic verification of the empirically calibrated formulas (`SLANT_TARGET_DEG = 12.97`, C1 hyperbolic tail `MIN_CV_CRITERION_SCORE = 5.0`, nullable single-word spacing, nullable unsupported slant, and dynamic 3/4/5-criterion composite averaging). Also covered by `backend/tests/unit/test_gradebook_scoring.py` for Decimal point conversion.

---

## 5. Integration Tests

Covers ARCHITECTURE.md §8's synchronous pipeline end-to-end: upload → quality gate → preprocessing → segmentation → post-segmentation gate → CV feature extraction → CNN inference (mocked, §3.2) → score computation → response — the single most-hit critical path during the live pilot.

**Fixtures:** dedicated, minimal, per-test — a test that needs one teacher, one student, and one activity inserts exactly those rows in its own setup, rather than depending on `supabase/seed.sql` (DATABASE §13). Seed data is designed for a developer poking around the UI (varied, realistic, spread across the full score range); reusing it here would mean every test implicitly depends on its exact current contents, and editing seed data for a UI reason would silently break tests elsewhere.

| Test case | Expected result |
|---|---|
| Valid submission, `SCORING_ENGINE=manual` | `201`, `scores.*` are `null`; `overlay` is populated (`API_SPEC.md` §3.4) |
| Valid submission, `SCORING_ENGINE=calibrated` | `201`, `scores.*` populated via `CalibratedScoreProvider` (with nullable spacing/slant when N/A) |
| Valid submission, HTR transcription | `201`, `detected_text`, `transcription_similarity`, casing notes & CTC letter zones recorded (non-rejecting annotation) |
| Blurry / dark / low-contrast / low-resolution image | `422`, matching `QUALITY_GATE_*` code, `submission` row persisted with `status = 'rejected'` |
| Word count wildly off from `activity.target_text` | `422 SEGMENTATION_COUNT_MISMATCH` |
| Wrong MIME type | `400 UNSUPPORTED_FILE_TYPE` |
| File over 15 MB | `400 FILE_TOO_LARGE` |
| `PATCH /submissions/{id}/manual-score`, first call | `200`, scores match band-anchor values (DATABASE §9) |
| `PATCH /submissions/{id}/manual-score`, called twice on same submission | `409 MANUAL_SCORE_ALREADY_EXISTS` |
| `PATCH /submissions/{id}/manual-score` while `SCORING_ENGINE=calibrated` | `403 MANUAL_SCORING_DISABLED` |
| `DELETE /api/submissions/{id}` by roster teacher | `200`, deletes image from storage, cascades `measurement` & `manual_score` |
| `DELETE /api/submissions/{id}` by non-roster teacher | `403 NOT_ROSTER_TEACHER` |
| `DELETE /api/submissions/{id}` by parent on own un-graded submission | `200`, deletes image from storage and submission record |
| `DELETE /api/submissions/{id}` by parent on graded submission | `409 SUBMISSION_ALREADY_GRADED` |
| `DELETE /api/submissions/{id}` by parent on unlinked child or not uploader | `403 NOT_CHILD_PARENT` or `403 NOT_SUBMISSION_UPLOADER` |
| Single/batch deletion: Storage error, timeout, or partial removal followed by failure | `500 INTERNAL_ERROR`; all submission/measurement/manual-score records preserved; retry completes |
| Single/batch deletion: database statement fails after photo removal | `500 INTERNAL_ERROR`; all database records preserved; retry accepts already-absent photos |
| Successful teacher/parent single deletion and teacher batch deletion | Real synthetic image uploaded to Storage first, then verified absent; dependent database rows cascade |
| Single/batch deletion provider failures | Error `details` empty; provider exception text absent from response and application logs |
| Batch deletion with a concurrent deletion | Count/IDs reflect the rows returned by the DELETE, not the earlier fetch |
| Database commit succeeds but its response is lost | Initial request errors; single retry returns `404`, batch retry reports zero for already-deleted rows |

`tests/api/test_submission_deletion_failures.py` exercises the actual routes and Supabase SDK with controlled HTTP responses. These tests cover failure orchestration, not Postgres transaction semantics. Normal suite collection still loads `tests/conftest.py` and requires the ephemeral stack. To run only the transport cases without that bootstrap, configure dummy local Supabase settings and `ENVIRONMENT=test`, then run `uv run pytest --confcutdir=tests/api tests/api/test_submission_deletion_failures.py` from `backend/`. The success tests in `test_submissions.py` and `test_submissions_parent.py` exercise real Storage deletion and cascades against the ephemeral stack. A change to deletion still requires the full ephemeral suite (§3.3).

> The `PATCH /submissions/{id}/manual-score` rows above verify both rubric persistence and `403 MANUAL_SCORING_DISABLED` when `SCORING_ENGINE=calibrated`.

---

## 6. Security Tests

Extends SECURITY.md §10's two-part plan, run as a permanent part of CI (§6.1) plus a manual pre-defense pass (§6.2) — not something invented here, just given a concrete home and test list.

### 6.1 Automated Negative-Auth Tests (every PR)

Each test case is written against, and cited back to, the specific SECURITY.md §1 threat it closes — so the "we tested our threat model" narrative survives being moved into this document intact:

| Test | Closes threat (SECURITY §1) |
|---|---|
| A parent cannot fetch another family's submission/measurement | #1 Horizontal privilege escalation |
| A teacher cannot fetch another teacher's roster/submissions | #1 Horizontal privilege escalation |
| Unauthenticated request to any protected route → `401` | #3 Account takeover (verifies the boundary exists) |
| A parent hitting a teacher-only route (e.g. `POST /activities`) → `403` | #1 (role-level mismatch) |
| A teacher referencing a real-but-not-theirs `student_id` → `404`, not `403` | #1 + API_SPEC §2.2's info-leak reasoning, actually verified rather than assumed |
| Malformed/corrupt image upload doesn't crash the process | #4 Malicious/malformed file upload |
| A non-image file with a spoofed image MIME type is rejected by the magic-byte check before decode | #4 Malicious/malformed file upload |
| A stored submission image's EXIF data (GPS especially) is verified absent after upload | #5 Incidental privacy leakage via the image itself |
| A teacher cannot delete a submission for a student not on their roster | #1 Horizontal privilege escalation |
| A parent cannot delete another family's submission or a teacher-uploaded submission | #1 Horizontal privilege escalation |
| A parent cannot delete a take-home submission after the teacher has graded it | #1 / Data integrity |

### 6.2 Manual RLS Checklist (pre-defense only)

For the RLS-gated direct-read paths FastAPI never touches (ARCHITECTURE §4) — can't be exercised through the FastAPI test client, since these bypass FastAPI entirely:

- Log in as Parent A, confirm Parent B's child and their data are invisible on every direct-read screen (dashboard, roster, trend charts).
- Attempt to navigate directly to a teacher-only screen URL as a parent — confirm the middleware (ARCHITECTURE §11) actually redirects, not just hides UI elements.
- Confirm a teacher only ever sees their own roster's students, activities, and submissions via direct Supabase reads.

---

## 7. Frontend Testing & Manual QA Checklist

Pure TypeScript helper modules have automated Node unit tests (`node --test frontend/lib/utils/*.test.mjs`, 30 tests covering activity review, attempt selection, and dynamic writing tips). Full rendered browser UI flows remain verified via targeted manual QA against `docs/DESIGN.md`:

| Area / Screen | Pass conditions |
|---|---|
| Public Landing (`/`) & Legal (`/privacy`, `/terms`) | Interactive `Assessment marks` demo, responsive nav, readable legal TOC and links |
| Auth (`/login`, `/signup`, `/reset-password`, `/accept-invite`) | Turnstile CAPTCHA renders, role-aware redirects, parent invite link works |
| Settings (`/settings`, `/parent-settings`) | Profile, School/Institution (teacher), password update, email notification toggle persist |
| Class Roster & Sections (`/roster`) | Add/edit/bulk-add students, manage sections, resend parent invite, avatar picker |
| Activities & Targeting (`/activities`, `/activities/[id]`) | Title, instructions, due date, close-after-due, points, section/student targeting, archive/CSV |
| Submission Upload & Processing | Native picker, 13-code quality gate feedback, staged progress, Return/Release/pinning |
| Assessment & Diagnostics | Calibrated bands (`25/50/75`), `Writing marks` SVG overlay, accordion notes, dynamic `Writing tip`, N/A spacing/slant |
| Gradebook (`/gradebook`) | Section grid, overrides, Assign 0, Excuse, release controls, formula-safe CSV download |
| Notifications & Private Comments | Header bell polling, deep links, mark read/all-read, per-submission threads, lock/delete |
| Parent Portal (`/progress`) | 4 tabs (`Recent`, `Practice`, `Progress`, `Grades`), always-visible numeric scores, urgent practice banner, Growth badges, avatar picker, take-home upload/delete |
| Reference Dialogs | `CursiveGuideDialog` (SVG Alphabet + custom `Word Preview`), `RubricReferenceDialog` (5×4 analytic descriptors) |

Every pass also checks `DESIGN.md` invariants: no alarm red in diagnostic bands, dual-signal color + text labels, full-width fluid canvas, keyboard focus visibility, and `prefers-reduced-motion`.

---

## 8. Milestone Checklists (Historical — Completed Through December 2026 Defense)

- [x] Full backend test suite green in CI (87 test modules, 8 upgrade proofs, contract drift, security advisors)
- [x] Automated negative-auth, upload-hardening, and RLS test suites implemented (`backend/tests/api/`, `tests/core/`, `tests/rls/`)
- [x] `MODEL_ARTIFACT_PATH` configured in production pointing to calibrated `writewise-model.keras` (`SCORING_ENGINE=calibrated`, `model_stub=false`)
- [x] Phases 1–4 manual QA sign-offs completed (Phase 3 Slice ④ hosted email timer activation remains intentionally deferred/OFF)
- [ ] Optional ops follow-ups: commit `.github/workflows/health-ping.yml` if keep-alive automation is needed; finalize hosted email timer smoke before enabling `EMAIL_DISPATCH_ENABLED`

---

## 9. Actual Test Suite Structure

Mirrors `backend/app/` plus dedicated RLS, unit, and migration upgrade directories (**87 `test_*.py` files / 837 `def test_` functions**):

```
backend/tests/
├── conftest.py                       # ephemeral Supabase fixtures, auth factories, ENVIRONMENT=test guard
├── test_analyze_correlations.py      # correlation & threshold derivation tests
├── test_export_dataset.py            # anonymized exporter tests
├── test_main.py                      # /api/health & app wiring tests
├── test_scan_attempt_audit.py        # scan attempt export audit tests
├── test_synthetic.py                 # synthetic image generator tests
├── api/                              # 9 route integration suites (activities, assignments, auth_metadata,
│                                     # avatars, sections, students, submissions, submissions_parent, deletion_failures)
├── core/                             # test_image_hardening.py (magic bytes, pixel cap, EXIF stripping)
├── cv/                               # 14 modules (alignment, baseline, guide_lines, models, pipeline, preprocessing,
│                                     # quality_gate, reconciliation, scale_normalization, segmentation, size, slant,
│                                     # spacing, tracing)
├── diagnostic/                       # test_engine.py, test_rules.py (25/50/75 cutoffs, N/A spacing overlay)
├── migrations/                       # 8 legacy upgrade proof scripts (assignment, release, notification, email,
│                                     # gradebook, comment, submission_comment, email_scheduler)
├── ml/                               # 5 modules (cache, gradcam, htr, inference, models)
├── rls/                              # 27 RLS & transactional SQL suites (Phase 3 Slices 1–6 + Phase 4 avatars & badges)
├── scoring/                          # test_provider.py (35 calibrated/manual/nullable/tail tests)
└── unit/                             # 23 database-free contract, route, email caller, and gradebook unit suites
```

Outside `backend/tests/`:
- `ops/email-dispatch/dispatch.test.mjs` — 9 Node 24 tests for the scheduled email caller (in CI)
- `frontend/lib/utils/*.test.mjs` — 30 Node tests for frontend review/attempt/writing-tips utilities
- `training/tests/` — 25 tests for Stage 1 training & comparison notebooks

---

## 10. Known Risks & Open Items

- **Mocked CNN/HTR inference in CI (§3.2):** CI verifies pipeline wiring deterministically without downloading `.keras` files; real artifact loading is verified offline and by Railway fail-loud startup.
- **No numeric coverage gate (§4):** Deliberate choice — tests assert domain ground truth and RLS boundaries rather than chasing line coverage.
- **Frontend utility tests not yet wired into CI:** `frontend/lib/utils/*.test.mjs` currently run locally (`node --test`); can be added to `.github/workflows/ci.yml` anytime.
- **Resolved items:** Ephemeral CI Supabase stack, `CalibratedScoreProvider` real thresholds, and automated negative-auth/RLS suites are all live and passing in CI.

## 13. Phase 3 Slice 2 verification

Database-free tests live in `tests/unit/test_submission_contracts.py`, `test_submission_lifecycle_routes.py`, `test_assignment_access.py`, and `test_calibration_returns.py`. They exercise strict contracts, omission versus null, real HTTP route/SDK boundaries with controlled external responses, SQLSTATE redaction, parent upload-response redaction, deadline overrides, and the actual analysis/training data loaders. Research exporter tests include the final crop CSV writer, not only metadata builders. No real model artifact or hosted export is needed.

`tests/rls/test_submission_lifecycle.py` uses signed-in anonymous-key clients against the ephemeral stack. Cases cover both score tables, direct/embedded/view reads, family isolation, denied browser writes/RPCs, Return barriers, explicit pinning, active-only release, retained historical grades, resubmission, bulk/idempotent release, rollback, historical work after a section move, and changed-rubric redrafting. A lock-coordinated test queues release behind a transaction that returns the attempt; release must recheck eligibility and reject after the lock is released. Completion also rechecks roster authorization.

CI additionally resets to the last Slice 1 migration and runs `tests/migrations/release_upgrade_check.py prepare`, applies the new migrations, then runs `verify`. This proves old parent-visible results remain released and the first new upload is draft. The existing legacy assignment upgrade proof remains. Database types are generated from that migrated local stack, uploaded as a CI artifact, and compared with the committed contract. Security advisors run with `--local --type security --level warn --fail-on error`.

Deadline regressions exercise both the real record RPC and the HTTP upload route: an upload accepted exactly at due is persisted with its acceptance timestamp even when processing ends after closure. A quality-rejected attempt is retained, and a completed attempt is not marked Late. The RPC regression was first observed failing with `WW411` before the acceptance-time fix.

On this Windows host, Docker/Podman is unavailable; the user authorized publishing `feat/phase3-return-release` to `ryanestoque/writewise` and using its ephemeral CI stack. Never substitute a hosted dev/prod database for test resets. The implementation tracker records dated CI and local check results separately from deployment/manual QA.

Local checks passed for the full backend Ruff scope, all frontend ESLint/TypeScript, and the four changed research/calibration Python files. An additional broad `research/ training/` Ruff sweep found 75 existing issues in untouched Stage 1/HTR scripts and notebooks; those files have no diff from `origin/main` and are outside this slice. Do not describe that broader sweep as passing.

Required signed-in manual QA:

- Teacher Return a completed draft/released attempt, check reason/note and retained rubric, then confirm old attempts do not count automatically.
- Parent sees the returned note/effective deadline, resubmits eligible take-home work, and sees Turned in with no scores/diagnostics until release.
- Single and bulk release expose only eligible counted results; an edited manual rubric becomes draft again.
- Pin/unpin a completed historical attempt and reset/extend a student deadline; save only edited fields while another tab changes the other field.
- Verify a sibling/foreign family cannot see the work and that historical work survives reassignment.
- Inspect full history and phone-width dialogs; unreleased photos use the photo-only viewer and returned/inactive attempts stay out of trends.

Browser QA attempt on 2026-11-02 was stopped by Computer Use because it could not confidently determine the current Windows browser URL. No rendered or signed-in portal QA pass is claimed. The temporary synthetic preview route was removed and its servers stopped.

**User-reported QA closeout (2026-11-02):** After receiving this manual checklist and counted-attempt instructions, the user reported all good and explicitly requested Slice 2 closeout. This closes the manual gate as user-reported sign-off; it does not establish an independently observed agent browser pass. In the Slice 2 worktree, start the frontend with `npm run dev -- --webpack`: its shared `node_modules` junction resolves outside Turbopack's inferred filesystem root. The backend and frontend must use the same dev Supabase project for local QA.

## 14. Phase 3 Slice 3 verification

The notification RLS/event/deadline modules exercise real signed-in anon-key clients and real SQL functions against the ephemeral stack. They cover recipient/count isolation and denied writes, private delivery claims/rollback/deletion, assignment overlap/retry/roster behavior, rejection ownership, Return cycles, release/redraft/bulk release, pin suppression, exact microsecond deadline boundaries, live assignments/archives, and concurrent sweeps. Lock-observed tests prove completion before the sweep's activity lock and inserts arriving during Mark all read. An advisory-lock trigger reproduces concurrent roster moves during both metadata and equivalent-target edits; test DDL is transactionally removed.

The session fixture pauses only `writewise-deadline-notifications`, retaining and restoring its original active state. Fixed-time sweep calls remain real. No sleeps are used to assume a race occurred; tests observe PostgreSQL lock waits with bounded polling. The new upgrade script prepares pre-Slice-3 synthetic work, migrates, verifies scores/rubrics/active selection/parent visibility and no event replay, then proves new delivery and one active cron job. Both older upgrade proofs remain in CI.

`tests/unit/test_notification_routes.py` uses real FastAPI handlers and the Supabase SDK with only external HTTP controlled; it runs with `--confcutdir=tests/unit` and explicit dummy localhost test configuration. The initial route tests were red before implementation. Their seven cases bring the database-free suite to 73 passed. They cover recipient predicates, spoofed recipient fields, standard auth/UUID/error envelopes, and private error detail excluded from response/logs. Generated Pydantic response contracts are exercised through these routes rather than a separate test that merely mirrors model declarations.

Frontend checks include ESLint, TypeScript, and a production `next build --webpack` using dummy localhost configuration. No frontend suite/framework is added. Ad hoc SDK/source execution checks exercised retained pages plus 25 arrivals, deletion/read refresh, tied/microsecond/offset cursors, exact-token account switching, aborted pending writes, and pagination racing a poll. The auth/pagination regression checks failed on the old behavior and passed after the fixes. These checks do not establish signed-in portal QA or database RLS on their own.

Manual portal QA must cover both role bells, two siblings, a second parent, direct/exact/historical/draft/returned/rejected/in-class destinations, invalid/deleted/revoked links, read/all-read, 320px mobile, keyboard/focus, foreground polling, pagination under arrivals, error/retry, account switching, and a release notification opened after redraft. Record independently observed behavior and user-reported sign-off separately. See `IMPLEMENTATION_STATUS.md` and the [execution plan](superpowers/plans/2026-11-03-phase3-in-app-notifications.md) for dated CI and QA evidence; do not infer deployment or mark the slice Verified from a plan checkbox alone.

**2026-11-03 result:** [CI on `a13098a`](https://github.com/ryanestoque/writewise/actions/runs/41500638054) passed 481 tests, three upgrade proofs, generated API/database drift checks, lint/types and the security-advisor error gate. Final cases include assignment/Return/release/rejection/completion fault rollback, cross-parent retry dedupe, and completion/activity-deadline/student-override commits before a blocked sweep. Raw SQL rejection tests set transaction-local service JWT claims to match the SDK context without weakening application authorization. Synthetic second-parent uploads are cleaned before deleting the fixture Auth user. Signed-in portal QA remains pending.

**User-reported closeout (2026-11-03):** After receiving the setup and manual test checklist, the user reported Slice 3 was all good. This supersedes the pending manual gate above and closes it as overall user-reported sign-off, not an independently observed or itemized browser pass. [Final documentation-head CI on `d578116`](https://github.com/ryanestoque/writewise/actions/runs/41502563699) also completed successfully. Integration and hosted deployment remain separate from verification.

## Phase 3 Slice 4 — Email verification

Use synthetic localhost identities only. Email store tests exercise actual coursework transactions, owner preference RLS, two-event enqueue, dedupe, cascades and fault rollback. Eligibility tests use canonical Auth versus profile email, confirmation/deletion/bans, link/roster/archive changes, exact due boundaries, assignment changes, outstanding Return history, and observed database-lock races. Queue tests cover SKIP LOCKED concurrency, unused/unknown lease recovery, rotated single-use tokens, digest/address changes, three-attempt/hour boundaries, stale/foreign finalization and browser RPC denials. A real PostgREST/controlled-provider test acquires activity/outbox NOWAIT locks during provider I/O to prove RPC transactions have ended.

Unit tests exercise fixed privacy-safe templates, strict enabled configuration, Resend acceptance/errors/malformed/oversized responses, quota/auth stop behavior, Retry-After postponement, total timeouts, invocation budgets and safe error envelopes. HTTP transport doubles never establish actual inbox delivery. Frontend controlled transport checks cover exact verified token, account switching, aborts, false values, zero/malformed rows and sanitized errors; these are distinct from a signed-in walkthrough.

CI replays migrations and retains the four legacy assignment/release/notification/email upgrade checks plus the gradebook, private-comment and submission-comment cutover proofs. The eighth, scheduler-retirement proof starts at the complete pre-retirement comment schema `20261110123214` and verifies the new migration removes only the old email job/helper while preserving pending/sent/skipped/retry data, attempt fingerprints, work/scores/read state, preferences, deadline/unrelated jobs, extensions, Vault entry IDs/names and queue grants. Fixtures use canonical notification identities and synthetic localhost users only; manifests are not uploaded. Pause/restore only the remaining deadline job. Generated API/database drift, advisors and teardown remain gates.

The former pg_net callback and platform-owner replay fixtures are retired with the obsolete HTTP helper. Supabase-managed net privileges are not asserted denied when the platform grants them. Real anon/authenticated Data API requests must reject net/Vault schema profiles; browser roles remain NOLOGIN, Vault SQL read denial and all business RLS/service-only queue tests remain. The old owner-provisioned CI result is historical evidence only, not the new deployment procedure. Real-RPC/provider lock and idempotency tests remain unchanged.

The external caller has a separate built-in Node suite:
`node --test ops/email-dispatch/dispatch.test.mjs`. It exercises disabled/import
no-network behavior, strict configuration, real loopback request shape,
redirect/retry refusal, byte caps, count validation, sanitized exits and a real
30-second stalled-body timeout. This is operational Node testing, not a frontend
test framework. CI builds its isolated Docker image and executes disabled mode.

`backend/tests/unit/test_email_caller.py` runs the actual Node CLI against the
mounted FastAPI app on an ephemeral loopback socket. Controlled real queue and
provider adapters prove an acknowledged send, 401 authentication refusal and
503 disabled refusal; denied calls do not resolve delivery resources. Provider
I/O is mocked, output is checked for sentinel leaks, and server/socket/thread
cleanup is required. These synthetic checks do not establish hosted timer or
inbox delivery. The existing local-only root test guard remains in force.

Portal QA covers both roles, false/true refresh persistence, independent linked-parent preferences, failed reads/saves, duplicate clicks, account changes during verification/PATCH, mobile layout, keyboard/focus/feedback and an unchanged bell. The guided follow-up below records the user's confirmations and their limits; automated transport checks remain distinct from an independently observed walkthrough. Hosted activation and automatic live delivery need separate authorized evidence.

### Manual session closeout — 2026-11-12

User-assisted dev QA proved direct template/provider delivery and localhost links,
a real Return/outbox/Resend send with user-confirmed inbox receipt, event-time
opt-out (`skipped / preference_off`, zero attempts), no replay after re-enabling,
and expired-event suppression (`skipped / event_obsolete`, zero attempts). The
in-app opt-out notification remained stored; no independent signed-in bell
walkthrough is claimed. A local adapter restricted processing to one explicitly
selected account/outbox and released unrelated claims without send reservations.
It used the real queue RPCs and delivery code, not the mounted HTTP endpoint or
hosted scheduler. Eight offline adapter cases, Ruff, ESLint and TypeScript passed.
The 671-test CI result above is historical and was not rerun during this session.

Fresh queued due-soon delivery was explicitly skipped by the user, not passed.
Remaining portal cases above have no overall sign-off. Hosted net grants remain
incompatible with the current guard; Supabase's unsupported managed-grant changes
require a scheduler design correction, not removal of the guard or weakening of
tests. Automatic dispatch, tracking review and full slice verification remain
open. See the dated execution record for exact evidence and boundaries.


### Guided follow-up and code merge scope - 2026-11-12

The user subsequently confirmed teacher off/on refresh persistence, teacher
offline-read recovery, both-role keyboard/mobile checks at 375px, both-role
failed-save recovery and repeated saves, the described teacher-to-parent account
switch while Saving is visible, and symmetric preference independence for two
parents linked to the same student in separate sessions. These are user-reported
results; they do not establish separate verification/PATCH timing, screen-reader
behavior or an independent unchanged-bell walkthrough. Parent persistence and
event-time opt-out/no replay already had dev evidence.

Read-only Resend domain API calls independently confirmed open_tracking=false
and click_tracking=false; no domain/setting was created or changed. Fresh
queued due-soon remains user-skipped, not passed. Hosted retirement/backend/timer
rollout and automatic delivery remain open. The user authorized code merge with
dispatch OFF without closing those activation gates. See the [execution
record](superpowers/plans/2026-11-03-phase3-email-notifications.md) for the exact
follow-up matrix. Prior pending-only statements above are historical checkpoints.

---

## 15. Phase 3 Slices 5 & 6 — Gradebook & Private Comments Verification

- **Slice 5 (Points & Gradebook — Verified 2026-11-09):** Verified via CI run `42474197080` and combined merged-main CI `43246028765`, covering recorded manual midpoints & calibrated precedence, Decimal half-up arithmetic, caller-JWT RLS JSON/CSV assembly, hidden parent drafts, formula-safe CSV escaping, column-level `SELECT` grants omitting `source_signature`, 1,092-cell integration load, and upgrade proof #5.
- **Slice 6 (Private Submission Comments — Verified 2026-11-10):** Verified via CI run `42830142069` (`1,038` tests) and merged-main CI `43246028765`, covering per-submission thread isolation, author deletion scrubbing, per-source locking, version-aware unread acknowledgment, legacy-data fail-closed cutover (upgrade proof #7), and controlled browser/SDK race checks.

---

## 16. Phase 4 — Student Avatars, Growth Badges & Late-2026 Verification

- **Avatars:** `backend/tests/api/test_avatars.py` and `backend/tests/rls/test_student_avatars.py` verify the 16-avatar catalog + `"auto"`, `INVALID_AVATAR` (`400`), roster-teacher authorization, and linked-parent `update_linked_student_avatar` RPC locking/isolation.
- **Growth badges:** `backend/tests/rls/test_growth_badge_storage.py`, `test_growth_badge_release.py`, and `test_growth_badge_rules.py` verify `student_badge` RLS, idempotent evaluation across all 10 `badge_type` milestones, `first_rubric_released_at`, and `badge_earned` notification delivery.
- **Nullable spacing & dynamic writing tips:** Covered in `backend/tests/scoring/test_provider.py`, `backend/tests/diagnostic/test_engine.py`, `backend/tests/cv/test_spacing.py`, and `frontend/lib/utils/writing-tips.test.mjs` (13 unit tests).
