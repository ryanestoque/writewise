import csv
import sys
from pathlib import Path

import httpx
import pytest
from supabase import ClientOptions, create_client

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "research"))

import export_dataset  # noqa: E402


def test_scan_attempt_cli_counts_rejections_and_retries_across_pages(tmp_path, monkeypatch):
    def attempt(number, student, status, *, code=None, details=None):
        return {
            "id": f"attempt-{number}",
            "student_id": student,
            "activity_id": "activity-1",
            "created_at": f"2026-01-01T00:00:0{number}+00:00",
            "status": status,
            "rejection_code": code,
            "rejection_details": details,
            "activity": {"target_text": "One two\nthree four"},
        }

    attempts = [
        attempt(
            1,
            "student-a",
            "rejected",
            code="SEGMENTATION_COUNT_MISMATCH",
            details="Detected 1 words, which differs significantly from expected 3 words.",
        ),
        attempt(2, "student-a", "completed"),
        attempt(3, "student-b", "returned"),
        attempt(4, "student-c", "processing"),
        attempt(5, "student-c", "completed"),
        attempt(6, "student-d", "rejected", code="IMAGE_BLURRY"),
        attempt(7, "excluded-student", "completed"),
    ]

    def handle_request(request):
        assert request.url.path == "/rest/v1/submission"
        assert request.method == "GET"
        assert request.url.params["order"] == "id.asc"
        after = request.url.params.get("id", "gt.")[3:]
        return httpx.Response(200, json=[row for row in attempts if row["id"] > after][:2])

    verified_counts = tmp_path / "counts.csv"
    verified_counts.write_text(
        "submission_id,target_word_count\nattempt-2,3\nattempt-6,\n", encoding="utf-8"
    )
    excluded_students = tmp_path / "exclude.txt"
    excluded_students.write_text("excluded-student\n", encoding="utf-8")
    argv = [
        "export_dataset.py",
        "--scan-attempts",
        "--verified-prompt-counts",
        str(verified_counts),
        "--exclude-students",
        str(excluded_students),
        "--output-dir",
        str(tmp_path),
    ]
    with httpx.Client(transport=httpx.MockTransport(handle_request)) as http:
        client = create_client(
            "http://localhost:54321", "offline-test-key", ClientOptions(httpx_client=http)
        )
        monkeypatch.setattr(export_dataset, "get_supabase_client", lambda _, **kwargs: client)
        monkeypatch.setattr(sys, "argv", argv)
        export_dataset.main()

    attempts_csv = tmp_path / "scan_attempts.csv"
    summary_csv = tmp_path / "scan_rates_by_word_count.csv"
    with attempts_csv.open(newline="", encoding="utf-8") as file:
        rows = list(csv.DictReader(file))
    assert len(rows) == 6
    assert rows[0]["target_word_count"] == "3"
    assert rows[1]["is_first_recorded_attempt"] == "False"
    assert rows[2]["target_word_count"] == ""
    assert rows[2]["estimated_word_count"] == "4"
    assert rows[5]["estimated_word_count"] == ""
    assert "student-a" not in attempts_csv.read_text(encoding="utf-8")
    assert "One two" not in attempts_csv.read_text(encoding="utf-8")
    assert "Detected" not in attempts_csv.read_text(encoding="utf-8")

    with summary_csv.open(newline="", encoding="utf-8") as file:
        summary = {
            (row["word_count_basis"], row["target_word_count"]): row for row in csv.DictReader(file)
        }
    three = summary["verified", "3"]
    assert three["all_successes"] == "1"
    assert three["all_finished_attempts"] == "2"
    assert three["first_success_rate_pct"] == "0.0"
    assert three["all_success_rate_pct"] == "50.0"
    assert three["top_rejection_code"] == "SEGMENTATION_COUNT_MISMATCH"
    four = summary["estimated", "4"]
    assert four["first_successes"] == "1"
    assert four["first_finished_attempts"] == "1"
    assert four["all_successes"] == "2"
    assert four["unresolved_attempts"] == "1"
    assert summary["estimated", ""]["all_finished_attempts"] == "1"


def test_empty_scan_attempt_audit_writes_header_only_reports(tmp_path, monkeypatch):
    def handle_request(request):
        assert request.url.path == "/rest/v1/submission"
        return httpx.Response(200, json=[])

    with httpx.Client(transport=httpx.MockTransport(handle_request)) as http:
        client = create_client(
            "http://localhost:54321", "offline-test-key", ClientOptions(httpx_client=http)
        )
        monkeypatch.setattr(export_dataset, "get_supabase_client", lambda _, **kwargs: client)
        export_dataset.run_scan_attempt_audit(tmp_path, None, None, False)

    for filename, first_column in [
        ("scan_attempts.csv", "submission_code"),
        ("scan_rates_by_word_count.csv", "word_count_basis"),
    ]:
        with (tmp_path / filename).open(newline="", encoding="utf-8") as file:
            reader = csv.DictReader(file)
            assert reader.fieldnames[0] == first_column
            assert list(reader) == []


def test_scan_credentials_file_is_authoritative(tmp_path, monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", "http://localhost:12345")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "different-offline-key")
    credentials = tmp_path / "research.env"
    with pytest.raises(FileNotFoundError):
        export_dataset.get_supabase_client(credentials, explicit_env=True)

    credentials.write_text("SUPABASE_URL=http://localhost:54321\n", encoding="utf-8")
    with pytest.raises(ValueError, match="SUPABASE_SERVICE_ROLE_KEY"):
        export_dataset.get_supabase_client(credentials, explicit_env=True)

    credentials.write_text(
        "SUPABASE_URL=http://localhost:54321\nSUPABASE_SERVICE_ROLE_KEY=offline-key\n",
        encoding="utf-8",
    )
    client = export_dataset.get_supabase_client(credentials, explicit_env=True)
    assert str(client.supabase_url).rstrip("/") == "http://localhost:54321"
