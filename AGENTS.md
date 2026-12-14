# AGENTS.md

Operating instructions for any AI coding agent (Claude Code, Cursor, Codex, etc.) working in this repository. This file is agent-facing and intentionally lean — depth and rationale live in the companion docs under `docs/` below; this file tells you what to run, what not to break, and where to look next.

---

## 1. Project Snapshot

**WriteWise** — a web-based system using OpenCV + a fine-tuned MobileNetV2 CNN to assess uploaded cursive handwriting worksheets against five criteria (letter formation, size consistency, spacing, slant uniformity, baseline alignment), generate explainable diagnostic feedback, and track a student's progress over time. Teacher and parent portals; no student login (students are minors, paper-only interaction).

Built across four phases (full detail: `docs/PRD.md` §5 and `IMPLEMENTATION_STATUS.md`):
- **Phase 1** — teacher tooling, class sections, raw CV measurement display, manual rubric-score entry (collected paired pilot data for calibration).
- **Phase 2** — calibrated auto-scoring (`CalibratedScoreProvider`), diagnostic overlay & dynamic writing tips, parent portal, progress dashboards.
- **Phase 3** — classroom-style activities: section/student targeting & deadlines, Return & Release lifecycle, in-app notifications, optional email dispatch infrastructure (`ops/email-dispatch/`, off by default), points & gradebook (with CSV export), and private per-submission comments.
- **Phase 4** — student avatars, Growth badges (10 badges + 5 avatar frame tiers), interactive cursive guide with custom Word Preview, expert-validated 5×4 rubric descriptors, and public legal pages (`/privacy`, `/terms`).

Team: Ryan Christopher B. Estoque, John Lawrence V. Monleon, James David B. Asoy, Saara Eliana G. Ibag — Holy Cross of Davao College, BSIT. **Final defense completed and defended (December 2026); the system is production-ready with ongoing UI/CV polishes.**

**Current build status is not tracked in this file.** Check `IMPLEMENTATION_STATUS.md` for verified milestones and open operational gates (such as optional hosted email timer activation) before assuming either.

---

## 2. Repo Map

```
writewise/
├── frontend/               # Next.js 16 app (app/, components/, hooks/, lib/, public/, types/) — Vercel deploy target
├── backend/
│   ├── app/
│   │   ├── api/             # FastAPI route handlers, request/response contracts, auth deps (deps.py)
│   │   ├── comments/        # private per-submission comment domain logic & repository
│   │   ├── core/            # config.py, image_hardening.py, supabase.py (global error handlers in main.py)
│   │   ├── cv/              # OpenCV pipeline, quality gate, guide lines, reconciliation, features, tracing
│   │   ├── diagnostic/      # diagnostic overlay engine (measurement → feedback & overlay geometry)
│   │   ├── email/           # classroom email outbox queue, Resend provider, privacy-safe templates
│   │   ├── gradebook/       # points gradebook assembly, RLS caller-JWT queries, CSV export
│   │   ├── ml/              # CNN inference, SimpleHTR text recognition & CTC alignment, model cache/loaders
│   │   └── scoring/         # ManualScoreProvider, CalibratedScoreProvider, gradebook score resolution
│   └── tests/               # pytest suite (api/, core/, cv/, diagnostic/, migrations/, ml/, rls/, scoring/, unit/)
├── ops/
│   └── email-dispatch/      # dependency-free Node 24 scheduled HTTP caller for Railway cron
├── supabase/migrations/     # versioned SQL — schema + RLS + Storage policies + RPCs
├── docs/                    # companion specifications, ADRs (docs/adr/), and research notes
├── training/                # offline CNN & HTR training notebooks/scripts/artifacts (never deployed)
├── research/                # offline scripts (dataset export, correlation analysis, score maintenance, dev seeding)
├── scripts/                 # repository utility scripts
└── .github/workflows/       # CI (test-gating only, not deploy)
```

No workspace tooling (no Turborepo/pnpm workspaces) — `frontend/` and `backend/` are independently deployed apps, not a shared package boundary.

---

## 3. Setup & Commands

No Docker needed locally — dev connects directly to the hosted `writewise-dev` Supabase project.

```bash
# Frontend (Node 24)
cd frontend
npm install
cp .env.local.example .env.local     # fill in dev-Supabase values
npm run dev                          # http://localhost:3000

# Backend (separate terminal)
cd backend
uv python pin 3.13                   # one-time
uv sync
cp .env.example .env                 # fill in dev-Supabase values
uv run uvicorn app.main:app --reload # http://localhost:8000, docs at /docs

# Regenerate types — required after any migration or backend API change
supabase gen types typescript --project-id <dev-project-id> > frontend/types/database.ts
npx openapi-typescript http://localhost:8000/openapi.json -o frontend/types/api.ts
```

Lint/format: `uv run ruff check .` (backend), `npm run lint` / `npx eslint .` (frontend). Full setup rationale → `docs/TECH_STACK.md` §9.

---

## 4. Code Conventions

- **TypeScript:** `strict: true`, kept strict — don't relax it. ESLint (flat config, `eslint-config-next`) + Prettier.
- **Frontend UI (shadcn-first):** Always use installed shadcn/ui primitives from `@/components/ui/*` (`base-luma` / Base UI) before writing raw HTML controls (`<button>`, `<input>`, `<label>`, `<fieldset>`, `role="radiogroup"`, `role="progressbar"`, `role="alert"`, `animate-pulse` loaders, `Loader2 animate-spin`) or bespoke styled wrappers. Compose with `Button`, `InputGroup`, `Field`/`FieldGroup`/`FieldSet`, `ToggleGroup`, `Checkbox`, `Alert`, `Badge`, `Collapsible`, `Progress`, `Spinner`, `Skeleton`, `Separator`, `Card`, `Empty`, etc. Exceptions: native `<input type="file">` mobile capture inputs, SVG diagnostic overlay layers, and custom canvases.
- **Python:** ruff for lint *and* format (replaces black/isort/flake8). Pydantic v2 + `pydantic-settings` for typed env config.
- **API errors:** every error response uses the envelope `{ error: { code, message, details } }`. Frontend branches on `error.code` only — never on `message` text. Adding a new error path means adding its code to `docs/API_SPEC.md` §2.4's catalog.
- **DB schema:** SQL-first — migrations are `.sql` files in `supabase/migrations/`, the single source of truth. No ORM-owned migrations, no dashboard-only schema edits.
- **API types:** generated, not hand-maintained — `openapi-typescript` from FastAPI's OpenAPI schema, `supabase gen types` from the live DB schema.

Full detail → `docs/TECH_STACK.md`, `docs/API_SPEC.md` §2.

---

## 5. Testing Requirements

Run checks scoped to what you actually touched — don't reflexively run the full suite for a copy change.

- **Always:** `uv run ruff check .`, `npx eslint .`, `npx tsc --noEmit`.
- **Backend logic changed** (`app/cv/`, `app/diagnostic/`, `app/ml/`, `app/scoring/`, `app/comments/`, `app/email/`, `app/gradebook/`, `app/core/`): run the relevant `uv run pytest` module.
- **External email timer changed** (`ops/email-dispatch/`): run `node --test ops/email-dispatch/dispatch.test.mjs`.
- **`app/api/`, `app/scoring/`, `app/gradebook/`, `app/comments/`, or a migration changed:** spin up the ephemeral stack and run the full suite — `supabase start` → `supabase db reset --local` → `uv run pytest` → `supabase stop`. This mirrors CI exactly (`docs/TESTING.md` §3.1, §3.3).
- **Migration added/changed:** regenerate types (§3 commands above) in the same commit; CI enforces drift checks on `frontend/types/database.ts` and `frontend/types/api.ts`.
- **Frontend utility logic changed:** run `node --test frontend/lib/utils/*.test.mjs` (30 tests covering activity review, attempt selection, and dynamic writing tips). For UI changes, do a manual pass against the relevant flow in `docs/DESIGN.md` and note it in the PR description (`docs/TESTING.md` §7).
- CNN inference is stubbed in tests (`ENVIRONMENT=test`) — you never need the real model artifact locally. Details → `docs/TESTING.md` §3.2.

Full detail → `docs/TESTING.md`.

---

## 6. Hard Rules — Non-Negotiables

1. Never bypass RLS from browser/frontend code. The service-role key is held only by the backend FastAPI service (which enforces application-level authorization in Python before every write) and authorized offline research scripts (`research/export_dataset.py`, `research/backfill_scores.py`, `research/reset_scores.py`, and manual backup scripts) — it must never be bundled into or exposed through the client.
2. Frontend branches on `error.code`, never on `error.message` text.
3. EXIF stripping (GPS, timestamp, device info) is unconditional on every path that writes an image to Storage. Never make it conditional or skip it.
4. Logs may only contain opaque `student_id`/`submission_id` + pipeline metadata. Never `full_name`, raw image bytes, or measurement values tied to an identifiable child.
5. Magic-byte file-signature check and decode-time pixel-dimension cap must run before Pillow/OpenCV touches an uploaded file — ahead of the quality gate.
6. Schema changes are versioned SQL migrations only. No dashboard-only edits, no ORM-owned migrations. Regenerate types in the same PR.
7. Scoring logic changes go through the `ScoreProvider` abstraction behind the `SCORING_ENGINE` config flag — never hardcode a phase-specific branch elsewhere in the API/frontend contract.
8. Prod (`writewise-prod`) is touched only by the two named key-holders, only for debugging/export/incident-response. Everyone else works against `writewise-dev` seeded data.
9. Rejected submissions (failed quality gate or post-segmentation mismatch) are persisted as a `Submission` row with status `rejected` + reason — never silently discarded.
10. No automated dependency bots. Updates are manual and deliberate.
11. Dataset export/anonymization happens only via `research/export_dataset.py`, and score maintenance via `research/backfill_scores.py` or `research/reset_scores.py`, run locally with the service-role key — never an in-app endpoint, never ad hoc SQL.
12. No app-level rate limiting in FastAPI — auth endpoints rely on Cloudflare Turnstile and Supabase Auth rate limits; FastAPI pilot-scale rate limiting remains an accepted non-goal, not a gap to opportunistically "fix."
13. The CNN model loads from Supabase Storage at container startup (with local disk caching in `backend/.cache/models/`). Never bundle it in git. If `MODEL_ARTIFACT_PATH` is configured, a failed load must crash startup loudly, not degrade silently. When `MODEL_ARTIFACT_PATH` is empty/unset (or `ENVIRONMENT=test`), the backend activates stub mode across environments. *(The HTR model (`app/ml/htr.py`) follows a non-fatal fallback: if `HTR_MODEL_ARTIFACT_PATH` is empty or fails to load, it falls back to stub mode because HTR transcription/zoning is an enhancement, not core scoring functionality. See `docs/adr/0003-htr-and-target-text-verification.md`.)*
14. The CV/CNN pipeline stays in-process inside the single FastAPI service — never split into a separate microservice.
15. Single Uvicorn worker only — never add multi-worker (would duplicate the resident CNN model in memory).

---

## 7. Where to Look

| Task involves... | Consult |
|---|---|
| Product scope, roles, phased roadmap | `docs/PRD.md` & `PRODUCT.md` |
| System design, data-access pattern, deploy targets, CI | `docs/ARCHITECTURE.md` |
| Screens, visual system, copy voice | `docs/DESIGN.md` (flows/specs) & `DESIGN.md` (tokens) |
| Public privacy policy & terms pages | `docs/LEGAL_PAGES.md` |
| OpenCV quality gate, preprocessing, segmentation, feature extraction | `docs/CV_PIPELINE.md` |
| CNN model, training regimen, HTR, inference | `docs/ML_PIPELINE.md` |
| Spearman calibration, scoring formulas, thresholds | `docs/CALIBRATION_SCORING_GUIDE.md` |
| Schema, RLS policies, Storage policies | `docs/DATABASE.md` |
| Endpoints, request/response shapes, error codes | `docs/API_SPEC.md` |
| Exact versions, package managers, local dev setup | `docs/TECH_STACK.md` & `docs/QUICKSTART.md` |
| Threat model, secrets, RA 10173, PII rules | `docs/SECURITY.md` |
| Test strategy, CI mechanics, QA checklists | `docs/TESTING.md` |
| Platform setup, env vars, rollback, email timer rollout | `docs/DEPLOYMENT.md` & `ops/email-dispatch/README.md` |
| Architecture Decision Records | `docs/adr/` |
| What's actually built, verified, and pending rollout | `IMPLEMENTATION_STATUS.md` |

---

## 8. Git / PR Workflow

- **Trunk-based:** short-lived feature branches off `main`, PR + Vercel preview + CI, merge straight to `main`. No `develop`/staging branch (`docs/DEPLOYMENT.md` §3).
- **Conventional Commits:** `feat:`, `fix:`, `docs:`, `chore:`, `refactor:`, `test:` prefixes.
- **PR description** should name what changed, which doc section it implements (e.g. "docs/CV_PIPELINE.md §5.2 word segmentation"), and how it was tested (per §5 above).
- **CI** (GitHub Actions) is a required merge-gate — `ops/email-dispatch` Node tests & disabled container check, frontend lint/type-check, backend ruff, ephemeral Supabase stack with 8 legacy migration upgrade proofs, OpenAPI & database type drift checks, full backend pytest, and `supabase db advisors` security gating. It does not deploy; Vercel/Railway deploy natively on push to `main`.

---

## 9. Definition of Done

- [ ] Lint clean (`ruff` / `eslint`) and `tsc --noEmit` passes.
- [ ] If backend logic changed: the relevant `pytest` module passes locally.
- [ ] If `app/api/`, `app/scoring/`, `app/gradebook/`, `app/comments/`, or a migration changed: full `pytest` suite passes against the ephemeral Supabase stack.
- [ ] If a migration or API contract changed: types (`frontend/types/database.ts`, `frontend/types/api.ts`) regenerated and committed in the same PR.
- [ ] If frontend-only: utility unit tests (`node --test frontend/lib/utils/*.test.mjs`) pass and manual QA pass against the relevant `docs/DESIGN.md` flow is noted in the PR.
- [ ] No rule in §6 violated.
- [ ] Commit messages follow Conventional Commits; PR description names the doc section implemented and how it was tested.
