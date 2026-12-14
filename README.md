<div align="center">
  <img src="./frontend/public/images/app_icons/writewise-app-icon-192.png" alt="WriteWise Logo" width="88" />
  <h1>WriteWise</h1>
  <p><strong>A Computer Vision and CNN-Based Diagnostic Cursive Handwriting Assessment and Progress Monitoring System for Basic Education Teachers and Parents</strong></p>
</div>

---

## Overview

**WriteWise** automates the evaluation of cursive handwriting worksheets by extracting physical stroke features with **OpenCV** and assessing character formation quality with a fine-tuned **MobileNetV2 CNN**. The system replaces subjective manual evaluation with transparent diagnostic feedback and tracks student progress over time across dedicated teacher and parent portals.

### Five Core Evaluation Criteria

1. **Letter Formation** — Character morphology and structural accuracy evaluated via a fine-tuned MobileNetV2 CNN with CTC-assisted letter zoning and vector stroke tracing.
2. **Size Consistency** — Uniformity of letter heights within the asymmetric core handwriting zone measured against detected guideline unit height.
3. **Spacing** — Inter-word and intra-word horizontal gap regularity assessed via bounding-box distributions (gracefully marked N/A on single-word samples).
4. **Slant Uniformity** — Cursive stroke lean and within-word angular consistency computed using a two-tier LSD paired-stem and shear-projection detector (`lsd_stems_shear_v5`).
5. **Baseline Alignment** — Stability of bottom letter strokes along the locally tracked baseline ruling, preserving cursive ligatures and excluding descenders.

> [!NOTE]
> **Production Status & Two-Phase Calibration:**
> WriteWise was successfully defended as a BSIT capstone project and is production-ready with continuous polish. Its empirically calibrated scoring engine (`SCORING_ENGINE=calibrated`) builds on paired Phase 1 pilot data (N=52 worksheets, 611 word crops) while preserving the `ScoreProvider` abstraction (`ManualScoreProvider` / `CalibratedScoreProvider`). See [`docs/CALIBRATION_SCORING_GUIDE.md`](./docs/CALIBRATION_SCORING_GUIDE.md) and [`IMPLEMENTATION_STATUS.md`](./IMPLEMENTATION_STATUS.md).

---

## Key Highlights

- **Explainable Feedback:** Interactive vector stroke overlays, criterion-level qualitative band breakdowns (`Needs Improvement` / `Developing` / `Satisfactory` / `Excellent`), expert-validated 5×4 analytic rubric descriptors, and deterministic dynamic writing tips.
- **Dedicated Teacher & Parent Portals:** Classroom roster & section management, targeted assignments with deadlines, Return & Release workflows, points & CSV gradebook, private per-submission comments, in-app notifications (plus optional email dispatch infrastructure), student avatars, and 10 Growth badges.
- **Interactive Cursive Guide:** Stroke-by-stroke animated SVG alphabet guide and a custom single-line 3-rule Word Preview sheet.
- **Paper-First Workflow:** Children write naturally on physical worksheets; submissions are digitized via standard smartphone cameras and validated by a 13-code image quality gate.
- **Privacy by Design:** Built for the Philippine Data Privacy Act of 2012 (RA 10173), featuring unconditional EXIF metadata stripping, magic-byte/pixel-cap upload hardening, Cloudflare Turnstile auth protection, public `/privacy` & `/terms` pages, and strict PostgreSQL Row Level Security (RLS).

---

## Architecture

WriteWise uses a synchronous, split-responsibility architecture:

```
┌─────────────────────────────────┐
│       Next.js 16 Frontend       │
│  Teacher & Parent Dashboards    │
└────────┬───────────────┬────────┘
         │ (Direct reads)│ (Uploads, writes & gradebook)
         ▼               ▼
┌────────────────┐  ┌─────────────────────────────────┐
│ Supabase (RLS) │  │   FastAPI Backend (Python 3.13) │
│ - Postgres DB  │  │ - Quality Gate & EXIF Stripper  │
│ - Supabase Auth│  │ - OpenCV Feature Extraction     │
│ - Storage      │  │ - MobileNetV2 CNN + SimpleHTR   │
└────────────────┘  │ - Diagnostic & Scoring Engine   │
                    └─────────────────────────────────┘
```

- **Frontend:** Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4, shadcn/ui (`base-luma` / Base UI), TanStack React Query, Recharts, Cloudflare Turnstile.
- **Backend:** FastAPI (`0.141+`), Pydantic v2, OpenCV (`opencv-python-headless`), TensorFlow/Keras (MobileNetV2 CNN + SimpleHTR), Pillow, httpx.
- **Database, Storage & Ops:** Supabase PostgreSQL (RLS + pg_cron deadline sweep) and encrypted Storage, plus a standalone Node 24 scheduled email dispatcher (`ops/email-dispatch/`, Resend).

For detailed architecture rationale and data flows, see [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md).

---

## Quickstart

> [!TIP]
> For a complete setup walkthrough, prerequisite installations, and troubleshooting, refer to [`docs/QUICKSTART.md`](./docs/QUICKSTART.md).

### Prerequisites
- **Node.js** `v24`
- **Python** `3.13` (managed via [`uv`](https://docs.astral.sh/uv/))
- **Supabase CLI** and access to the `writewise-dev` project

### 1. Clone the Repository
```bash
git clone https://github.com/ryanestoque/writewise.git
cd writewise
```

### 2. Frontend Setup
```bash
cd frontend
npm install
cp .env.local.example .env.local    # Configure Supabase credentials
npm run dev                         # Starts at http://localhost:3000
```

### 3. Backend Setup
In a separate terminal:
```bash
cd backend
uv sync
cp .env.example .env                # Configure Supabase and model credentials
uv run uvicorn app.main:app --reload # Starts at http://localhost:8000 (API docs at /docs)
```

### 4. Regenerate Types (When schemas change)
```bash
supabase gen types typescript --project-id <dev-project-id> > frontend/types/database.ts
npx openapi-typescript http://localhost:8000/openapi.json -o frontend/types/api.ts
```

---

## Testing & Quality

Run code checks and unit tests before committing changes:

```bash
# Backend linting & tests
cd backend
uv run ruff check .
uv run pytest

# Frontend linting & type checks
cd frontend
npm run lint
npx tsc --noEmit
```

> [!IMPORTANT]
> Backend integration tests run against an ephemeral local Supabase stack (`supabase start`). See [`docs/TESTING.md`](./docs/TESTING.md) for full instructions and CI workflow details.

---

## Documentation Index

Detailed specifications, architecture decisions, and guides are organized in the [`docs/`](./docs/) directory:

| Domain | Document | Description |
|---|---|---|
| **Product & Vision** | [`docs/PRD.md`](./docs/PRD.md) | Product requirements, personas, scope, phased roadmap, and success criteria |
| **Product Brief** | [`PRODUCT.md`](./PRODUCT.md) | High-level platform summary, capabilities, brand voice, and accessibility principles |
| **System Design** | [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) | Architectural topology, hybrid read/write model, data flows, and boundaries |
| **Computer Vision** | [`docs/CV_PIPELINE.md`](./docs/CV_PIPELINE.md) | Image quality gates, guideline detection, segmentation, and feature extraction |
| **Machine Learning** | [`docs/ML_PIPELINE.md`](./docs/ML_PIPELINE.md) | MobileNetV2 CNN training, CCC dataset fine-tuning, regression head, HTR, and inference |
| **Score Calibration** | [`docs/CALIBRATION_SCORING_GUIDE.md`](./docs/CALIBRATION_SCORING_GUIDE.md) | Spearman's Rho correlation analysis, threshold derivation, and score mapping |
| **API Reference** | [`docs/API_SPEC.md`](./docs/API_SPEC.md) | FastAPI endpoint contracts, request/response models, and error catalog |
| **Database & Storage** | [`docs/DATABASE.md`](./docs/DATABASE.md) | PostgreSQL schema, RLS policies, migrations, and Supabase Storage structure |
| **UI & UX Design** | [`docs/DESIGN.md`](./docs/DESIGN.md) | Screen layouts, interaction flows, accessibility rules, and visual style |
| **Design Tokens** | [`DESIGN.md`](./DESIGN.md) | Active color palette, typography scales, spacing tokens, and CSS variables |
| **Legal Pages** | [`docs/LEGAL_PAGES.md`](./docs/LEGAL_PAGES.md) | Public `/privacy` and `/terms` route specifications and RA 10173 copy structure |
| **Tech Stack** | [`docs/TECH_STACK.md`](./docs/TECH_STACK.md) | Exact toolchain versions, framework rationales, and environment conventions |
| **Security & Privacy** | [`docs/SECURITY.md`](./docs/SECURITY.md) | RA 10173 data privacy compliance, EXIF stripping, auth security, and threat model |
| **Testing Strategy** | [`docs/TESTING.md`](./docs/TESTING.md) | Unit, integration, and security testing guides, test matrices, and QA checklists |
| **Deployment** | [`docs/DEPLOYMENT.md`](./docs/DEPLOYMENT.md) | Vercel, Railway, and external email timer setups, env vars, and rollback steps |
| **Onboarding** | [`docs/QUICKSTART.md`](./docs/QUICKSTART.md) | Teammate setup guide, environment provisioning, and common troubleshooting |
| **Status Tracker** | [`IMPLEMENTATION_STATUS.md`](./IMPLEMENTATION_STATUS.md) | Live feature implementation checklist and milestone tracking |
| **Agent Guidelines** | [`AGENTS.md`](./AGENTS.md) | Operational rules and coding conventions for AI assistants working in this repository |
| **Backend Guide** | [`backend/README.md`](./backend/README.md) | FastAPI service layout, local commands, routers, and test modules |
| **Email Dispatcher** | [`ops/email-dispatch/README.md`](./ops/email-dispatch/README.md) | Scheduled Node 24 email dispatch caller and Railway container setup |
| **Architecture Records** | [`docs/adr/`](./docs/adr/) | Architectural Decision Records (ADRs) covering CV, ML, HTR, sections, and notifications |
| **Training Workflows** | [`training/README.md`](./training/README.md) | Offline CNN and HTR model training, fine-tuning scripts, and model exports |
| **Research Scripts** | [`research/README.md`](./research/README.md) | Anonymized dataset export, calibration scripts, and score maintenance |

---

## Team & Context

**WriteWise** is a capstone project developed by BS Information Technology students at **Holy Cross of Davao College**:

- **Ryan Christopher B. Estoque**
- **John Lawrence V. Monleon**
- **James David B. Asoy**
- **Saara Eliana G. Ibag**

*WriteWise is school-agnostic and designed for basic education classrooms across the Philippines.*
