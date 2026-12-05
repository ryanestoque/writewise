# WriteWise — Research & Calibration Scripts

Offline statistical analysis and data export tools for calibration and defense validation.
Full architectural and mathematical details are documented in [CALIBRATION_SCORING_GUIDE.md](../docs/CALIBRATION_SCORING_GUIDE.md).

> ⚠️ **Note:** These scripts are run offline by authorized researchers using service-role credentials and are **never deployed** to production containers or bundled in client-facing APIs.

---

## Directory Contents

| Script | Purpose | Output |
| :--- | :--- | :--- |
| [`export_dataset.py`](file:///c:/Users/Admin/Documents/CODING%20PROJECTS/writewise/research/export_dataset.py) | Exports and anonymizes paired Phase 1 data (raw CV measurements + teacher rubric scores + word crops). | `research/output/paired_measurements.csv`<br>`research/output/paired_crops.csv` |
| [`analyze_correlations.py`](file:///c:/Users/Admin/Documents/CODING%20PROJECTS/writewise/research/analyze_correlations.py) | Computes Spearman's Rho ($\rho$), evaluates rubric band distributions, derives constants for `backend/app/scoring/provider.py`, and generates thesis defense reports. | `research/output/correlation_analysis_report.md`<br>`research/output/correlation_analysis_results.json` |
| [`backfill_scores.py`](file:///c:/Users/Admin/Documents/CODING%20PROJECTS/writewise/research/backfill_scores.py) | Calculates and persists calibrated scores on existing Phase 1 measurements using calibrated thresholds. | Database updates to `measurement` rows |
| [`reset_scores.py`](file:///c:/Users/Admin/Documents/CODING%20PROJECTS/writewise/research/reset_scores.py) | Resets calibrated scores on `measurement` rows back to NULL for reverting to interactive Phase 1 manual rating mode. | Database updates to `measurement` rows |
| [`seed_dev_accounts.py`](file:///c:/Users/Admin/Documents/CODING%20PROJECTS/writewise/research/seed_dev_accounts.py) | Idempotently seeds login-ready dev teacher & parent accounts, one section, and two linked students in `writewise-dev`. | Auth users + `section`, `student`, `teacher_student`, `student_parent` rows |

---

## Workflow

### 1. Export Paired Dataset
After Phase 1 data collection, run the export script using the dev/service-role credentials:

```bash
cd research
python export_dataset.py --output-dir output
```

### 2. Run Spearman's Rho & Threshold Derivation
Exports include `slant_method`, evidence coverage, and within-word spread. Current records use `lsd_paired_stems_v3`, earlier edge-based records use `lsd_stems_v2`, and records without method metadata are labeled `legacy_hough_v1`. The analysis and calibration entry points require separate method cohorts. Unavailable worksheet slant values are exported as empty fields.

Compute rank correlations against teacher rubric scores and derive calibration constants:

```bash
python analyze_correlations.py \
    --input output/paired_measurements.csv \
    --output-dir output
```

### 3. Update Scoring Engine
1. Check that Spearman's $\rho \ge 0.70$ ($p < 0.05$) per criterion in `output/correlation_analysis_report.md`.
2. Copy the recommended constants into `backend/app/scoring/provider.py`.
3. Set `SCORING_ENGINE=calibrated` in the backend environment.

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
