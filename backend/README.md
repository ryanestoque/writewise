# WriteWise Backend

FastAPI service powering WriteWise's worksheet image hardening, OpenCV feature extraction, MobileNetV2 CNN letter-formation inference, SimpleHTR transcription & CTC letter zoning, calibrated/manual scoring, diagnostic overlays, classroom lifecycle, gradebook, private comments, notifications, student avatars, and optional email dispatch.

## Quickstart

Requires **Python 3.13** and [`uv`](https://docs.astral.sh/uv/).

```bash
cd backend
uv python pin 3.13                   # one-time
uv sync
cp .env.example .env                 # fill in writewise-dev Supabase & model vars
uv run uvicorn app.main:app --reload # http://localhost:8000 (Swagger at /docs)
```

In production (Railway), the service runs as a **single Uvicorn worker** (`uv run uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}`) so the resident TensorFlow/Keras CNN model is loaded once per container.

## Package Layout

```text
backend/
├── app/
│   ├── main.py          # FastAPI app, CORS, global error envelope, /api/health, router mounts
│   ├── api/             # Route handlers (students, avatars, sections, activities, submissions,
│   │                    # submission_lifecycle, notifications, gradebook, comments, internal_emails) + deps.py
│   ├── comments/        # Private per-submission comment contracts, access checks, repository
│   ├── core/            # Pydantic Settings (config.py), upload hardening (image_hardening.py), Supabase client
│   ├── cv/              # Quality gate, preprocessing, guide lines, segmentation, reconciliation,
│   │                    # alignment, tracing, and features/ (slant v5, spacing, baseline, size)
│   ├── diagnostic/      # Measurement -> overlay geometry & qualitative band engine
│   ├── email/           # Classroom email outbox queue, Resend provider, retry logic, privacy-safe templates
│   ├── gradebook/       # Caller-JWT RLS gradebook assembler & CSV export
│   ├── ml/              # MobileNetV2 CNN loader/inference, SimpleHTR & CTC forced alignment, disk cache
│   └── scoring/         # ScoreProvider (ManualScoreProvider / CalibratedScoreProvider) & gradebook resolution
└── tests/               # pytest suite (api/, core/, cv/, diagnostic/, migrations/, ml/, rls/, scoring/, unit/)
```

## Linting & Testing

```bash
# Lint
uv run ruff check .

# Database-free unit / CV / ML / scoring / diagnostic tests
uv run pytest tests/unit tests/cv tests/ml tests/scoring tests/diagnostic tests/core

# Full suite (requires local ephemeral Supabase stack)
supabase start
supabase db reset --local
uv run pytest
supabase stop
```

`ENVIRONMENT=test` activates deterministic stub modes for both CNN and HTR models so local test runs do not require `.keras` artifacts.

## Documentation

- API contracts & error catalog: [`../docs/API_SPEC.md`](../docs/API_SPEC.md)
- OpenCV pipeline & feature extraction: [`../docs/CV_PIPELINE.md`](../docs/CV_PIPELINE.md)
- CNN & HTR architecture: [`../docs/ML_PIPELINE.md`](../docs/ML_PIPELINE.md)
- Calibration & scoring formulas: [`../docs/CALIBRATION_SCORING_GUIDE.md`](../docs/CALIBRATION_SCORING_GUIDE.md)
- Testing & CI mechanics: [`../docs/TESTING.md`](../docs/TESTING.md)
