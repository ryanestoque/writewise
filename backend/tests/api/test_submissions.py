import io
import uuid

import cv2
import numpy as np
import pytest
from PIL import Image
from storage3.exceptions import StorageApiError

from app.core.config import settings
from app.core.supabase import supabase_client
from tests.conftest import TEST_TEACHER_ID
from tests.synthetic import make_blurry_image, make_segmented_worksheet


def _make_test_jpeg(width: int = 100, height: int = 100) -> bytes:
    """Create a valid JPEG image for testing."""
    buf = io.BytesIO()
    img = Image.new("RGB", (width, height), (200, 200, 200))
    img.save(buf, format="JPEG")
    return buf.getvalue()


@pytest.fixture
def test_activity(test_student):
    """Create a temporary activity owned by the test teacher.

    Target text has 6 words to match the default make_segmented_worksheet
    output (2 lines × 3 words_per_line = 6 words).
    """
    res = (
        supabase_client.table("activity")
        .insert(
            {
                "title": "Synthetic worksheet",
                "target_text": "one two three four five six",
                "is_take_home": False,
                "created_by": TEST_TEACHER_ID,
            }
        )
        .execute()
    )
    activity = res.data[0]
    supabase_client.table("activity_assignment").insert(
        {
            "activity_id": activity["id"],
            "student_id": test_student["id"],
        }
    ).execute()
    yield activity
    supabase_client.table("activity").delete().eq("id", activity["id"]).execute()


@pytest.fixture
def test_student():
    """Create a temporary student on the test teacher's roster."""
    student_res = (
        supabase_client.table("student")
        .insert({"full_name": "Test Upload Student", "section": "Test Section"})
        .execute()
    )
    student = student_res.data[0]

    supabase_client.table("teacher_student").insert(
        {"teacher_id": TEST_TEACHER_ID, "student_id": student["id"]}
    ).execute()

    yield student

    # Cleanup: delete link first (FK), then student
    supabase_client.table("teacher_student").delete().match(
        {"teacher_id": TEST_TEACHER_ID, "student_id": student["id"]}
    ).execute()
    supabase_client.table("student").delete().eq("id", student["id"]).execute()


@pytest.fixture
def cleanup_submissions():
    """Track and clean up submissions, measurement rows, manual_score rows, and Storage files."""
    submissions = []
    yield submissions
    for sub in submissions:
        # Delete manual_score first (FK: manual_score.submission_id → submission.id, RESTRICT)
        supabase_client.table("manual_score").delete().eq("submission_id", sub["id"]).execute()
        # Delete measurement (FK: measurement.submission_id → submission.id, RESTRICT)
        supabase_client.table("measurement").delete().eq("submission_id", sub["id"]).execute()
        # Delete submission row
        supabase_client.table("submission").delete().eq("id", sub["id"]).execute()
        # Delete Storage file
        try:
            supabase_client.storage.from_("submission-images").remove([sub["image_path"]])
        except Exception:
            pass  # File may not exist if upload failed


class TestCreateSubmission:
    def test_successful_upload(self, client, test_activity, test_student, cleanup_submissions):
        """Upload a valid worksheet image and verify the full pipeline runs:
        quality gate → CV pipeline → measurement persisted → status completed.
        """
        jpeg_bytes = make_segmented_worksheet()
        response = client.post(
            "/api/submissions",
            data={
                "activity_id": test_activity["id"],
                "student_id": test_student["id"],
            },
            files={"image": ("test.jpg", io.BytesIO(jpeg_bytes), "image/jpeg")},
        )
        assert response.status_code == 201
        data = response.json()
        cleanup_submissions.append(
            {
                "id": data["submission_id"],
                "image_path": f"{test_student['id']}/{data['submission_id']}.jpg",
            }
        )
        assert data["status"] == "completed"

        # API_SPEC §3.3 response shape
        assert "measurement" in data
        measurement = data["measurement"]
        assert "aggregate" in measurement
        assert "scores" in measurement
        assert "raw_output" in measurement
        assert "overlay" in measurement
        assert measurement["overlay"] is not None
        assert "summary" in measurement["overlay"]

        # Aggregate contains all 6 metric groups
        agg = measurement["aggregate"]
        for key in (
            "slant",
            "word_spacing",
            "letter_spacing",
            "baseline_deviation",
            "size_consistency",
            "letter_formation",
        ):
            assert key in agg
            assert "mean" in agg[key]
            assert "std" in agg[key]

        # letter_formation is populated by CNN inference (or stub)
        assert isinstance(agg["letter_formation"]["mean"], (int, float))
        assert isinstance(agg["letter_formation"]["std"], (int, float))
        assert 0.0 <= agg["letter_formation"]["mean"] <= 100.0
        assert agg["letter_formation"]["std"] >= 0.0

        # The default fixture's wide strokes lack supported stem pairs.
        assert agg["slant"] == {"mean": None, "std": None}

        # Scores are all NULL in Phase 1
        scores = measurement["scores"]
        for key in (
            "letter_formation_score",
            "size_consistency_score",
            "spacing_score",
            "slant_score",
            "baseline_alignment_score",
            "composite_score",
        ):
            assert scores[key] is None

        # Verify DB: submission status is completed
        db_res = (
            supabase_client.table("submission")
            .select("*")
            .eq("id", data["submission_id"])
            .execute()
        )
        assert len(db_res.data) == 1
        assert db_res.data[0]["status"] == "completed"
        assert db_res.data[0]["uploader_role"] == "teacher"

        # Verify DB: measurement row exists with raw_output
        meas_res = (
            supabase_client.table("measurement")
            .select("*")
            .eq("submission_id", data["submission_id"])
            .execute()
        )
        assert len(meas_res.data) == 1
        meas = meas_res.data[0]
        assert meas["raw_output"] is not None
        assert meas["slant_mean"] is None
        assert meas["slant_std"] is None
        assert meas["letter_formation_mean"] is not None
        assert meas["letter_formation_std"] is not None
        # Score columns NULL in Phase 1
        assert meas["letter_formation_score"] is None
        assert meas["composite_score"] is None

        # Verify raw_output lines contain letter_formation_score per word
        raw_output = meas["raw_output"]
        assert "lines" in raw_output

    def test_casing_mismatch_recorded(self):
        """Verify casing_note is preserved in FormationAnnotation via
        generate_diagnostic_overlay.
        """
        from app.diagnostic.engine import generate_diagnostic_overlay

        raw_output = {
            "lines": [
                {
                    "line_index": 0,
                    "words": [
                        {
                            "word_index": 0,
                            "bbox": [10, 10, 50, 30],
                            "letter_formation_score": 75.0,
                            "transcription": "the",
                            "casing_note": "Target text expects 'The', but recognized 'the'.",
                        }
                    ],
                }
            ]
        }
        overlay = generate_diagnostic_overlay(raw_output)
        assert "letter_formation" in overlay
        annotations = overlay["letter_formation"]["annotations"]
        assert len(annotations) == 1
        assert annotations[0]["casing_note"] == "Target text expects 'The', but recognized 'the'."
        for line in raw_output["lines"]:
            for word in line["words"]:
                assert "letter_formation_score" in word
                assert isinstance(word["letter_formation_score"], (int, float))
                assert 0.0 <= word["letter_formation_score"] <= 100.0

    def test_submission_generates_and_persists_overlay(
        self, client, test_activity, test_student, cleanup_submissions
    ):
        img_bytes = make_segmented_worksheet()
        response = client.post(
            "/api/submissions",
            data={
                "activity_id": test_activity["id"],
                "student_id": test_student["id"],
            },
            files={"image": ("worksheet.jpg", img_bytes, "image/jpeg")},
        )
        assert response.status_code == 201
        data = response.json()
        sub_id = data["submission_id"]

        cleanup_submissions.append(
            {
                "id": sub_id,
                "image_path": f"{test_student['id']}/{sub_id}.jpg",
            }
        )

        # 1. Returned API payload includes populated overlay
        assert "measurement" in data
        assert "overlay" in data["measurement"]
        overlay = data["measurement"]["overlay"]
        assert overlay is not None
        assert "summary" in overlay
        assert "baseline" in overlay
        assert "spacing" in overlay
        assert "letter_formation" in overlay

        # 2. Database row in measurement table contains the overlay
        meas_res = (
            supabase_client.table("measurement")
            .select("overlay")
            .eq("submission_id", sub_id)
            .execute()
        )
        assert len(meas_res.data) == 1
        db_overlay = meas_res.data[0]["overlay"]
        assert db_overlay is not None
        assert "summary" in db_overlay

    def test_submission_text_mismatch_not_rejected(
        self, client, test_activity, test_student, cleanup_submissions, monkeypatch
    ):
        """Verify that a target text mismatch does not reject the submission,
        succeeding with 201.
        """
        import app.api.submissions as subs_module

        # Mock verify_target_text to return a mismatch
        monkeypatch.setattr(
            subs_module,
            "verify_target_text",
            lambda *args, **kwargs: (False, "bevenex", 0.29),
        )

        img_bytes = make_segmented_worksheet()

        # Target text mismatch is not gated -> succeeds with 201
        res = client.post(
            "/api/submissions",
            data={
                "activity_id": test_activity["id"],
                "student_id": test_student["id"],
            },
            files={"image": ("worksheet.jpg", img_bytes, "image/jpeg")},
        )
        assert res.status_code == 201
        data = res.json()
        sub_id = data["submission_id"]
        cleanup_submissions.append(
            {
                "id": sub_id,
                "image_path": f"{test_student['id']}/{sub_id}.jpg",
            }
        )

    def test_submission_letter_formation_saliency_polygons_in_overlay(
        self, client, test_activity, test_student, cleanup_submissions
    ):
        """Verify that letter formation saliency polygons are computed with true canvas bboxes,
        persisted in raw_output, and passed into the diagnostic overlay."""
        img_bytes = make_segmented_worksheet()
        response = client.post(
            "/api/submissions",
            data={
                "activity_id": test_activity["id"],
                "student_id": test_student["id"],
            },
            files={"image": ("worksheet.jpg", img_bytes, "image/jpeg")},
        )
        assert response.status_code == 201
        data = response.json()
        sub_id = data["submission_id"]
        cleanup_submissions.append(
            {
                "id": sub_id,
                "image_path": f"{test_student['id']}/{sub_id}.jpg",
            }
        )

        overlay = data["measurement"]["overlay"]
        formation_ann = overlay["letter_formation"]["annotations"]
        assert len(formation_ann) > 0

        # Check raw_output from database
        meas_res = (
            supabase_client.table("measurement")
            .select("raw_output, overlay")
            .eq("submission_id", sub_id)
            .execute()
        )
        assert len(meas_res.data) == 1
        raw_output = meas_res.data[0]["raw_output"]

        # Check raw_output has saliency_polygons for every word
        all_words = [w for line in raw_output.get("lines", []) for w in line.get("words", [])]
        assert len(all_words) > 0
        for w in all_words:
            assert "saliency_polygons" in w
            assert isinstance(w["saliency_polygons"], list)

        # Check that any attention annotation has non-empty saliency_polygons in canvas coordinates
        attention_ann = [ann for ann in formation_ann if ann["severity"] == "needs_attention"]
        assert len(attention_ann) >= 1
        first_attn = attention_ann[0]
        assert "saliency_polygons" in first_attn
        assert len(first_attn["saliency_polygons"]) >= 1
        poly = first_attn["saliency_polygons"][0]
        assert len(poly) >= 3
        bx, by, bw, bh = first_attn["bbox"]
        for pt in poly:
            assert bx <= pt[0] <= bx + bw
            assert by <= pt[1] <= by + bh

    @pytest.mark.parametrize(
        ("letter_width", "has_measurable_slant"),
        [pytest.param(25, False, id="wide-strokes"), pytest.param(12, True, id="narrow-stems")],
    )
    def test_successful_upload_calibrated_scoring(
        self,
        client,
        test_activity,
        test_student,
        cleanup_submissions,
        monkeypatch,
        letter_width,
        has_measurable_slant,
    ):
        """Calibrated uploads persist a composite from the available criterion scores."""
        monkeypatch.setattr(settings, "SCORING_ENGINE", "calibrated")
        jpeg_bytes = make_segmented_worksheet(letter_width=letter_width)
        response = client.post(
            "/api/submissions",
            data={
                "activity_id": test_activity["id"],
                "student_id": test_student["id"],
            },
            files={"image": ("test_calibrated.jpg", io.BytesIO(jpeg_bytes), "image/jpeg")},
        )
        assert response.status_code == 201
        data = response.json()
        sub_id = data["submission_id"]

        cleanup_submissions.append(
            {
                "id": sub_id,
                "image_path": f"{test_student['id']}/{sub_id}.jpg",
            }
        )

        always_scored = (
            "letter_formation_score",
            "size_consistency_score",
            "spacing_score",
            "baseline_alignment_score",
        )
        scores = data["measurement"]["scores"]
        for key in always_scored:
            assert isinstance(scores[key], (int, float))
            assert 0.0 <= scores[key] <= 100.0

        included_scores = [scores[key] for key in always_scored]
        slant_score = scores["slant_score"]
        if has_measurable_slant:
            assert isinstance(slant_score, (int, float))
            assert 0.0 <= slant_score <= 100.0
            included_scores.append(slant_score)
        else:
            assert slant_score is None
        expected_composite = sum(included_scores) / len(included_scores)
        assert scores["composite_score"] == pytest.approx(expected_composite, abs=0.01)

        # Verify DB: measurement row contains computed scores
        meas_res = (
            supabase_client.table("measurement").select("*").eq("submission_id", sub_id).execute()
        )
        assert len(meas_res.data) == 1
        meas = meas_res.data[0]
        for key in (*always_scored, "slant_score"):
            assert meas[key] == scores[key]
        assert meas["composite_score"] == pytest.approx(expected_composite, abs=0.01)

    def test_non_image_file_rejected(self, client, test_activity, test_student):
        fake_file = b"This is plain text, not an image"
        response = client.post(
            "/api/submissions",
            data={
                "activity_id": test_activity["id"],
                "student_id": test_student["id"],
            },
            files={"image": ("fake.jpg", io.BytesIO(fake_file), "image/jpeg")},
        )
        assert response.status_code == 400
        assert response.json()["error"]["code"] == "UNSUPPORTED_FILE_TYPE"

    def test_file_too_large_rejected(self, client, test_activity, test_student):
        # Create a file slightly over 15 MB
        large_bytes = b"\xff\xd8\xff" + b"\x00" * (15 * 1024 * 1024 + 1)
        response = client.post(
            "/api/submissions",
            data={
                "activity_id": test_activity["id"],
                "student_id": test_student["id"],
            },
            files={"image": ("big.jpg", io.BytesIO(large_bytes), "image/jpeg")},
        )
        assert response.status_code == 400
        assert response.json()["error"]["code"] == "FILE_TOO_LARGE"

    def test_invalid_activity_id_rejected(self, client, test_student):
        jpeg_bytes = _make_test_jpeg()
        fake_activity_id = str(uuid.uuid4())
        response = client.post(
            "/api/submissions",
            data={
                "activity_id": fake_activity_id,
                "student_id": test_student["id"],
            },
            files={"image": ("test.jpg", io.BytesIO(jpeg_bytes), "image/jpeg")},
        )
        assert response.status_code == 404
        assert response.json()["error"]["code"] == "NOT_FOUND"

    def test_student_not_on_roster_rejected(self, client, test_activity):
        jpeg_bytes = _make_test_jpeg()
        fake_student_id = str(uuid.uuid4())
        response = client.post(
            "/api/submissions",
            data={
                "activity_id": test_activity["id"],
                "student_id": fake_student_id,
            },
            files={"image": ("test.jpg", io.BytesIO(jpeg_bytes), "image/jpeg")},
        )
        assert response.status_code == 404
        assert response.json()["error"]["code"] == "NOT_FOUND"

    def test_png_upload_accepted(self, client, test_activity, test_student, cleanup_submissions):
        """PNG uploads should be accepted and processed through the pipeline."""
        array = np.frombuffer(make_segmented_worksheet(), dtype=np.uint8)
        image = cv2.imdecode(array, cv2.IMREAD_COLOR)
        _, png_buf = cv2.imencode(".png", image)
        png_bytes = png_buf.tobytes()

        response = client.post(
            "/api/submissions",
            data={
                "activity_id": test_activity["id"],
                "student_id": test_student["id"],
            },
            files={"image": ("test.png", io.BytesIO(png_bytes), "image/png")},
        )
        assert response.status_code == 201
        data = response.json()
        assert data["status"] == "completed"

        cleanup_submissions.append(
            {
                "id": data["submission_id"],
                "image_path": f"{test_student['id']}/{data['submission_id']}.jpg",
            }
        )

    def _post_blurry_upload(self, client, test_activity, test_student):
        return client.post(
            "/api/submissions",
            data={
                "activity_id": test_activity["id"],
                "student_id": test_student["id"],
            },
            files={"image": ("blurry.jpg", io.BytesIO(make_blurry_image()), "image/jpeg")},
        )

    def test_blurry_upload_rejected_with_422(
        self, client, test_activity, test_student, cleanup_submissions
    ):
        response = self._post_blurry_upload(client, test_activity, test_student)
        assert response.status_code == 422
        error = response.json()["error"]
        assert error["code"] == "QUALITY_GATE_BLUR"
        assert "submission_id" in error["details"]
        assert "measured_value" in error["details"]
        assert "threshold" in error["details"]
        cleanup_submissions.append(
            {
                "id": error["details"]["submission_id"],
                "image_path": (f"{test_student['id']}/{error['details']['submission_id']}.jpg"),
            }
        )

    def test_rejected_submission_persisted(
        self, client, test_activity, test_student, cleanup_submissions
    ):
        response = self._post_blurry_upload(client, test_activity, test_student)
        assert response.status_code == 422
        submission_id = response.json()["error"]["details"]["submission_id"]
        cleanup_submissions.append(
            {
                "id": submission_id,
                "image_path": f"{test_student['id']}/{submission_id}.jpg",
            }
        )

        db_res = supabase_client.table("submission").select("*").eq("id", submission_id).execute()
        assert len(db_res.data) == 1
        assert db_res.data[0]["status"] == "rejected"
        assert db_res.data[0]["rejection_code"] == "QUALITY_GATE_BLUR"
        assert db_res.data[0]["rejection_details"] is not None

    def test_rejected_image_persisted_in_storage(
        self, client, test_activity, test_student, cleanup_submissions
    ):
        response = self._post_blurry_upload(client, test_activity, test_student)
        assert response.status_code == 422
        submission_id = response.json()["error"]["details"]["submission_id"]
        image_path = f"{test_student['id']}/{submission_id}.jpg"
        cleanup_submissions.append({"id": submission_id, "image_path": image_path})

        file_bytes = supabase_client.storage.from_("submission-images").download(image_path)
        assert file_bytes  # non-empty = file exists

    def test_rejected_submission_has_no_measurement(
        self, client, test_activity, test_student, cleanup_submissions
    ):
        """A rejected submission should NOT have a measurement row (DATABASE §8 lifecycle note)."""
        response = self._post_blurry_upload(client, test_activity, test_student)
        assert response.status_code == 422
        submission_id = response.json()["error"]["details"]["submission_id"]
        cleanup_submissions.append(
            {
                "id": submission_id,
                "image_path": f"{test_student['id']}/{submission_id}.jpg",
            }
        )

        meas_res = (
            supabase_client.table("measurement")
            .select("id")
            .eq("submission_id", submission_id)
            .execute()
        )
        assert len(meas_res.data) == 0

    def test_printed_upload_rejected_with_script_code(
        self, client, test_activity, test_student, cleanup_submissions
    ):
        """Uploading a printed (non-cursive) worksheet is rejected
        with QUALITY_GATE_SCRIPT_NOT_CURSIVE.
        """
        from tests.synthetic import make_printed_worksheet

        printed_bytes = make_printed_worksheet(num_lines=2, words_per_line=3)
        response = client.post(
            "/api/submissions",
            data={
                "activity_id": test_activity["id"],
                "student_id": test_student["id"],
            },
            files={"image": ("printed.jpg", io.BytesIO(printed_bytes), "image/jpeg")},
        )
        assert response.status_code == 422
        error = response.json()["error"]
        assert error["code"] == "QUALITY_GATE_SCRIPT_NOT_CURSIVE"
        submission_id = error["details"]["submission_id"]
        cleanup_submissions.append(
            {
                "id": submission_id,
                "image_path": f"{test_student['id']}/{submission_id}.jpg",
            }
        )

        db_res = supabase_client.table("submission").select("*").eq("id", submission_id).execute()
        assert len(db_res.data) == 1
        assert db_res.data[0]["status"] == "rejected"
        assert db_res.data[0]["rejection_code"] == "QUALITY_GATE_SCRIPT_NOT_CURSIVE"

    def test_model_inference_error_returns_500(
        self, client, test_activity, test_student, monkeypatch
    ):
        """ModelInferenceError during CNN step returns 500 with MODEL_INFERENCE_ERROR code."""
        import app.api.submissions as submissions_module
        from app.ml.exceptions import ModelInferenceError

        def mock_failing_inference(crops, *args, **kwargs):
            raise ModelInferenceError("Simulated CNN inference failure")

        monkeypatch.setattr(
            submissions_module, "run_letter_formation_inference", mock_failing_inference
        )

        img_bytes = make_segmented_worksheet()
        response = client.post(
            "/api/submissions",
            data={
                "activity_id": test_activity["id"],
                "student_id": test_student["id"],
            },
            files={"image": ("worksheet.jpg", img_bytes, "image/jpeg")},
        )
        assert response.status_code == 500
        data = response.json()
        assert data["error"]["code"] == "MODEL_INFERENCE_ERROR"
        assert "Simulated CNN inference failure" in data["error"]["details"]["error"]


class TestSubmitManualScore:
    def _create_completed_submission(
        self, client, test_activity, test_student, cleanup_submissions
    ) -> str:
        """Helper to create a completed submission and return its ID."""
        jpeg_bytes = make_segmented_worksheet()
        response = client.post(
            "/api/submissions",
            data={
                "activity_id": test_activity["id"],
                "student_id": test_student["id"],
            },
            files={"image": ("worksheet.jpg", jpeg_bytes, "image/jpeg")},
        )
        assert response.status_code == 201
        sub_id = response.json()["submission_id"]
        cleanup_submissions.append(
            {"id": sub_id, "image_path": f"{test_student['id']}/{sub_id}.jpg"}
        )
        return sub_id

    def test_successful_manual_score(
        self, client, test_activity, test_student, cleanup_submissions
    ):
        """Submit all 5 bands and verify 200 OK + generated scores returned and persisted."""
        sub_id = self._create_completed_submission(
            client, test_activity, test_student, cleanup_submissions
        )

        payload = {
            "letter_formation_band": "satisfactory",
            "size_consistency_band": "developing",
            "spacing_band": "satisfactory",
            "slant_band": "excellent",
            "baseline_alignment_band": "needs_improvement",
        }

        response = client.patch(f"/api/submissions/{sub_id}/manual-score", json=payload)
        assert response.status_code == 200
        data = response.json()

        assert data["submission_id"] == sub_id
        assert data["graded_by"] == TEST_TEACHER_ID
        assert data["created_at"] is not None

        manual_score = data["manual_score"]
        assert manual_score["letter_formation_band"] == "satisfactory"
        assert manual_score["letter_formation_score"] == 62.5
        assert manual_score["size_consistency_band"] == "developing"
        assert manual_score["size_consistency_score"] == 37.5
        assert manual_score["spacing_band"] == "satisfactory"
        assert manual_score["spacing_score"] == 62.5
        assert manual_score["slant_band"] == "excellent"
        assert manual_score["slant_score"] == 87.5
        assert manual_score["baseline_alignment_band"] == "needs_improvement"
        assert manual_score["baseline_alignment_score"] == 12.5

        # Verify in database directly
        db_res = (
            supabase_client.table("manual_score").select("*").eq("submission_id", sub_id).execute()
        )
        assert len(db_res.data) == 1
        assert db_res.data[0]["letter_formation_band"] == "satisfactory"
        assert float(db_res.data[0]["letter_formation_score"]) == 62.5

    def test_manual_score_update_replaces_existing(
        self, client, test_activity, test_student, cleanup_submissions
    ):
        """Submitting manual score again on same submission updates existing record with 200 OK."""
        sub_id = self._create_completed_submission(
            client, test_activity, test_student, cleanup_submissions
        )

        initial_payload = {
            "letter_formation_band": "satisfactory",
            "size_consistency_band": "satisfactory",
            "spacing_band": "satisfactory",
            "slant_band": "satisfactory",
            "baseline_alignment_band": "satisfactory",
        }

        resp1 = client.patch(f"/api/submissions/{sub_id}/manual-score", json=initial_payload)
        assert resp1.status_code == 200
        assert resp1.json()["manual_score"]["letter_formation_band"] == "satisfactory"
        assert resp1.json()["manual_score"]["letter_formation_score"] == 62.5

        updated_payload = {
            "letter_formation_band": "excellent",
            "size_consistency_band": "developing",
            "spacing_band": "satisfactory",
            "slant_band": "excellent",
            "baseline_alignment_band": "needs_improvement",
        }

        resp2 = client.patch(f"/api/submissions/{sub_id}/manual-score", json=updated_payload)
        assert resp2.status_code == 200
        data2 = resp2.json()
        assert data2["submission_id"] == sub_id
        assert data2["manual_score"]["letter_formation_band"] == "excellent"
        assert data2["manual_score"]["letter_formation_score"] == 87.5
        assert data2["manual_score"]["size_consistency_band"] == "developing"
        assert data2["manual_score"]["size_consistency_score"] == 37.5

        # Verify only 1 manual_score record exists and it has the updated values
        db_res = (
            supabase_client.table("manual_score").select("*").eq("submission_id", sub_id).execute()
        )
        assert len(db_res.data) == 1
        assert db_res.data[0]["letter_formation_band"] == "excellent"
        assert float(db_res.data[0]["letter_formation_score"]) == 87.5

    def test_manual_score_accepts_null_spacing_band_and_measurement_averages_four(
        self, client, test_activity, test_student, cleanup_submissions
    ):
        """Single-word submissions accept spacing_band=None and average non-null scores."""
        sub_id = self._create_completed_submission(
            client, test_activity, test_student, cleanup_submissions
        )
        supabase_client.table("measurement").update(
            {
                "letter_formation_score": 80.0,
                "size_consistency_score": 90.0,
                "spacing_score": None,
                "slant_score": 70.0,
                "baseline_alignment_score": 80.0,
            }
        ).eq("submission_id", sub_id).execute()
        meas = (
            supabase_client.table("measurement")
            .select("spacing_score, composite_score")
            .eq("submission_id", sub_id)
            .execute()
            .data[0]
        )
        assert meas["spacing_score"] is None
        assert float(meas["composite_score"]) == 80.0

        resp = client.patch(
            f"/api/submissions/{sub_id}/manual-score",
            json={
                "letter_formation_band": "excellent",
                "size_consistency_band": "satisfactory",
                "spacing_band": None,
                "slant_band": "satisfactory",
                "baseline_alignment_band": "excellent",
            },
        )
        assert resp.status_code == 200
        manual_score = resp.json()["manual_score"]
        assert manual_score["spacing_band"] is None
        assert manual_score["spacing_score"] is None

        db_res = (
            supabase_client.table("manual_score")
            .select("spacing_band, spacing_score")
            .eq("submission_id", sub_id)
            .execute()
        )
        assert len(db_res.data) == 1
        assert db_res.data[0]["spacing_band"] is None
        assert db_res.data[0]["spacing_score"] is None

    def test_manual_score_invalid_uuid(self, client):
        """Non-UUID submission ID returns 400 VALIDATION_ERROR."""
        payload = {
            "letter_formation_band": "satisfactory",
            "size_consistency_band": "satisfactory",
            "spacing_band": "satisfactory",
            "slant_band": "satisfactory",
            "baseline_alignment_band": "satisfactory",
        }
        response = client.patch("/api/submissions/not-a-uuid/manual-score", json=payload)
        assert response.status_code == 400
        assert response.json()["error"]["code"] == "VALIDATION_ERROR"

    def test_manual_score_non_existent_submission(self, client):
        """Non-existent submission returns 404 NOT_FOUND."""
        random_id = str(uuid.uuid4())
        payload = {
            "letter_formation_band": "satisfactory",
            "size_consistency_band": "satisfactory",
            "spacing_band": "satisfactory",
            "slant_band": "satisfactory",
            "baseline_alignment_band": "satisfactory",
        }
        response = client.patch(f"/api/submissions/{random_id}/manual-score", json=payload)
        assert response.status_code == 404
        assert response.json()["error"]["code"] == "NOT_FOUND"

    def test_manual_score_disabled_when_calibrated(
        self, client, test_activity, test_student, cleanup_submissions, monkeypatch
    ):
        """When SCORING_ENGINE=calibrated, endpoint returns 403 MANUAL_SCORING_DISABLED."""
        from app.core.config import settings

        sub_id = self._create_completed_submission(
            client, test_activity, test_student, cleanup_submissions
        )

        monkeypatch.setattr(settings, "SCORING_ENGINE", "calibrated")

        payload = {
            "letter_formation_band": "satisfactory",
            "size_consistency_band": "satisfactory",
            "spacing_band": "satisfactory",
            "slant_band": "satisfactory",
            "baseline_alignment_band": "satisfactory",
        }

        response = client.patch(f"/api/submissions/{sub_id}/manual-score", json=payload)
        assert response.status_code == 403
        assert response.json()["error"]["code"] == "MANUAL_SCORING_DISABLED"


class TestDeleteSubmissionTeacher:
    def test_teacher_delete_submission_success(
        self, client, test_activity, test_student, cleanup_submissions
    ):
        """Teacher can delete a submission for a student on their roster."""
        # 1. Create submission directly in DB
        sub_res = (
            supabase_client.table("submission")
            .insert(
                {
                    "activity_id": test_activity["id"],
                    "student_id": test_student["id"],
                    "image_path": f"{test_student['id']}/test_delete.jpg",
                    "status": "completed",
                    "uploader_id": TEST_TEACHER_ID,
                    "uploader_role": "teacher",
                }
            )
            .execute()
        )
        submission = sub_res.data[0]
        sub_id = submission["id"]
        cleanup_submissions.append(submission)
        image_bytes = _make_test_jpeg()
        bucket = supabase_client.storage.from_("submission-images")
        bucket.upload(submission["image_path"], image_bytes, {"content-type": "image/jpeg"})
        assert bucket.download(submission["image_path"]) == image_bytes

        # Insert dummy measurement
        supabase_client.table("measurement").insert(
            {
                "submission_id": sub_id,
                "raw_output": {},
            }
        ).execute()
        supabase_client.table("manual_score").insert(
            {
                "submission_id": sub_id,
                "graded_by": TEST_TEACHER_ID,
                "letter_formation_band": "satisfactory",
                "size_consistency_band": "satisfactory",
                "spacing_band": "satisfactory",
                "slant_band": "satisfactory",
                "baseline_alignment_band": "satisfactory",
            }
        ).execute()

        # 2. Call DELETE endpoint
        response = client.delete(f"/api/submissions/{sub_id}")
        assert response.status_code == 200
        data = response.json()
        assert data["id"] == sub_id
        assert data["deleted"] is True

        # 3. Verify submission and measurement are gone
        check_sub = supabase_client.table("submission").select("id").eq("id", sub_id).execute()
        assert len(check_sub.data) == 0

        check_meas = (
            supabase_client.table("measurement").select("id").eq("submission_id", sub_id).execute()
        )
        assert len(check_meas.data) == 0
        assert not (
            supabase_client.table("manual_score").select("id").eq("submission_id", sub_id).execute()
        ).data
        with pytest.raises(StorageApiError) as missing_image:
            bucket.download(submission["image_path"])
        assert str(missing_image.value.status) in {"400", "404"}

    def test_teacher_delete_non_roster_student_forbidden(self, client, test_activity):
        """Teacher cannot delete a submission for a student not on their roster."""
        other_student_res = (
            supabase_client.table("student")
            .insert({"full_name": "Other Teacher Student", "section": "Other Section"})
            .execute()
        )
        other_student = other_student_res.data[0]

        sub_res = (
            supabase_client.table("submission")
            .insert(
                {
                    "activity_id": test_activity["id"],
                    "student_id": other_student["id"],
                    "image_path": f"{other_student['id']}/test_forbidden.jpg",
                    "status": "completed",
                    "uploader_id": TEST_TEACHER_ID,
                    "uploader_role": "teacher",
                }
            )
            .execute()
        )
        sub_id = sub_res.data[0]["id"]

        try:
            response = client.delete(f"/api/submissions/{sub_id}")
            assert response.status_code == 403
            assert response.json()["error"]["code"] == "NOT_ROSTER_TEACHER"
        finally:
            supabase_client.table("submission").delete().eq("id", sub_id).execute()
            supabase_client.table("student").delete().eq("id", other_student["id"]).execute()

    def test_delete_submission_not_found(self, client):
        """Deleting a non-existent submission returns 404."""
        non_existent_id = str(uuid.uuid4())
        response = client.delete(f"/api/submissions/{non_existent_id}")
        assert response.status_code == 404
        assert response.json()["error"]["code"] == "NOT_FOUND"

    def test_delete_submission_invalid_uuid(self, client):
        """Deleting with malformed UUID returns 400."""
        response = client.delete("/api/submissions/not-a-uuid")
        assert response.status_code == 400
        assert response.json()["error"]["code"] == "VALIDATION_ERROR"


class TestBatchDeleteSubmissions:
    def test_teacher_batch_delete_success(
        self, client, test_activity, test_student, cleanup_submissions
    ):
        """Teacher can batch delete multiple submissions for a roster student."""
        sub1 = (
            supabase_client.table("submission")
            .insert(
                {
                    "activity_id": test_activity["id"],
                    "student_id": test_student["id"],
                    "image_path": f"{test_student['id']}/test_batch_1.jpg",
                    "status": "completed",
                    "uploader_id": TEST_TEACHER_ID,
                    "uploader_role": "teacher",
                }
            )
            .execute()
            .data[0]
        )
        sub2 = (
            supabase_client.table("submission")
            .insert(
                {
                    "activity_id": test_activity["id"],
                    "student_id": test_student["id"],
                    "image_path": f"{test_student['id']}/test_batch_2.jpg",
                    "status": "completed",
                    "uploader_id": TEST_TEACHER_ID,
                    "uploader_role": "teacher",
                }
            )
            .execute()
            .data[0]
        )
        cleanup_submissions.extend([sub1, sub2])
        bucket = supabase_client.storage.from_("submission-images")
        for sub in (sub1, sub2):
            bucket.upload(sub["image_path"], _make_test_jpeg(), {"content-type": "image/jpeg"})

        # Insert dummy measurements
        supabase_client.table("measurement").insert(
            [
                {"submission_id": sub1["id"], "raw_output": {}},
                {"submission_id": sub2["id"], "raw_output": {}},
            ]
        ).execute()

        try:
            # Call POST /api/submissions/batch-delete
            response = client.post(
                "/api/submissions/batch-delete",
                json={"submission_ids": [sub1["id"], sub2["id"]]},
            )
            assert response.status_code == 200
            data = response.json()
            assert data["deleted_count"] == 2
            assert set(data["deleted_ids"]) == {sub1["id"], sub2["id"]}

            # Verify DB records are gone
            check_subs = (
                supabase_client.table("submission")
                .select("id")
                .in_("id", [sub1["id"], sub2["id"]])
                .execute()
            )
            assert len(check_subs.data) == 0

            check_meas = (
                supabase_client.table("measurement")
                .select("id")
                .in_("submission_id", [sub1["id"], sub2["id"]])
                .execute()
            )
            assert len(check_meas.data) == 0
            for sub in (sub1, sub2):
                with pytest.raises(StorageApiError) as missing_image:
                    bucket.download(sub["image_path"])
                assert str(missing_image.value.status) in {"400", "404"}
        finally:
            supabase_client.table("measurement").delete().in_(
                "submission_id", [sub1["id"], sub2["id"]]
            ).execute()
            supabase_client.table("submission").delete().in_(
                "id", [sub1["id"], sub2["id"]]
            ).execute()

    def test_teacher_batch_delete_non_roster_student_forbidden(
        self, client, test_activity, test_student
    ):
        """Teacher cannot batch delete submissions containing a non-roster student."""
        other_student = (
            supabase_client.table("student")
            .insert({"full_name": "Batch Other Student", "section": "Other Section"})
            .execute()
            .data[0]
        )
        sub_allowed = (
            supabase_client.table("submission")
            .insert(
                {
                    "activity_id": test_activity["id"],
                    "student_id": test_student["id"],
                    "image_path": f"{test_student['id']}/allowed.jpg",
                    "status": "completed",
                    "uploader_id": TEST_TEACHER_ID,
                    "uploader_role": "teacher",
                }
            )
            .execute()
            .data[0]
        )
        sub_forbidden = (
            supabase_client.table("submission")
            .insert(
                {
                    "activity_id": test_activity["id"],
                    "student_id": other_student["id"],
                    "image_path": f"{other_student['id']}/forbidden.jpg",
                    "status": "completed",
                    "uploader_id": TEST_TEACHER_ID,
                    "uploader_role": "teacher",
                }
            )
            .execute()
            .data[0]
        )

        try:
            response = client.post(
                "/api/submissions/batch-delete",
                json={"submission_ids": [sub_allowed["id"], sub_forbidden["id"]]},
            )
            assert response.status_code == 403
            assert response.json()["error"]["code"] == "NOT_ROSTER_TEACHER"

            # Verify neither was deleted because batch was aborted
            check = (
                supabase_client.table("submission")
                .select("id")
                .in_("id", [sub_allowed["id"], sub_forbidden["id"]])
                .execute()
            )
            assert len(check.data) == 2
        finally:
            supabase_client.table("submission").delete().in_(
                "id", [sub_allowed["id"], sub_forbidden["id"]]
            ).execute()
            supabase_client.table("student").delete().eq("id", other_student["id"]).execute()

    def test_batch_delete_empty_list_rejected(self, client):
        """Submitting an empty submission_ids list returns 400."""
        response = client.post(
            "/api/submissions/batch-delete",
            json={"submission_ids": []},
        )
        assert response.status_code == 400
        assert response.json()["error"]["code"] == "VALIDATION_ERROR"

    def test_batch_delete_invalid_uuid_rejected(self, client):
        """Submitting invalid UUIDs returns 400."""
        response = client.post(
            "/api/submissions/batch-delete",
            json={"submission_ids": ["not-a-valid-uuid"]},
        )
        assert response.status_code == 400
        assert response.json()["error"]["code"] == "VALIDATION_ERROR"
