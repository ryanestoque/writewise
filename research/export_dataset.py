"""WriteWise — Research Dataset Export & Anonymization Tool.

Pulls paired handwriting data (raw CV measurements + teacher manual rubric scores + word crops)
from the Supabase database and Storage, anonymizes student/submission identifiers per RA 10173
and project security rules (SECURITY.md §6, ARCHITECTURE.md §16, AGENTS.md §6 rules #1 and #11),
and produces:
1. `paired_measurements.csv` for Spearman's Rank Correlation and threshold derivation.
2. `paired_crops.csv` + `crops/` directory for CNN Stage 2 calibration (stage2_calibrate.py).
3. `export_summary.txt` documenting distribution and anonymization for thesis methodology.

Usage:
    python research/export_dataset.py [--output-dir research/output] [--no-crops] [--limit 150]
    python research/export_dataset.py --scan-attempts [--output-dir research/output]
"""

import argparse
import csv
import logging
import os
import re
import sys
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

# Add backend directory to sys.path so app modules can be imported
repo_root = Path(__file__).resolve().parent.parent
backend_dir = repo_root / "backend"
if str(backend_dir) not in sys.path:
    sys.path.insert(0, str(backend_dir))

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
)
logger = logging.getLogger("export_dataset")

SCAN_ATTEMPT_COLUMNS = (
    "submission_code",
    "student_code",
    "activity_code",
    "target_word_count",
    "estimated_word_count",
    "status",
    "rejection_code",
    "is_first_recorded_attempt",
)
SCAN_SUMMARY_COLUMNS = (
    "word_count_basis",
    "target_word_count",
    "distinct_students",
    "distinct_activities",
    "unverified_prompt_attempts",
    "first_successes",
    "first_finished_attempts",
    "first_success_rate_pct",
    "first_unresolved_attempts",
    "all_successes",
    "all_finished_attempts",
    "all_success_rate_pct",
    "unresolved_attempts",
    "top_rejection_code",
    "top_rejection_count",
)


def read_env_file(path: Path) -> dict[str, str]:
    values = {}
    with path.open(encoding="utf-8-sig") as file:
        for line in file:
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                key, value = line.split("=", 1)
                values.setdefault(key.strip(), value.strip().strip("'\""))
    return values


def load_env_file(env_path: Optional[Path] = None) -> None:
    """Load environment variables from .env file if available."""
    candidate_paths = [
        env_path,
        backend_dir / ".env",
        repo_root / ".env",
    ]
    for p in candidate_paths:
        if p and p.is_file():
            logger.info("Loading environment variables from %s", p)
            for key, value in read_env_file(p).items():
                os.environ.setdefault(key, value)
            break


def get_supabase_client(env_path: Optional[Path] = None, *, explicit_env: bool = False):
    """Initialize Supabase client using service-role key (offline research tool)."""
    if not explicit_env:
        load_env_file(env_path)

    config = read_env_file(env_path) if explicit_env and env_path is not None else os.environ
    supabase_url = config.get("SUPABASE_URL")
    service_role_key = config.get("SUPABASE_SERVICE_ROLE_KEY")

    if not supabase_url or not service_role_key:
        raise ValueError(
            "SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in the "
            "environment or .env file."
        )

    from supabase import create_client

    return create_client(supabase_url, service_role_key)


def anonymize_id(original_id: str, mapping: Dict[str, str], prefix: str = "ENTITY") -> str:
    """Map a UUID to a deterministic sequential opaque code (e.g. STUDENT_001)."""
    if original_id not in mapping:
        new_index = len(mapping) + 1
        mapping[original_id] = f"{prefix}_{new_index:03d}"
    return mapping[original_id]


class PromptCountInputError(ValueError):
    """The local file of independently verified prompt counts is invalid."""


def load_verified_prompt_counts(path: Path | None) -> dict[str, int | None]:
    if path is None:
        return {}
    counts = {}
    with path.open(newline="", encoding="utf-8-sig") as file:
        reader = csv.DictReader(file)
        if reader.fieldnames != ["submission_id", "target_word_count"]:
            raise PromptCountInputError("Expected columns submission_id,target_word_count.")
        for row in reader:
            submission_id = (row["submission_id"] or "").strip()
            count = row["target_word_count"]
            if not submission_id or submission_id in counts or count is None or None in row:
                raise PromptCountInputError(f"Invalid or duplicate row at line {reader.line_num}.")
            count = count.strip()
            if count and (not re.fullmatch(r"[0-9]{1,9}", count) or int(count) == 0):
                raise PromptCountInputError(f"Expected a positive count on line {reader.line_num}.")
            counts[submission_id] = int(count) if count else None
    return counts


def fetch_scan_attempts(client) -> list[dict]:
    """Fetch all retained outcomes up to the start of this read, using the ID cursor."""
    attempts = []
    cutoff = datetime.now(timezone.utc).isoformat()
    while True:
        query = (
            client.table("submission")
            .select(
                "id,student_id,activity_id,created_at,status,rejection_code,"
                "rejection_details,activity(target_text)"
            )
            .lte("created_at", cutoff)
            .order("id")
            .limit(500)
        )
        if attempts:
            query = query.gt("id", attempts[-1]["id"])
        page = query.execute().data
        if not page:
            return attempts
        attempts.extend(page)


def recorded_prompt_count(attempt: dict) -> int | None:
    if attempt["status"] != "rejected":
        return None
    if attempt["rejection_code"] != "SEGMENTATION_COUNT_MISMATCH":
        return None
    details = attempt["rejection_details"]
    if isinstance(details, dict):
        count = details.get("expected_words")
        return count if type(count) is int and count > 0 else None
    if isinstance(details, str):
        match = re.fullmatch(
            r"Detected [0-9]+ words, which differs significantly "
            r"from expected ([1-9][0-9]*) words\.",
            details,
        )
        if match:
            return int(match[1])
    return None


def build_scan_attempt_rows(
    attempts: list[dict], verified_counts: dict[str, int | None]
) -> list[dict]:
    student_codes: dict[str, str] = {}
    activity_codes: dict[str, str] = {}
    seen_work = set()
    rows = []
    for attempt in sorted(
        attempts, key=lambda row: (datetime.fromisoformat(row["created_at"]), row["id"])
    ):
        submission_id = attempt["id"]
        student_id = attempt["student_id"]
        activity_id = attempt["activity_id"]
        work = (student_id, activity_id)
        historical_count = recorded_prompt_count(attempt) or verified_counts.get(submission_id)
        current_prompt = (attempt["activity"] or {}).get("target_text") or ""
        estimated_count = historical_count
        if historical_count is None and submission_id not in verified_counts:
            estimated_count = len(current_prompt.split()) or None
        status = attempt["status"]
        rows.append(
            {
                "submission_code": f"SUBMISSION_{len(rows) + 1:03d}",
                "student_code": anonymize_id(student_id, student_codes, prefix="STUDENT"),
                "activity_code": anonymize_id(activity_id, activity_codes, prefix="ACTIVITY"),
                "target_word_count": historical_count,
                "estimated_word_count": estimated_count,
                "status": status,
                "rejection_code": attempt["rejection_code"] if status == "rejected" else None,
                "is_first_recorded_attempt": work not in seen_work,
            }
        )
        seen_work.add(work)
    return rows


def summarize_scan_attempts(rows: list[dict]) -> list[dict]:
    results = []
    count_columns = (("verified", "target_word_count"), ("estimated", "estimated_word_count"))
    for basis, count_column in count_columns:
        groups = defaultdict(list)
        for row in rows:
            groups[row[count_column]].append(row)
        for count, group in sorted(groups.items(), key=lambda item: (item[0] is None, item[0])):
            first = [row for row in group if row["is_first_recorded_attempt"]]
            first_statuses = Counter(row["status"] for row in first)
            all_statuses = Counter(row["status"] for row in group)
            rejection_codes = Counter(
                row["rejection_code"] or "UNKNOWN" for row in group if row["status"] == "rejected"
            )
            top_rejection = rejection_codes.most_common(1)
            result = {
                "word_count_basis": basis,
                "target_word_count": count,
                "distinct_students": len({row["student_code"] for row in group}),
                "distinct_activities": len({row["activity_code"] for row in group}),
                "unverified_prompt_attempts": sum(
                    row["target_word_count"] is None for row in group
                ),
            }
            for prefix, statuses in (("first", first_statuses), ("all", all_statuses)):
                passed = statuses["completed"] + statuses["returned"]
                finished = passed + statuses["rejected"]
                result[f"{prefix}_successes"] = passed
                result[f"{prefix}_finished_attempts"] = finished
                result[f"{prefix}_success_rate_pct"] = (
                    round(100 * passed / finished, 2) if finished else None
                )
            result["unresolved_attempts"] = len(group) - result["all_finished_attempts"]
            result["first_unresolved_attempts"] = len(first) - result["first_finished_attempts"]
            result["top_rejection_code"] = top_rejection[0][0] if top_rejection else None
            result["top_rejection_count"] = top_rejection[0][1] if top_rejection else 0
            results.append(result)
    return results


def run_scan_attempt_audit(
    output_dir: Path,
    env_file: Path | None,
    verified_counts_path: Path | None,
    dry_run: bool,
    excluded_students_path: Path | None = None,
) -> None:
    verified_counts = load_verified_prompt_counts(verified_counts_path)
    excluded_students = set()
    if excluded_students_path is not None:
        excluded_students = set(
            excluded_students_path.read_text(encoding="utf-8-sig").lower().split()
        )
    client = get_supabase_client(env_file, explicit_env=True)
    attempts = [
        row for row in fetch_scan_attempts(client) if row["student_id"] not in excluded_students
    ]
    unmatched_counts = verified_counts.keys() - {row["id"] for row in attempts}
    if unmatched_counts:
        logger.warning(
            "Prompt-count entries without an eligible retained attempt: %d", len(unmatched_counts)
        )
    rows = build_scan_attempt_rows(attempts, verified_counts)
    summary = summarize_scan_attempts(rows)
    logger.info("Found %d retained scan attempts.", len(rows))
    if dry_run:
        writer = csv.DictWriter(sys.stdout, fieldnames=SCAN_SUMMARY_COLUMNS)
        writer.writeheader()
        writer.writerows(summary)
        return
    output_dir.mkdir(parents=True, exist_ok=True)
    for filename, columns, records in (
        ("scan_attempts.csv", SCAN_ATTEMPT_COLUMNS, rows),
        ("scan_rates_by_word_count.csv", SCAN_SUMMARY_COLUMNS, summary),
    ):
        path = output_dir / filename
        with path.open("w", newline="", encoding="utf-8") as file:
            writer = csv.DictWriter(file, fieldnames=columns)
            writer.writeheader()
            writer.writerows(records)
        logger.info("Wrote %s (%d rows)", path, len(records))


def filter_paired_records(
    submissions: List[Dict[str, Any]],
    measurements: Dict[str, Dict[str, Any]],
    manual_scores: Dict[str, Dict[str, Any]],
    active_submission_ids: Optional[set[str]] = None,
) -> List[Dict[str, Any]]:
    """Keep completed/scored returned evidence; active flags come from the shared view."""
    paired = []
    for sub in submissions:
        sub_id = sub.get("id")
        if not sub_id:
            continue
        if sub.get("status") not in {"completed", "returned"}:
            continue

        meas = measurements.get(sub_id)
        m_score = manual_scores.get(sub_id)

        if meas and m_score:
            paired.append(
                {
                    "submission": sub,
                    "measurement": meas,
                    "manual_score": m_score,
                    "is_active_attempt": sub_id in (active_submission_ids or set()),
                }
            )
    return paired


def fetch_paired_records(
    client,
    limit: Optional[int] = None,
) -> List[Dict[str, Any]]:
    """Fetch retained evidence and authoritative active flags for offline research."""
    logger.info("Fetching completed and returned submissions...")
    sub_query = client.table("submission").select("*").in_("status", ["completed", "returned"])
    if limit:
        sub_query = sub_query.limit(limit)
    sub_res = sub_query.execute()
    submissions = sub_res.data or []
    logger.info("Retrieved %d completed or returned submissions.", len(submissions))

    if not submissions:
        return []

    sub_ids = [s["id"] for s in submissions]

    # Chunk queries if needed for supabase in_ filter
    measurements_map: Dict[str, Dict[str, Any]] = {}
    manual_scores_map: Dict[str, Dict[str, Any]] = {}
    active_submission_ids: set[str] = set()

    chunk_size = 100
    for i in range(0, len(sub_ids), chunk_size):
        chunk = sub_ids[i : i + chunk_size]

        meas_res = client.table("measurement").select("*").in_("submission_id", chunk).execute()
        for m in meas_res.data or []:
            measurements_map[m["submission_id"]] = m

        ms_res = client.table("manual_score").select("*").in_("submission_id", chunk).execute()
        for ms in ms_res.data or []:
            manual_scores_map[ms["submission_id"]] = ms

        active_res = client.table("active_submission").select("id").in_("id", chunk).execute()
        active_submission_ids.update(row["id"] for row in active_res.data or [])

    paired = filter_paired_records(
        submissions, measurements_map, manual_scores_map, active_submission_ids
    )
    logger.info(
        "Found %d paired records (having both measurement and manual score).",
        len(paired),
    )
    return paired


def build_measurements_records(
    paired_records: List[Dict[str, Any]],
    student_map: Dict[str, str],
    submission_map: Dict[str, str],
) -> List[Dict[str, Any]]:
    """Build anonymized tabular records for Spearman's Rho and threshold analysis."""
    records = []
    for item in paired_records:
        sub = item["submission"]
        meas = item["measurement"]
        ms = item["manual_score"]

        student_code = anonymize_id(sub["student_id"], student_map, prefix="STUDENT")
        submission_code = anonymize_id(sub["id"], submission_map, prefix="SUBMISSION")
        slant_analysis = (meas.get("raw_output") or {}).get("slant_analysis") or {}

        row = {
            "student_code": student_code,
            "submission_code": submission_code,
            "return_reason": sub.get("return_reason"),
            "is_active_attempt": bool(item.get("is_active_attempt", False)),
            # Raw CV / CNN measurements (6 metric pairs)
            "slant_mean": meas.get("slant_mean"),
            "slant_std": meas.get("slant_std"),
            "slant_method": slant_analysis.get("method") or "legacy_hough_v1",
            "slant_measured_words": slant_analysis.get("measured_words"),
            "slant_total_words": slant_analysis.get("total_words"),
            "slant_within_word_std_deg": slant_analysis.get("within_word_std_deg"),
            "word_spacing_mean": meas.get("word_spacing_mean"),
            "word_spacing_std": meas.get("word_spacing_std"),
            "letter_spacing_mean": meas.get("letter_spacing_mean"),
            "letter_spacing_std": meas.get("letter_spacing_std"),
            "baseline_deviation_mean": meas.get("baseline_deviation_mean"),
            "baseline_deviation_std": meas.get("baseline_deviation_std"),
            "size_consistency_mean": meas.get("size_consistency_mean"),
            "size_consistency_std": meas.get("size_consistency_std"),
            "letter_formation_mean": meas.get("letter_formation_mean"),
            "letter_formation_std": meas.get("letter_formation_std"),
            # Teacher manual rubric scores (5 criteria)
            "manual_letter_formation_band": ms.get("letter_formation_band"),
            "manual_letter_formation_score": ms.get("letter_formation_score"),
            "manual_size_consistency_band": ms.get("size_consistency_band"),
            "manual_size_consistency_score": ms.get("size_consistency_score"),
            "manual_spacing_band": ms.get("spacing_band"),
            "manual_spacing_score": ms.get("spacing_score"),
            "manual_slant_band": ms.get("slant_band"),
            "manual_slant_score": ms.get("slant_score"),
            "manual_baseline_alignment_band": ms.get("baseline_alignment_band"),
            "manual_baseline_alignment_score": ms.get("baseline_alignment_score"),
        }
        records.append(row)
    return records


def build_crop_records(
    paired_records: List[Dict[str, Any]],
    submission_map: Dict[str, str],
    crops_relative_dir: str = "crops",
) -> List[Dict[str, Any]]:
    """Build metadata rows for word crops matching stage2_calibrate.py schema."""
    crop_records = []
    for item in paired_records:
        sub = item["submission"]
        meas = item["measurement"]
        ms = item["manual_score"]

        submission_code = anonymize_id(sub["id"], submission_map, prefix="SUBMISSION")
        raw_output = meas.get("raw_output") or {}

        # Collect words from raw_output
        word_count = 0
        lines = raw_output.get("lines", [])
        for line in lines:
            for word in line.get("words", []):
                crop_filename = f"{submission_code}_word_{word_count:03d}.jpg"
                crop_rel_path = f"{crops_relative_dir}/{crop_filename}"

                crop_records.append(
                    {
                        "crop_path": crop_rel_path,
                        "submission_code": submission_code,
                        "word_index": word_count,
                        "return_reason": sub.get("return_reason"),
                        "is_active_attempt": bool(item.get("is_active_attempt", False)),
                        "band": ms.get("letter_formation_band"),
                        "score": ms.get("letter_formation_score"),
                        "bbox": word.get("bbox"),
                    }
                )
                word_count += 1
    return crop_records


def download_and_extract_crops(
    client,
    paired_records: List[Dict[str, Any]],
    submission_map: Dict[str, str],
    output_crops_dir: Path,
) -> Tuple[List[Dict[str, Any]], int]:
    """Download images from Storage and extract word crops."""
    import cv2

    from app.cv.guide_lines import detect_and_deskew
    from app.cv.preprocessing import preprocess
    from app.cv.segmentation import segment_lines_and_words

    output_crops_dir.mkdir(parents=True, exist_ok=True)
    all_crop_records = []
    failed_downloads = 0

    for item in paired_records:
        sub = item["submission"]
        ms = item["manual_score"]
        sub_id = sub["id"]
        submission_code = anonymize_id(sub_id, submission_map, prefix="SUBMISSION")
        image_path = sub.get("image_path")

        if not image_path:
            logger.warning("Submission %s missing image_path, skipping crops.", submission_code)
            failed_downloads += 1
            continue

        try:
            logger.info("Downloading image for %s...", submission_code)
            image_bytes = client.storage.from_("submission-images").download(image_path)
            if not image_bytes:
                raise ValueError("Empty image response from storage.")
        except Exception as exc:
            logger.error("Failed to download image for %s: %s", submission_code, exc)
            failed_downloads += 1
            continue

        # Extract word crops using CV pipeline stages
        try:
            prep = preprocess(image_bytes)
            deskew = detect_and_deskew(prep)
            segmentation = segment_lines_and_words(deskew=deskew)

            word_idx = 0
            for line in segmentation.lines:
                for word in line.words:
                    crop_filename = f"{submission_code}_word_{word_idx:03d}.jpg"
                    crop_file_path = output_crops_dir / crop_filename

                    # Save word crop image
                    cv2.imwrite(str(crop_file_path), word.gray_crop)

                    all_crop_records.append(
                        {
                            "crop_path": f"crops/{crop_filename}",
                            "submission_code": submission_code,
                            "word_index": word_idx,
                            "return_reason": sub.get("return_reason"),
                            "is_active_attempt": bool(item.get("is_active_attempt", False)),
                            "band": ms.get("letter_formation_band"),
                            "score": ms.get("letter_formation_score"),
                        }
                    )
                    word_idx += 1

            logger.info("Saved %d crops for %s.", word_idx, submission_code)
        except Exception as exc:
            logger.error("Failed to extract crops for %s: %s", submission_code, exc)
            failed_downloads += 1

    return all_crop_records, failed_downloads


def calculate_summary_stats(paired_records: List[Dict[str, Any]]) -> Dict[str, Any]:
    """Calculate counts and score band distributions across criteria."""
    total_submissions = len(paired_records)
    student_ids = {item["submission"]["student_id"] for item in paired_records}

    criteria = [
        "letter_formation",
        "size_consistency",
        "spacing",
        "slant",
        "baseline_alignment",
    ]
    bands = ["needs_improvement", "developing", "satisfactory", "excellent"]

    band_distribution = {c: {b: 0 for b in bands} for c in criteria}

    for item in paired_records:
        ms = item["manual_score"]
        for c in criteria:
            band = ms.get(f"{c}_band")
            if band in band_distribution[c]:
                band_distribution[c][band] += 1

    return {
        "total_submissions": total_submissions,
        "unique_students": len(student_ids),
        "band_distribution": band_distribution,
    }


def format_summary_report(stats: Dict[str, Any], crop_count: int = 0) -> str:
    """Generate human-readable summary text for terminal and summary file."""
    lines = [
        "=" * 64,
        "WriteWise — Calibration Dataset Export Summary",
        f"Generated at (UTC): {datetime.now(timezone.utc).isoformat()}",
        "=" * 64,
        f"Total Paired Submissions: {stats['total_submissions']}",
        f"Unique Anonymized Students: {stats['unique_students']}",
        f"Total Word Crops Extracted: {crop_count}",
        "-" * 64,
        "Rubric Band Distributions (Teacher Manual Scores):",
    ]

    total = max(1, stats["total_submissions"])
    for criterion, dist in stats["band_distribution"].items():
        title = criterion.replace("_", " ").title()
        lines.append(f"\n[{title}]")
        for band, count in dist.items():
            pct = (count / total) * 100
            band_name = band.replace("_", " ").title()
            lines.append(f"  - {band_name:20s}: {count:4d} ({pct:5.1f}%)")

    lines.append("\n" + "=" * 64)
    lines.append("RA 10173 & Privacy Compliance Statement:")
    lines.append("  - All student identifiers replaced with opaque sequential codes.")
    lines.append("  - Names, emails, timestamps, and EXIF geolocation stripped.")
    lines.append("  - Output stored locally in gitignored research/output/ directory.")
    lines.append("=" * 64)
    return "\n".join(lines)


def run_export(
    output_dir: Path,
    env_file: Optional[Path] = None,
    include_crops: bool = True,
    limit: Optional[int] = None,
    dry_run: bool = False,
) -> None:
    """Execute complete export and anonymization workflow."""
    logger.info("Initializing WriteWise dataset export...")
    client = get_supabase_client(env_file)

    paired_records = fetch_paired_records(client, limit=limit)
    if not paired_records:
        logger.warning("No paired records found to export.")
        return

    student_map: Dict[str, str] = {}
    submission_map: Dict[str, str] = {}

    stats = calculate_summary_stats(paired_records)

    if dry_run:
        logger.info("DRY RUN: No files written. Summary preview:")
        print(format_summary_report(stats))
        return

    output_dir.mkdir(parents=True, exist_ok=True)

    # 1. Write paired_measurements.csv
    measurements_records = build_measurements_records(paired_records, student_map, submission_map)
    measurements_csv_path = output_dir / "paired_measurements.csv"

    if measurements_records:
        fieldnames = list(measurements_records[0].keys())
        with open(measurements_csv_path, "w", newline="", encoding="utf-8") as f:
            writer = csv.DictWriter(f, fieldnames=fieldnames)
            writer.writeheader()
            writer.writerows(measurements_records)
        logger.info("Wrote %s (%d rows)", measurements_csv_path, len(measurements_records))

    # 2. Extract word crops & write paired_crops.csv
    total_crops = 0
    if include_crops:
        crops_dir = output_dir / "crops"
        crop_records, failed_crops = download_and_extract_crops(
            client,
            paired_records,
            submission_map,
            output_crops_dir=crops_dir,
        )
        total_crops = len(crop_records)

        crops_csv_path = output_dir / "paired_crops.csv"
        if crop_records:
            fieldnames = [
                "crop_path",
                "submission_code",
                "word_index",
                "band",
                "score",
                "return_reason",
                "is_active_attempt",
            ]
            with open(crops_csv_path, "w", newline="", encoding="utf-8") as f:
                writer = csv.DictWriter(f, fieldnames=fieldnames)
                writer.writeheader()
                for cr in crop_records:
                    writer.writerow({k: cr[k] for k in fieldnames})
            logger.info("Wrote %s (%d crops)", crops_csv_path, len(crop_records))
    else:
        logger.info("Skipping crop extraction (--no-crops enabled).")

    # 3. Write summary report
    report_text = format_summary_report(stats, crop_count=total_crops)
    summary_path = output_dir / "export_summary.txt"
    with open(summary_path, "w", encoding="utf-8") as f:
        f.write(report_text)
    logger.info("Wrote %s", summary_path)

    print("\n" + report_text)


def main():
    parser = argparse.ArgumentParser(
        description="Export anonymized WriteWise calibration or scan-attempt data."
    )
    parser.add_argument(
        "--output-dir",
        type=Path,
        default=repo_root / "research" / "output",
        help="Directory to save exported CSVs and word crops (default: research/output)",
    )
    parser.add_argument(
        "--env-file",
        type=Path,
        default=None,
        help="Path to .env file containing Supabase credentials",
    )
    parser.add_argument(
        "--no-crops",
        action="store_true",
        help="Skip image downloads and word crop extraction",
    )
    parser.add_argument(
        "--limit",
        type=int,
        default=None,
        help="Limit number of paired records to export",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Only display counts and summary without writing files",
    )
    parser.add_argument(
        "--scan-attempts",
        action="store_true",
        help="Audit all retained scan outcomes by target word count using metadata only",
    )
    parser.add_argument(
        "--verified-prompt-counts",
        type=Path,
        help="Local CSV with independently verified counts for --scan-attempts",
    )
    parser.add_argument(
        "--exclude-students",
        type=Path,
        help="Private file of student IDs to omit from the scan-attempt audit",
    )

    args = parser.parse_args()
    if not args.scan_attempts:
        if args.verified_prompt_counts is not None:
            parser.error("--verified-prompt-counts requires --scan-attempts")
        if args.exclude_students is not None:
            parser.error("--exclude-students requires --scan-attempts")
    if args.scan_attempts:
        if args.limit is not None:
            parser.error("--scan-attempts covers all retained attempts and does not accept --limit")
        try:
            run_scan_attempt_audit(
                args.output_dir,
                args.env_file,
                args.verified_prompt_counts,
                args.dry_run,
                excluded_students_path=args.exclude_students,
            )
        except PromptCountInputError as exc:
            parser.error(str(exc))
        except Exception as exc:
            logger.error("Scan-attempt export failed (%s).", type(exc).__name__)
            sys.exit(1)
        return

    try:
        run_export(
            output_dir=args.output_dir,
            env_file=args.env_file,
            include_crops=not args.no_crops,
            limit=args.limit,
            dry_run=args.dry_run,
        )
    except Exception as exc:
        logger.error("Dataset export failed: %s", exc)
        sys.exit(1)


if __name__ == "__main__":
    main()
