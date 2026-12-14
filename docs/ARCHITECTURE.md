# WriteWise — ARCHITECTURE.md

**A Computer Vision and CNN-Based Diagnostic Cursive Handwriting Assessment and Progress Monitoring System**

- **Document type:** Internal engineering architecture guide (companion to `PRD.md`, `DESIGN.md`, `CV_PIPELINE.md`, `ML_PIPELINE.md`, `DATABASE.md`, `API_SPEC.md`, `TECH_STACK.md`, `SECURITY.md`, `TESTING.md`, `DEPLOYMENT.md`)
- **Team:** Ryan Christopher B. Estoque, John Lawrence V. Monleon, James David B. Asoy, Saara Eliana G. Ibag
- **Status:** Production (Post-Defense, December 2026) — reflects the completed Phases 1–4 system. Update this file whenever an architecture decision changes; it stays the single source of truth for "how the system is built," the way `PRD.md` is the source of truth for "what the system does."

---

## 1. System Overview

WriteWise is a single web application serving two roles (Teacher, Parent) plus public marketing/legal surfaces through one Next.js frontend and one FastAPI backend, backed by Supabase (Postgres + Auth + Storage), Cloudflare Turnstile (auth abuse protection), and an optional standalone Node 24 scheduled email caller (`ops/email-dispatch/`, Resend).

```
┌─────────────────────────────┐
│  Next.js App (Vercel)       │
│  Public (/ /privacy /terms),│
│  (teacher) & (parent) groups│
└───────────┬──────────────────┘
            │
   ┌────────┴─────────┐
   │                   │
   ▼                   ▼
┌──────────────┐  ┌─────────────────────────────────┐
│ Supabase      │  │ FastAPI Backend (Railway)       │
│ direct reads  │  │ - roster/section/activity CRUD  │
│ (supabase-js, │  │ - submission upload/lifecycle   │
│  RLS-gated +  │  │ - CV pipeline + HTR (in-process)│
│  comments RPC)│  │ - CNN + diagnostic overlay      │
└──────┬────────┘  │ - gradebook (caller-JWT) & CSV  │
       │           │ - comments, avatars, email outbox│
       │           └──────────┬──────────────────────┘
       │                      │               ▲
       ▼                      ▼               │ (optional */5 cron,
┌───────────────────────────────────────────┐ │  ops/email-dispatch)
│ Supabase (Postgres + Auth + Storage)      │ │
│ - RLS policies + pg_cron deadline sweep   │ │
│ - Storage: submission images (private)    │ │
│ - Storage: CNN + HTR artifacts (private)  │ │
└───────────────────────────────────────────┘ │
```

There is no separate CV/inference microservice — the CV, SimpleHTR, CNN, scoring, and diagnostic modules all live inside the single FastAPI process and execute synchronously during submission upload. The optional `ops/email-dispatch` cron container runs on Railway as a minimal scheduled HTTP caller (`EMAIL_DISPATCH_ENABLED=false` by default) without duplicating Python or model dependencies.

---

## 2. Repository Structure

Monorepo, single GitHub repo:

```
writewise/
├── frontend/               # Next.js 16 app (app/, components/, hooks/, lib/, public/, types/) — Vercel target
├── backend/                # FastAPI app — Railway target
│   ├── app/
│   │   ├── api/            # route handlers, contracts, and auth dependencies (deps.py)
│   │   ├── comments/       # private per-submission comment contracts, access checks, repository
│   │   ├── core/           # config.py, image_hardening.py, supabase.py (global error handlers in main.py)
│   │   ├── cv/             # OpenCV pipeline, quality gate, guide lines, reconciliation, features, tracing
│   │   ├── diagnostic/     # diagnostic overlay engine (measurement → feedback & overlay geometry)
│   │   ├── email/          # classroom email outbox queue, Resend provider, privacy-safe templates
│   │   ├── gradebook/      # points gradebook assembly, caller-JWT RLS reads, CSV export
│   │   ├── ml/             # CNN inference, SimpleHTR text recognition & CTC alignment, disk cache/loaders
│   │   └── scoring/        # ManualScoreProvider, CalibratedScoreProvider, gradebook score resolution
│   └── tests/              # pytest suite (api/, core/, cv/, diagnostic/, migrations/, ml/, rls/, scoring/, unit/)
├── ops/
│   └── email-dispatch/     # dependency-free Node 24 scheduled HTTP caller + Railway Dockerfile
├── supabase/               # SQL migrations (schema + RLS + Storage + RPCs) & local config.toml
│   └── migrations/
├── docs/                   # companion specs, ADRs (docs/adr/), and research notes
├── training/               # offline CNN & HTR training notebooks/scripts/artifacts (never deployed)
├── research/               # offline scripts (dataset export, correlation analysis, score maintenance, dev seeding)
├── scripts/                # repository utility scripts
└── .github/workflows/      # CI (test-gating, upgrade proofs, contract drift, security advisors)
```

No workspace tooling (Turborepo/pnpm workspaces) — the apps don't share a package boundary that needs enforcing at this scale. Vercel builds from `/frontend`, Railway's backend builds from `/backend`, and the optional email timer builds from `/ops/email-dispatch`.

---

## 3. Environments

Two fully separate Supabase projects:

| Environment | Supabase project | Data | Used by |
|---|---|---|---|
| **dev** | `writewise-dev` | Seeded dev roster/students | Local development, manual testing, preview deployments |
| **prod** | `writewise-prod` | Live classroom data (`writewise.tech`) | Production deployment |

There is no third staging environment. Vercel's automatic preview deployments (one per branch/PR, provided free by the platform) serve as the pre-merge check for frontend changes, pointed at `writewise-dev`. Backend and migration changes are tested locally and in CI against an ephemeral local Supabase stack before merging.

**Why this split matters:** local development and experimentation must never touch the prod database — keeping dev and prod strictly separated protected the Phase 1 pilot dataset used for Spearman's Rho calibration and continues to isolate live classroom data.

---

## 4. Data Access Pattern

Hybrid — chosen per operation:

- **Direct reads** (`supabase-js` from the frontend): dashboard trend data, roster display, activity lists, notifications, badges, and private comment history (via two caller-RLS `SECURITY INVOKER` RPCs using a request-scoped client bound to the verified JWT). Protected entirely by Postgres Row-Level Security.
- **Caller-JWT FastAPI reads (Gradebook exception):** Section and student gradebook reads (`GET /api/sections/{id}/gradebook`, `.csv`, `GET /api/students/{id}/gradebook`) pass through FastAPI so teacher JSON, released-only parent JSON, and CSV share one `ScoreProvider` / `Decimal` calculation path. FastAPI uses a request-scoped `httpx` client forwarding the verified caller's JWT and public anon key to caller-rights RLS RPCs — never the global service-role session.
- **Writes and business logic** (FastAPI): roster/section/activity CRUD, submission upload/lifecycle/deletion, CV/HTR/CNN pipeline, gradebook mutations, private comment mutations, avatar updates, notification read mutations, and internal email dispatch. FastAPI holds the service-role key and enforces application-level authorization in Python before every write.
- **Minor profile/archive browser updates:** Self-profile updates (`teacher`, `parent`) and `activity.is_archived` toggles also have narrow `FOR UPDATE` RLS policies (`0012`, `0016`, `0017`).

Auth itself (login, self-service signup, password reset, session/JWT) goes through Supabase Auth directly from the frontend (protected by Cloudflare Turnstile) — FastAPI never proxies login.

---

## 5. Authentication & Account Provisioning

- **Self-service registration (`/signup`):** Both Teachers and Parents can register directly via `/signup` with email verification and Cloudflare Turnstile bot protection. Migration `0021_harden_auth_metadata.sql` enforces role immutability (`teacher` or `parent` only, locked on update) and strips any untrusted `student_id` from auth metadata.
- **Teacher-invited parent onboarding:** When a teacher adds a student to the roster with a parent's email, FastAPI triggers a Supabase Auth invite email (or links an existing parent account) and explicitly upserts `public.parent` and `public.student_parent` in Python. Parents who self-register are linked to their child's record by the child's teacher.
- **No student accounts.** Students are minors and exist only as roster records a teacher creates.
- **No separate admin role** — each teacher manages their own sections, roster, and activities.

---

## 6. Database Schema (key entities)

Schema is authored SQL-first via Supabase CLI migrations (`supabase/migrations/*.sql`, 56 versioned migrations) — this is the single source of truth for table structure, RPCs, views, and RLS/Storage policies. No ORM owns migrations; FastAPI accesses Postgres via `supabase-py` and request-scoped `httpx.AsyncClient` PostgREST/RPC calls (`asyncpg` is used only in `backend/tests/`). Frontend TypeScript types are generated from the schema via `supabase gen types typescript` and drift-checked in CI.

Key public tables (18 total, plus `writewise_internal.notification_delivery`, 2 security-invoker views `active_submission` & `activity_work_state`, 6 enums, and 30 RPCs — full schema in `DATABASE.md`):

| Entity | Notes |
|---|---|
| **teacher** | linked to `auth.users`, `school_name`, `email_notifications` |
| **parent** | linked to `auth.users`, `email_notifications` |
| **section** | relational classroom sections (`name`, `teacher_id` unique pair; migration `0020`, ADR 0004) |
| **student** | name, `section` (denormalized string), `section_id` FK, `parent_email`, `parent_status`, `avatar_id` (`'auto'` or catalog ID) — no auth account |
| **teacher_student** | join table — many-to-many |
| **student_parent** | join table — many-to-many (supports multiple guardians per student) |
| **activity** | `title`, `instructions`, `target_text`, `is_take_home`, `due_at`, `close_after_due`, `points_possible`, `points_revision`, `is_archived` |
| **activity_assignment** | section or direct-student targeting per activity (Phase 3 Slice 1) |
| **submission** | activity/student ref, image path, uploader, status (`processing` \| `completed` \| `rejected` \| `returned`), return metadata, `released_at`, `first_rubric_released_at` |
| **measurement** | per-submission raw CV values, calibrated scores (3 core criteria + optional nullable spacing/slant), dynamic `composite_score`, and diagnostic `overlay` JSON |
| **manual_score** | Teacher's independent rubric rating per criterion (nullable `spacing_band`), retained for calibration/export and gradebook fallback |
| **student_work** | Per activity/student deadline override, `excused` flag, and pinned attempt; rows created on demand |
| **student_work_grade** | Coursework point grade, manual override, publication state, and source fingerprint (Phase 3 Slice 5) |
| **notification** | Recipient-scoped in-app alerts across 9 event types including `comment_posted` and `badge_earned` (Phase 3 Slice 3 / Slice 6 / Phase 4) |
| **email_outbox** | Service-only durable queue for optional Resend email delivery (Phase 3 Slice 4) |
| **submission_comment_thread** & **private_comment** | Per-submission private Teacher ↔ Parent conversation threads and messages (Phase 3 Slice 6) |
| **student_badge** | Earned Growth badges across 10 `badge_type` milestones (Phase 4) |

**Slice 2 lifecycle:** Browser score reads remain in Supabase under RLS. `active_submission` and `activity_work_state` are security-invoker views shared by portals and offline active flags. FastAPI authorizes activity ownership and roster access, then invokes service-only transactional functions. Each mutation locks activity before student work, rechecks eligibility, and commits Return/release/pin/deadline changes atomically. Upload record/finalization and manual-rubric writes follow the same lock order. Image processing and Storage calls occur outside these short database locks; the in-process CV/CNN deployment is unchanged.

New results are drafts. Parent upload responses omit measurement content (`measurement: null`), and both score-table parent policies require release. Existing results receive a release timestamp during migration. Changed manual rubric bands reset release; returned rubric history is preserved. Parent activity metadata remains readable for their own child's historical submissions after targeting or section changes.

**Rejected submissions are persisted, not discarded.** A submission that fails the quality gate still creates a `submission` row with `status = 'rejected'` and a failure reason, keeping the rejected image and reason for later analysis (e.g. "X% of Phase 1 uploads were rejected for blur" — real, citable usability data for the ISO/IEC 25010 writeup, not something bolted on after the fact).

---

## 7. File Storage

Private Supabase Storage bucket, access controlled by Storage-level RLS policies that mirror the same `auth.uid()`-based rules as the database (a teacher can fetch images for students on their roster; a parent only their own child's). No signed URLs, no public bucket — this is a deliberate call given RA 10173: these are real children's names and handwriting, and "unguessable URL" is not access control.

What's stored per submission: **the original uploaded photo only.** The Phase 2 diagnostic overlay (baseline drift line, spacing/size highlight boxes) is *not* a second baked image — its coordinates are stored as JSON on the `measurement` row, and the frontend renders it as an SVG layer on top of the original photo at view time. This roughly halves storage usage per submission and keeps the overlay flexible (togglable annotation types, no quality loss at zoom).

The CNN model artifact also lives in Storage (a separate, private location from submission images) — see §9.

**Deletion cleanup:** single and batch submission deletion use the service-role client to remove photos from `submission-images` first, then issue one `submission` DELETE. Migration `0019_submission_cascade_delete.sql` makes the dependent `measurement` and `manual_score` deletions part of that same atomic Postgres statement. Any Storage error stops the operation before database deletion. If Storage removal succeeds but the database statement is rejected, the records remain with potentially missing photos; repeating the deletion safely accepts already-absent photos. A lost database response can leave the commit outcome unknown to the caller; retrying returns `404` for an already-deleted single submission or ignores absent rows in a batch. Success requires acknowledgment of both stages. Storage and Postgres are not one transaction, and no background recovery is provided. This prevents discarding photo references after a Storage error; it does not repair photos orphaned by earlier versions.

---

## 8. Submission Processing Pipeline (synchronous)

Per the PRD, processing is synchronous — the teacher/parent waits in the same session, no background job queue at pilot scale. Flow, on `POST` to the submission endpoint:

1. **Upload received & hardened** — image bytes POSTed directly to FastAPI (not client-uploaded to Storage first). Before anything else touches the file: magic-byte file-signature validation, a decompression-bomb pixel-dimension cap at decode time, and unconditional EXIF metadata stripping (GPS especially) — see SECURITY.md §4 for the full rationale and specifics; these are security/privacy controls, not data-quality checks, so they run ahead of the quality gate below rather than as part of it. FastAPI then writes the hardened original to Storage using the service-role key as part of this same request.
2. **Quality gate** (cheap, runs next, before anything expensive):
   - Blur check (Laplacian variance)
   - Brightness/contrast range check
   - Minimum resolution check
   - **Fails fast** with a specific error if any check doesn't pass (e.g. "Image too blurry — please retake"); submission row is saved with `status = 'rejected'` and the reason. Nothing further runs.
3. **Preprocessing, guide-line detection, scale normalization & deskew** — grayscale conversion, median blur, morphological background illumination normalization, Otsu threshold, 3-line guide detection + faint ruling recovery/interpolation, scale normalization to 64px unit height, and deskewing.
4. **Target-aware segmentation & script validation** — line/word segmentation with bimodal log-space gap thresholding, bidirectional word reconciliation (with optional SimpleHTR tie-breaker), off-guideline check, word-count gate, and cursive connectivity validation.
5. **OpenCV feature extraction & stroke tracing** — slant uniformity (`lsd_stems_shear_v5`), spacing (with chasm filtering and single-word N/A), ligature-preserving baseline alignment, asymmetric core-zone size consistency, and vector stroke SVG path extraction (`app/cv/tracing.py`). All spatial measurements stay in **relative/normalized units**.
6. **SimpleHTR transcription, word alignment & CTC letter zoning** — `app/ml/htr.py` transcribes word crops for `detected_text`/`transcription_similarity`/casing notes (non-rejecting annotation) and runs CTC Viterbi forced alignment (`ctc_forced_align`) with `app/cv/alignment.py` and `app/cv/tracing.py` for per-letter zones.
7. **CNN inference & score computation** — MobileNetV2 Stage 2 regression head scores word letter formation (`app/ml/inference.py`), then the active `ScoreProvider` (`ManualScoreProvider` or `CalibratedScoreProvider`) computes criterion & composite scores (see §10).
8. **Diagnostic overlay & response** — `generate_diagnostic_overlay(raw_output)` (`app/diagnostic/engine.py`) builds interactive SVG overlay JSON unconditionally in both scoring modes; `submission` row is updated to `status = 'completed'` (new results stay drafts until released).

**Why the quality gate matters here specifically:** Clean captures protect both live classroom diagnostic accuracy and research/calibration datasets. Failing fast on blur, low light, missing guidelines, non-cursive print, or mismatched word counts avoids generating misleading scores.

**Why no physical scale marker (ruler/ArUco marker) on the worksheet:** measurements stay in units relative to a fixed reference already printed on the page — specifically the detected baseline-to-midline guide-line distance (`CV_PIPELINE.md` §6.5) — rather than converting to absolute mm. This eliminates camera-distance variance without requiring a physical calibration marker.

---

## 9. CV/CNN & HTR Module

Both the fine-tuned MobileNetV2 CNN (`writewise-model.keras`) and the SimpleHTR CTC model (`simplehtr_iam.keras`) are **not committed to git.** They are stored in private Supabase Storage (`MODEL_STORAGE_BUCKET`), downloaded at FastAPI startup with atomic local disk caching (`backend/app/ml/cache.py` under `backend/.cache/models/`), and kept resident in memory for the life of the single Uvicorn worker.

- **CNN fail-loud rule:** If `MODEL_ARTIFACT_PATH` is configured and fails to download/load, startup crashes loudly. If unset (or `ENVIRONMENT=test`), deterministic stub mode activates across environments.
- **HTR non-fatal fallback:** If `HTR_MODEL_ARTIFACT_PATH` is unset or fails to load, `app/ml/htr.py` falls back to stub mode so core CV/CNN scoring remains available (see ADR 0003).

---

## 10. Scoring Engine & the Phase 1 → Phase 2 Transition

A single backend interface, `ScoreProvider`, has two interchangeable implementations behind `SCORING_ENGINE=manual|calibrated`:

- **`ManualScoreProvider`** (Phase 1 mode) — leaves automated scores null and relies on teacher-entered manual rubric ratings (`manual_score`).
- **`CalibratedScoreProvider`** (active production mode) — applies empirically calibrated penalty curves (with C1 hyperbolic tail floor `MIN_CV_CRITERION_SCORE = 5.0` and nullable spacing/slant handling) to CV measurements and CNN letter formation scores.

Both providers and `public.manual_score` are retained in the production codebase: calibrated scoring is active in production (`SCORING_ENGINE=calibrated`), teacher manual-score UI entry is gated when calibrated mode is active, and historical manual scores remain preserved for calibration audit exports and gradebook fallback (`app/scoring/gradebook.py`).

---

## 11. Frontend Architecture

- **Single Next.js 16 app**, one Vercel deployment serving public routes (`/`, `/login`, `/signup`, `/accept-invite`, `/auth/callback`, `/reset-password`, `/privacy`, `/terms`) alongside authenticated `(teacher)` and `(parent)` route groups.
- **Role-based middleware (`frontend/middleware.ts`)** enforces public/authenticated boundaries and prevents cross-role route access.
- **TanStack Query (React Query)** serves as the unified data-fetching and cache layer for direct Supabase reads, caller-RLS RPCs, and FastAPI calls. UI controls follow a strict shadcn/ui (`base-luma` / `@base-ui/react`) policy with Base UI Toast notifications.

---

## 12. API Conventions

**Error responses** use a standardized JSON envelope for every error, including FastAPI/Pydantic's default validation errors (normalized into the same shape via custom exception handlers in `backend/app/main.py`):

```json
{
  "error": {
    "code": "QUALITY_GATE_BLUR",
    "message": "Image is too blurry — please retake the photo.",
    "details": {}
  }
}
```

The frontend branches on `error.code`, never on parsing `message` text.

---

## 13. Testing Strategy

See **TESTING.md** — the single source of truth for unit tests, integration tests, RLS tests, upgrade proofs, security tests, manual QA, and checklists.

---

## 14. CI/CD

GitHub Actions (`.github/workflows/ci.yml`) is a **required merge gate** on every PR and push to `main`, running:
- `ops/email-dispatch` Node 24 caller unit tests + disabled-mode Docker container verification
- Frontend `npm run lint` (ESLint) and `npx tsc --noEmit`
- Backend `uv run ruff check .`
- Ephemeral local Supabase stack (`supabase start` / `db reset --local`) with **8 legacy migration upgrade proofs**
- Generated contract drift checks (`frontend/types/api.ts` and `frontend/types/database.ts`)
- Full backend `uv run pytest` suite (API, RLS, CV, ML, scoring, diagnostic, unit, core)
- `supabase db advisors --local --type security --level warn --fail-on error`

Actual deployment is handled natively by Vercel (frontend) and Railway (backend + optional email timer) on push to `main`.

---

## 15. Logging & Observability

Standard Python application logging (`logging.getLogger(__name__)`, plain text format strings written to stdout and captured by Railway's log viewer) records opaque `student_id`/`submission_id` identifiers, quality-gate pass/fail codes, stage timings, and errors — never `full_name`, raw image bytes, or child-identifiable measurements. No third-party APM/error tracker (e.g., Sentry) is used.

---

## 16. Data Privacy & Export

- Real student names are stored in-app for practical teacher/parent use, access-restricted by RLS.
- **Anonymization happens only at export time**, via a standalone offline script (`research/export_dataset.py`, versioned in the repo) run locally with the service-role key.
- Public `/privacy` and `/terms` pages (`docs/LEGAL_PAGES.md`) document RA 10173 data handling, sub-processors, and assistive assessment boundaries.

---

## 17. Operational Notes & Revisit List

Resolved from earlier drafts: teacher & parent self-service signup with role immutability (`0021`), relative-unit scale normalization (`pipeline.py`), and Stage 2 calibration (`writewise-model.keras`) are implemented and verified. Remaining operational items:
- **Parent email reliability (§5):** Invite delivery depends on parent email access; teachers can resend invites or link self-registered parent accounts.
- **Optional hosted email timer (§20):** Code, retirement migration, and Railway container are merged and CI-verified; outbound classroom email remains off (`EMAIL_DISPATCH_ENABLED=false`) until hosted timer/inbox smoke is authorized.

---

## 18. Diagnostic Engine

The diagnostic engine (`backend/app/diagnostic/`) is a pure-functional Python module that transforms raw CV/ML pipeline measurements (CV_PIPELINE.md §8, ML_PIPELINE.md §11) into the human-readable feedback rendered in both Teacher and Parent portals. It is intentionally separated from signal processing (`app/cv/`) and scoring (`app/scoring/`) — it consumes their outputs but never modifies them.

**Module structure:**

```
backend/app/diagnostic/
├── __init__.py
├── models.py      # Pydantic models for typed overlay/annotation shapes
├── rules.py       # threshold-to-band mapping, coaching tip selection
└── engine.py      # generate_diagnostic_overlay(raw_output) → overlay JSON
```

**How it fits:** the submission-upload endpoint (`app/api/submissions.py`) calls `generate_diagnostic_overlay()` synchronously after scoring completes, persisting the result as the `measurement.overlay` JSON field (DATABASE.md §8). The frontend reads this field via direct Supabase reads (RLS-gated) and renders it as an interactive SVG overlay — no additional API call needed.

**Design rationale:** keeping diagnostic logic as a deterministic function with its own typed models (not inline in the API handler or mixed into CV code) means the overlay output is independently testable and the coaching-tip rules can evolve without touching pipeline or scoring code.

## Notification scheduling — Phase 3 Slice 3

Coursework writes insert their notifications within the existing authorized service-only RPC transaction. Private delivery receipts enforce idempotency across retries and submission deletion. The public table is read through recipient RLS; names/titles resolve through their existing RLS reads. FastAPI provides the individual/all-read mutations.

Deadline checks run inside Postgres through one named pg_cron job every 15 minutes. They use a private JWT-independent assignment lookup, current roster membership, effective due dates, shared active-attempt selection, and activity-first locks. This introduces scheduled work for notifications; CV/CNN processing retains its synchronous, in-process, single-worker contract. No service process, HTTP dispatcher, or email worker is added.

The client polls notifications every 60 seconds in foreground. Account-scoped cache keys/cancellation, serialized cursor pagination, and token-bound read mutations keep concurrent refreshes and account switches coherent. Design decisions and alternatives are in [ADR 0005](adr/0005-transactional-notifications-and-scheduling.md).

### Phase 3 Slice 4 — Transactional email outbox

Eligible notification writes enqueue email in the same Postgres transaction. The existing FastAPI service runs committed async PostgREST operations: claim, prepare current recipient/eligibility, reserve a fixed fingerprint, send through Resend, finalize. No database lock spans the provider request. Each invocation has a 20-second total budget, at most ten claims, two-second RPC deadlines and a five-second total provider deadline. The CV/CNN pipeline stays in process with one Uvicorn worker.

Stable `writewise-email/<outbox UUID>` keys and payload digests support recovery after uncertain provider acceptance. Two-minute leases recover abandoned claims; token rotation makes reservation single-use. The three-attempt/one-hour bound limits retries, not billing. Email provider/quota failures do not prevent coursework or in-app notification operations. See DATABASE §17 and the [approved email design](superpowers/specs/2026-11-03-phase3-email-notifications-design.md).

The external timer replacement lives in `ops/email-dispatch`: a dependency-free
Node 24 process starts every five minutes, sends one authenticated `{}` POST to
the existing FastAPI endpoint and exits. Railway uses this separate directory
and minimal image, not the backend Procfile or model dependencies. Only backend
origin and dispatch secret are supplied; Supabase/Resend keys remain in FastAPI.
Caller timeout is 30 seconds, maximum response 16 KiB, redirects/retries are
disabled, and only fixed codes/validated counts reach output. Backend semantics,
20-second/10-row bounds, model ownership and the single Uvicorn worker remain.

Migration `20261112094548_retire_database_email_dispatch.sql` removes only the old
email job/helper. Deadline pg_cron and unrelated jobs/extensions/data remain.
Supabase-managed net grants are no longer an activation prerequisite: no email
dispatch credential enters that queue. Browser Data API exposure and business
RLS/service-only RPCs remain tested. Runtime activation and hosted timer/inbox
verification are separate from code CI. See the [replacement design](superpowers/specs/2026-11-12-phase3-email-scheduler-replacement-design.md).

---

## 19. Phase 3 Slice 5 — Coursework Gradebook Calculations

Gradebook reads pass through FastAPI for shared business calculations. A request-scoped `httpx` client forwards the verified caller's exact JWT and public Supabase key to one caller-rights fact RPC; it never mutates or reads through the global service session. One coherent RLS snapshot feeds `ScoreProvider` recorded-source resolution and `Decimal` conversion, then one assembler supplies teacher JSON, released-only parent JSON, and class-record CSV. Assessment history and coursework publication remain independent.

Authorized writes use service-only transaction functions with activity-first serialization. Revision/fingerprint checks prevent publication of unseen work and hide stale grades even after an offline source change missed synchronization. Account/child-scoped browser transports verify identity around response parsing; inactive accounts explicitly suppress rendered books/dialogs as well as clearing caches. No worker, queue, microservice, or phase-specific scoring branch is introduced.

---

## 20. Phase 3 Slice 6 — Private Submission Conversations

The browser reads conversations directly through two caller-RLS `SECURITY INVOKER` RPCs using a request-scoped client bound to the verified submitted JWT. Its token callback is fixed for that operation; it has no persistent/refreshing auth state. Account/token/abort checks surround transport and response parsing. React Query separates accounts and work pairs, refreshes retained history from the head, and clears private bodies on denied reads or account changes. The same notification rows drive bell counts and batched gradebook unread indicators.

Writes pass through FastAPI's actual owner/current-parent/author prechecks into service-only SQL transactions that recheck after activity/work lock waits. No comment read is elevated through the backend. Comment text stays only in authorized thread responses/storage; write responses, notification receipts, and alerts contain metadata. Posting/fanout is atomic and in-app only. Gradebook cells/totals/CSV and research exports remain academic data only.

---

## 21. Phase 4 — Student Avatars & Growth Badges

- **Student avatars (`GET /api/avatars`, `PATCH /api/students/{id}/avatar`):** Static stationery SVG portraits live in `frontend/public/avatars/` (16 ordered assets + `"auto"` deterministic fallback). Teachers update avatars via FastAPI roster authorization; linked parents update their own child's avatar through the transactional `update_linked_student_avatar` RPC (`20261128164739_phase4_student_avatars.sql`).
- **Growth badges (`public.student_badge`):** Ten developmental milestones (`badge_type` enum) are evaluated transactionally inside Postgres on rubric/score release (`20261201105709`–`20261201160341`), persisting idempotent badge rows and emitting `badge_earned` in-app notifications. Browsers read badges directly under RLS; no client-side write path exists.
