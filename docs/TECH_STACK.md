# WriteWise — TECH_STACK.md

**A Computer Vision and CNN-Based Diagnostic Cursive Handwriting Assessment and Progress Monitoring System**

- **Document type:** Internal engineering operational reference (companion to PRD.md, ARCHITECTURE.md, DESIGN.md, CV_PIPELINE.md, ML_PIPELINE.md, DATABASE.md, API_SPEC.md, SECURITY.md, TESTING.md, DEPLOYMENT.md)
- **Team:** Ryan Christopher B. Estoque, John Lawrence V. Monleon, James David B. Asoy, Saara Eliana G. Ibag
- **Status:** Production (Post-Defense, December 2026)
- **Scope:** the concrete, operational half of "what runs this system" — exact version pins, package managers, linting/formatting tools, dependency management, environment-variable conventions, and a literal getting-started setup. This document answers **"what exact command do I run."** For **"why is it structured this way,"** see `ARCHITECTURE.md` — repo layout, CI/CD philosophy, data-access patterns, and testing strategy are not repeated here.

---

## 1. Toolchain at a Glance

| Layer | Choice | Version |
|---|---|---|
| Node.js | — | **24 (Active LTS)** |
| Frontend package manager | — | **npm** |
| Python | — | **3.13** (`.python-version`) |
| Backend dependency manager | — | **uv** (also manages the Python interpreter itself — no pyenv) |
| Frontend framework | Next.js | **16** (`16.2.12`) |
| UI library | React | **19** (`19.2.4`) |
| CSS framework | Tailwind CSS | **v4** |
| Component library | shadcn/ui (`base-luma`) | `shadcn@^4.16.1` + `@base-ui/react@^1.6.0` |
| Backend framework | FastAPI | **`0.141.1`** (`>=0.141.1`) |
| Validation | Pydantic | **v2** (`2.13.4`) + `pydantic-settings` (`2.15.0`) |
| Computer Vision | OpenCV | `opencv-python-headless` (`5.0.0.93`) |
| Machine Learning | TensorFlow/Keras | `tensorflow` (`2.21.0`) |
| Database/Auth/Storage | Supabase | Postgres 17 (CLI `2.115.0` in CI) |
| Auth abuse protection | Cloudflare Turnstile | `@marsidev/react-turnstile` (`^1.6.3`) |
| Optional transactional email | Resend | via `httpx` + `ops/email-dispatch` (Node 24) |
| Frontend lint/format | ESLint (flat config) + Prettier | — |
| Backend lint/format | ruff | `0.16.2` |
| Frontend type-safety (API) | `openapi-typescript` (invoked via `npx`) | `7.13.0` in CI |
| Frontend type-safety (DB) | `supabase gen types typescript` | — |
| IDE | Antigravity (VS Code-based) | — |
| Deployment | Vercel (frontend) / Railway (backend + optional email timer) | — |

**Why these pins matter:** TensorFlow 2.21 supports Python 3.13 (not yet 3.14), and Next.js 16 + Node 24 keep the production stack on active LTS support lines.

---

## 2. Frontend Stack

### 2.1 Core

- **Next.js 16**, App Router, **React 19**. Next.js 16 requires React 19 — these are not independent choices.
- `frontend/next.config.ts` enables `experimental: { viewTransition: true }`, remote image patterns (`**.supabase.co`, `127.0.0.1`, `localhost`), and `/api/:path*` rewrites to the FastAPI backend. (React Compiler is **not** enabled.)
- **Note:** Next.js 16 **removed `next lint` entirely**. Linting is no longer bundled or run automatically during `next build` — see §4.1.

### 2.2 Package Manager — npm

Standard `npm install` / `npm run <script>`. No pnpm/yarn — chosen for zero learning-curve tax across a 4-person team, at the cost of npm's usual (here, harmless-at-this-scale) phantom-dependency looseness.

```bash
cd frontend
npm install
npm run dev
```

### 2.3 Node.js Version — 24 (LTS)

Standardized on **Node.js 24 (Active LTS)** across local dev, `.github/workflows/ci.yml`, Vercel, and `ops/email-dispatch` (no `.nvmrc` or `package.json#engines` pin is currently committed). Verify with `node -v`.

### 2.4 TypeScript — strict mode

`strict: true` in `tsconfig.json` — this is Next.js's own scaffolded default; **do not relax it**. Strict mode is what actually makes §5's generated types (from both Supabase and FastAPI's OpenAPI schema) worth having — loosening it would let real frontend/backend type mismatches silently slip through despite the generation machinery being in place.

### 2.5 CSS — Tailwind CSS v4

Not just "the newer version" — shadcn/ui's Tailwind v4 integration is built specifically around the `@theme inline` directive and CSS variables, which is exactly the CSS-variable token architecture DESIGN.md already locked in (band-color gradient, dark-mode-ready token structure). Tailwind v4 is also required for the React 19 build of shadcn/ui components.

```bash
npm install tailwindcss @tailwindcss/postcss
npx shadcn@latest init
```

### 2.6 Key Frontend Dependencies

| Package | Purpose |
|---|---|
| `@base-ui/react`, `shadcn`, `@shadcn/react` | Base UI (`base-luma`) accessible component primitives, including app-wide Base UI Toast (`components/ui/toast.tsx`; `sonner` is not used) |
| `@tanstack/react-query` | Unified data-fetching layer for direct Supabase reads, caller-RLS RPCs, and FastAPI calls (`ARCHITECTURE.md` §11) |
| `@supabase/supabase-js`, `@supabase/ssr` | Direct RLS-gated reads, cookie-backed SSR/middleware Auth |
| `@marsidev/react-turnstile` | Cloudflare Turnstile bot protection on `/login`, `/signup`, and `/reset-password` |
| `react-hook-form`, `@hookform/resolvers`, `zod` | Schema-validated forms across portals and auth |
| `recharts` | Trend charts, dashboard visualizations |
| `date-fns` | Date formatting and deadline helpers |
| `lucide-react` | Icon set (matches shadcn/ui default pairing) |
| `tw-animate-css` | CSS keyframe utilities (`framer-motion` is **not** installed or used) |

*(Note: `openapi-typescript` is not installed in `devDependencies`; it is invoked ad hoc via `npx --yes openapi-typescript@7.13.0` as in CI.)*

---

## 3. Backend Stack

### 3.1 Core

- **Python 3.13** — the newest version TensorFlow (2.21) officially supports. Python 3.14 is not yet TensorFlow-compatible; do not upgrade past 3.13 until TensorFlow ships official 3.14 wheels.
- **FastAPI** (`0.141.1`, `>=0.141.1`) on **Pydantic v2** (`2.13.4`).
- **`pydantic-settings`** (`2.15.0`) for typed environment-variable configuration.

### 3.2 Dependency & Python Version Manager — uv

`uv` handles **both** package management and Python interpreter management — no separate `pyenv`, one fewer tool for each teammate to install and keep updated.

```bash
cd backend
uv python pin 3.13   # writes .python-version
uv sync               # installs from pyproject.toml + uv.lock
uv run uvicorn app.main:app --reload   # local dev
```

`pyproject.toml` is the single source of truth for backend dependencies; `uv.lock` is committed for reproducible installs across all 4 machines and Railway's build.

### 3.3 Computer Vision — `opencv-python-headless`

Not `opencv-python`. Railway's container has no display server (no X11) — the full package bundles GUI bindings (`cv2.imshow`, Qt libraries) that pull in system dependencies which frequently fail to build or bloat the image in headless environments. CV_PIPELINE.md's pipeline is server-side feature extraction only (grayscale, thresholding, Hough transforms, segmentation) — no GUI dependency to lose.

```bash
uv add opencv-python-headless
```

### 3.4 Machine Learning — TensorFlow/Keras

Install the latest TensorFlow release compatible with Python 3.13 (check `pip index versions tensorflow` or the PyPI classifiers at install time — TensorFlow's Python-version support lags behind new Python releases by design, so this is worth a quick verification before each fresh environment setup rather than assuming). See ML_PIPELINE.md for the MobileNetV2 backbone and training regimen.

### 3.5 Backend Server Process — single Uvicorn worker

```bash
# production (Railway start command — nixpacks.toml / Procfile)
uv run uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}
```

**No Gunicorn, no multi-worker setup.** `ML_PIPELINE.md` keeps the fine-tuned CNN and HTR models resident in memory per process (loaded once at container startup). Multiple workers would duplicate those models in RAM.

### 3.6 Key Backend Dependencies

| Package | Purpose |
|---|---|
| `fastapi`, `pydantic`, `pydantic-settings`, `python-multipart` | Core framework, typed config, multipart image uploads |
| `uvicorn` | Single-worker ASGI server |
| `opencv-python-headless`, `pillow` | CV pipeline, magic-byte/pixel-cap upload hardening, unconditional EXIF stripping |
| `tensorflow` | MobileNetV2 CNN & SimpleHTR inference (`ML_PIPELINE.md`) |
| `supabase`, `httpx` | Supabase Storage, Auth JWT verification, PostgREST & caller-JWT RPC calls, Resend HTTP API |
| `asyncpg`, `sqlalchemy`, `pyjwt` | Declared in `pyproject.toml`; `asyncpg` is used in `backend/tests/` for direct Postgres assertions (runtime `backend/app/` uses `supabase` + `httpx`) |

---

## 4. Linting & Formatting

### 4.1 Frontend — ESLint (flat config) + Prettier

Next.js 16 removed `next lint` and no longer runs linting during `next build` — this is now standalone, required infrastructure, not optional polish.

```bash
npm run lint       # eslint .
npm run lint:fix   # eslint . --fix
npm run format     # prettier --write .
```

`eslint-config-next` (flat config, `eslint.config.mjs`) is used over Biome specifically because it includes Next.js-specific and accessibility (`jsx-a11y`) rules out of the box — relevant here since the teacher/parent portals serve real, non-technical users, and not everyone on a 4-person team may be equally deep in frontend tooling.

### 4.2 Backend — ruff

Single tool for both linting and formatting — replaces black/isort/flake8. Same Astral ecosystem as `uv`, so both install and configure with minimal friction.

```bash
uv run ruff check .     # lint
uv run ruff format .    # format
```

Config lives in `pyproject.toml` under `[tool.ruff]`.

### 4.3 Enforcement — CI only

**No local git hooks** (Husky, `pre-commit`). GitHub Actions (ARCHITECTURE §14) already gates every PR merge on lint/type-check/pytest passing — a second local enforcement layer is redundant setup friction for a 4-person team on a compressed runway. Format-on-save via the committed editor config (§6) covers the day-to-day experience; CI is the actual backstop.

### 4.4 Dependency Updates — manual only

No Dependabot/Renovate. Dependency bumps are manual and deliberate so regressions are caught intentionally with full CI verification.

---

## 5. Type Safety Across the Stack

Two independent generation pipelines keep the frontend from ever hand-maintaining types that could drift from reality, and **both are enforced in CI** (`.github/workflows/ci.yml` compares freshly generated types against committed files via `git diff --exit-code`):

### 5.1 Frontend ↔ FastAPI — `openapi-typescript`

FastAPI auto-generates an OpenAPI schema at `/openapi.json`. `openapi-typescript` turns that into TypeScript types:

```bash
npx --yes openapi-typescript@7.13.0 http://localhost:8000/openapi.json -o frontend/types/api.ts
```

No hand-maintained parallel type files. Regenerate after any backend request/response shape change and commit `frontend/types/api.ts` alongside that backend PR.

### 5.2 Frontend ↔ Supabase — `supabase gen types`

Per `DATABASE.md` / `ARCHITECTURE.md` §6, Postgres enums, views, RPCs, and table shapes flow straight to TypeScript via the Supabase CLI:

```bash
supabase gen types typescript --project-id <dev-project-id> > frontend/types/database.ts
```

**Workflow:** whoever writes a migration regenerates `frontend/types/database.ts` and commits it **in the same PR**. CI verifies zero drift against the ephemeral local Supabase stack.

---

## 6. Editor Setup — Antigravity (VS Code-based)

The team's primary IDE is **Antigravity** (VS Code-based), compatible with standard `.vscode/` workspace settings and extensions (recommended: `dbaeumer.vscode-eslint`, `esbenp.prettier-vscode`, `charliermarsh.ruff`, `ms-python.python`, `bradlc.vscode-tailwindcss`).

The committed `.vscode/settings.json` configures the backend Python interpreter and analysis paths (`backend/.venv`). Individual editor formatting preferences (e.g., format-on-save with Prettier/Ruff) are left to developer profiles while CI enforces lint and type cleanliness.

---

## 7. API Reference & Testing — Swagger UI

FastAPI auto-generates interactive docs at **`/docs`** (Swagger UI) from the same OpenAPI schema §5.1's type generation depends on. This is the primary API reference and manual-testing tool — not a committed Postman collection (supersedes PRD §10's Postman listing). A hand-maintained Postman collection is one more artifact that can drift from the real API shape — Swagger UI can't drift, since it's generated from the live schema every time. Postman can still be used ad hoc by importing the OpenAPI spec directly, if a specific workflow (e.g. multipart file-upload testing) calls for it.

---

## 8. Environment Variables

### 8.1 Convention

- **Local dev:** `frontend/.env.local` and `backend/.env` — both gitignored.
- **Onboarding:** committed `.env.local.example` / `.env.example` templates listing every required key with placeholder values. A new teammate copies the example, fills in the dev-Supabase project's real values, done — no "ask Ryan for the .env file" tribal knowledge.
- **Prod secrets:** never touch a file at all — entered directly into Vercel's and Railway's dashboard environment-variable settings, matching how the Supabase service-role key already has to be handled (ARCHITECTURE §4).

### 8.2 Frontend (`.env.local`)

| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL (dev or prod) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public anon key — safe for client exposure, RLS enforces access |
| `NEXT_PUBLIC_API_BASE_URL` | FastAPI backend base URL (local: `http://localhost:8000`; prod: Railway URL) |
| `NEXT_PUBLIC_CLOUDFLARE_TURNSTILE_SITE_KEY` | Cloudflare Turnstile public site key for `/login`, `/signup`, and `/reset-password` bot checks. Optional locally (widget is hidden and no token is sent when unset); required in Vercel Production/Preview once Supabase CAPTCHA protection is enabled. The matching **secret key** goes only in the Supabase dashboard, never in this file. |

### 8.3 Backend (`.env`)

All 16 settings declared in `backend/app/core/config.py` and `backend/.env.example`:

| Variable | Purpose |
|---|---|
| `SUPABASE_URL` | Supabase project URL |
| `SUPABASE_ANON_KEY` | Public anon key used with verified caller JWTs for caller-rights RLS RPCs (gradebook) |
| `SUPABASE_SERVICE_ROLE_KEY` | Bypasses RLS for writes/business logic (`ARCHITECTURE.md` §4) — **never** exposed to the frontend |
| `SUPABASE_JWT_SECRET` | Supabase project JWT secret (required in `Settings`) |
| `SUPABASE_DB_URL` | Direct Postgres connection string (used by integration tests and offline scripts) |
| `MODEL_STORAGE_BUCKET` | Private Supabase Storage bucket for `.keras` model artifacts (default `model-artifacts`) |
| `MODEL_ARTIFACT_PATH` | Path to the CNN `.keras` artifact (e.g., `writewise-model.keras`); empty activates stub mode |
| `HTR_MODEL_ARTIFACT_PATH` | Path to the SimpleHTR `.keras` artifact (e.g., `simplehtr_iam.keras`); empty/failed load falls back to stub mode |
| `SCORING_ENGINE` | `manual` \| `calibrated` — selects `ManualScoreProvider` vs `CalibratedScoreProvider` (`ARCHITECTURE.md` §10) |
| `CORS_ALLOWED_ORIGINS` | Allowed frontend origin(s) (local + Vercel preview/prod + `writewise.tech`) |
| `ENVIRONMENT` | `dev` \| `prod` \| `test` — `test` skips real model downloads in favor of `TESTING.md` §3.2 stub inference |
| `EMAIL_DISPATCH_ENABLED` | `false` by default — master switch for `POST /api/internal/dispatch-emails` |
| `EMAIL_DISPATCH_SECRET` | Shared secret verified via `X-Dispatch-Secret` from `ops/email-dispatch` |
| `RESEND_API_KEY` | Resend API key for optional classroom email delivery |
| `EMAIL_FROM` | Verified sender address (e.g., `WriteWise <noreply@writewise.tech>`) |
| `APP_BASE_URL` | Canonical frontend origin used to build links inside classroom emails |

---

## 9. Local Development — Getting Started

Everyday development connects directly to the hosted `writewise-dev` Supabase project (`ARCHITECTURE.md` §3) and needs no Docker. Running the backend integration suite locally requires a Docker-compatible runtime and the disposable Supabase stack described in `TESTING.md` §3.1.1.

```bash
# 1. Clone
git clone <repo-url> && cd writewise

# 2. Frontend (Node 24)
cd frontend
npm install
cp .env.local.example .env.local   # fill in dev-Supabase values
npm run dev

# 3. Backend (separate terminal)
cd backend
uv python pin 3.13           # one-time; writes .python-version
uv sync
cp .env.example .env         # fill in dev-Supabase values
uv run uvicorn app.main:app --reload

# 4. Generate types (after pulling new migrations or backend API changes)
supabase gen types typescript --project-id <dev-project-id> > frontend/types/database.ts
npx --yes openapi-typescript@7.13.0 http://localhost:8000/openapi.json -o frontend/types/api.ts
```

Frontend runs at `http://localhost:3000`, backend at `http://localhost:8000` (Swagger UI at `http://localhost:8000/docs`).

---

## Optional email timer runtime

`ops/email-dispatch` uses the existing Node 24 major with built-in fetch and
node:test. It has no npm packages, package install, workspace configuration or
Python/model dependencies. Its separate minimal Docker image runs
`node dispatch.mjs` once; Railway schedules `*/5 * * * *` with restart policy
NEVER and no inbound port/healthcheck. The main FastAPI deployment is unchanged.

Caller-only process variables are `WRITEWISE_EMAIL_SCHEDULER_ENABLED=false`,
`WRITEWISE_BACKEND_ORIGIN`, `EMAIL_DISPATCH_SECRET`, and
`WRITEWISE_ALLOW_LOCALHOST=false`. Both flags accept only true/false. Origin must
be plain HTTPS; explicit local opt-in permits literal HTTP loopback for tests.
The script does not autoload any env file. The caller must not receive backend
Supabase/Resend keys. Backend EMAIL_DISPATCH_ENABLED remains a separate off-by-
default switch. Setup and activation order are in DEPLOYMENT's Slice 4 section.

## 10. Open Items / Revisit List

- **TensorFlow ↔ Python 3.14:** once TensorFlow ships official Python 3.14 wheels, revisit whether upgrading from 3.13 is worth it.
- **Uvicorn single-worker assumption (§3.5):** appropriate for current classroom scale; revisit only if Railway logs show concurrency bottlenecks under higher upload volume.
- **CI contract freshness (§5):** *Resolved* — both `frontend/types/api.ts` and `frontend/types/database.ts` are drift-checked in `.github/workflows/ci.yml`.
