# WriteWise — Research & Calibration Scripts

Offline statistical analysis and data export tools for calibration and defense validation.
Full architectural and mathematical details are documented in [CALIBRATION_SCORING_GUIDE.md](../docs/CALIBRATION_SCORING_GUIDE.md).

> ⚠️ **Note:** These scripts are run offline by authorized researchers using service-role credentials and are **never deployed** to production containers or bundled in client-facing APIs.

---

## Directory Contents

| Script | Purpose | Output |
| :--- | :--- | :--- |
| [`export_dataset.py`](./export_dataset.py) | Exports and anonymizes paired Phase 1 data (raw CV measurements + teacher rubric scores + word crops) and optional `--scan-attempts` audits. | `research/output/paired_measurements.csv`<br>`research/output/paired_crops.csv`, `crops/`, `export_summary.txt`<br>(`scan_attempts.csv`, `scan_rates_by_word_count.csv` with `--scan-attempts`) |
| [`calibration_filters.py`](./calibration_filters.py) | Shared invalid-return filtering (`INVALID_RETURN_REASONS`, `read_calibration_csv`) used by `analyze_correlations.py` and `training/stage2_calibrate.py`. | Library module |
| [`analyze_correlations.py`](./analyze_correlations.py) | Computes tie-corrected Spearman's Rho ($\rho$), evaluates rubric band distributions, derives constants for `backend/app/scoring/provider.py`, and generates defense reports. | `research/output/correlation_analysis_report.md`<br>`research/output/calibration_constants.json` |
| [`backfill_scores.py`](./backfill_scores.py) | Calculates and persists calibrated scores on existing Phase 1 measurements using calibrated thresholds. | Database updates to `measurement` rows |
| [`reset_scores.py`](./reset_scores.py) | Resets calibrated scores on `measurement` rows back to NULL for reverting to interactive Phase 1 manual rating mode. | Database updates to `measurement` rows |
| [`seed_dev_accounts.py`](./seed_dev_accounts.py) | Idempotently seeds login-ready dev teacher & parent accounts, one section, and two linked students in `writewise-dev`. | Auth users + `section`, `student`, `teacher_student`, `student_parent` rows |

---

## Workflow

Run all research scripts from the repository root using the backend's `uv` environment so `supabase`, `cv2`, and `numpy` are available:

### 1. Export Paired Dataset

```bash
uv run --project backend python research/export_dataset.py --output-dir research/output
```

### 2. Run Spearman's Rho & Threshold Derivation
Exports include `slant_method`, evidence coverage, and within-word spread. Current records use **`lsd_stems_shear_v5`**; historical cohorts include `lsd_paired_stems_v3`, `lsd_stems_v2`, and `legacy_hough_v1`. The analysis and calibration entry points enforce homogeneous method cohorts. Unavailable worksheet slant or single-word spacing values are exported as empty fields.

```bash
uv run --project backend python research/analyze_correlations.py \
    --input research/output/paired_measurements.csv \
    --output-dir research/output
```

### 3. Maintenance & Seeding Utilities

```bash
uv run --project backend python research/backfill_scores.py
uv run --project backend python research/reset_scores.py
uv run --project backend python research/seed_dev_accounts.py
```

Verified capstone defense outputs are archived in `research/output/` (`correlation_analysis_report.md`, `calibration_constants.json`, `model_verification/verification_report.md`, `section_3_figures/`, and `presentation_visuals/`).

### Returned attempts and calibration inputs (Phase 3 Slice 2)

The authorized exporter retains completed and returned attempts with both measurements and an independent manual rubric. Both `paired_measurements.csv` and the actual `paired_crops.csv` include `return_reason` and `is_active_attempt`. Active flags come from the shared database view even when a newer counted attempt has no manual rubric. Return notes, names and gradebook values are not exported.

Correlation analysis and Stage 2 data loading exclude `wrong_worksheet`, `blurry_or_cropped` and `wrong_target_text` returns by default. The export keeps the evidence; filtering happens at calibration input. Both analysis and Stage 2 accept `--include-invalid-returns` for deliberate offline inclusion. Older CSVs without these fields retain their previous behavior. Incomplete/other returns and inactive scored attempts remain eligible calibration evidence unless excluded by a separate study decision.

## Scan success by target word count

From the repository root, use the environment for the intended research cohort. For a
production export, a designated key-holder runs this locally with authorized pilot data
and a vetted list of any students to exclude. Pass their student IDs one per line in a
private file using `--exclude-students path/to/private-exclusions.txt`.

```powershell
uv run --project backend python research/export_dataset.py --scan-attempts --env-file path/to/research.env --dry-run
```

Omit `--dry-run` to write `scan_attempts.csv` and `scan_rates_by_word_count.csv` under
`research/output/`. The export covers all retained, eligible attempts in the selected
project. Scan mode reads credentials from the specified file or, if omitted, the current
process environment.
The attempt file contains opaque codes, counts, statuses, and rejection codes.
It uses metadata only and requires no worksheet images or teacher scores.

- **Verified counts** come from a stored segmentation rejection that states the expected
  count or from independently verified prompt records. A blank count is unknown.
- **Estimated counts** use the verified value when available and otherwise use the
  current activity prompt. Teachers can edit prompts, so use these groups to plan
  follow-up testing. The count of unverified attempts is shown for each group.
  The verified subset can also be biased because some rejections supply the count.

Use `--verified-prompt-counts path/to/private-counts.csv` to add verified values.
The CSV needs the columns `submission_id,target_word_count`. Use a positive count
when verified or a blank value to exclude the current prompt estimate for an attempt
whose original count cannot be verified. Keep this input private because it contains
original submission IDs.

First-attempt rates use the earliest retained record for each student and activity.
Completed and subsequently returned attempts count as scan successes. Rejections
count as failures, and unresolved attempts are reported outside the rate denominator.
Deleted attempts and failures that occurred before a row was saved are absent.
