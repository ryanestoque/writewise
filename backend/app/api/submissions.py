import logging
import uuid
from datetime import datetime, timezone
from enum import Enum
from typing import Any

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from pydantic import BaseModel

from app.api.assignment_access import assert_upload_allowed
from app.api.deps import get_current_teacher, get_current_user
from app.api.submission_contracts import SubmissionCreateResponse, create_upload_response
from app.api.submission_lifecycle import lifecycle_rpc
from app.core.config import settings
from app.core.image_hardening import validate_and_harden_image
from app.core.supabase import supabase_client
from app.cv.alignment import align_words_to_targets
from app.cv.pipeline import run_cv_pipeline
from app.cv.quality_gate import QualityGateRejection
from app.cv.segmentation import PostSegmentationRejection
from app.cv.tracing import segment_word_letter_zones
from app.diagnostic.engine import generate_diagnostic_overlay
from app.ml.exceptions import ModelInferenceError
from app.ml.htr import is_htr_stub_mode, predict_word_with_probs, verify_target_text
from app.ml.inference import run_letter_formation_inference
from app.scoring import get_score_provider

logger = logging.getLogger(__name__)

router = APIRouter()

_MAX_FILE_SIZE = 15 * 1024 * 1024  # 15 MB


class ScoreBandEnum(str, Enum):
    NEEDS_IMPROVEMENT = "needs_improvement"
    DEVELOPING = "developing"
    SATISFACTORY = "satisfactory"
    EXCELLENT = "excellent"


class ManualScoreRequest(BaseModel):
    letter_formation_band: ScoreBandEnum
    size_consistency_band: ScoreBandEnum
    spacing_band: ScoreBandEnum | None = None
    slant_band: ScoreBandEnum
    baseline_alignment_band: ScoreBandEnum


class BatchDeleteSubmissionsRequest(BaseModel):
    submission_ids: list[str]


def _delete_submission_artifacts(submissions: list[dict[str, Any]], actor_id: str) -> list[str]:
    """Remove photos before one cascading DB delete; failures remain retryable.

    Storage and Postgres cannot share a transaction. A failed DB delete can
    leave rows whose photos are already absent; Storage removal accepts those
    missing paths on a retry. Never discard the rows after a Storage error.
    """
    submission_ids = [submission["id"] for submission in submissions]
    image_paths = [
        submission["image_path"] for submission in submissions if submission["image_path"]
    ]

    try:
        if image_paths:
            supabase_client.storage.from_("submission-images").remove(image_paths)
    except Exception as exc:
        logger.error(
            "Submission deletion failed: stage=storage submission_ids=%s error_type=%s",
            submission_ids,
            type(exc).__name__,
        )
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail={
                "code": "INTERNAL_ERROR",
                "message": "Could not finish deleting the submission. Please try again.",
                "details": {},
            },
        ) from exc

    try:
        # One authorized transaction coordinates attempt deletion and retained work grades.
        deleted = lifecycle_rpc(
            "delete_student_submissions",
            {
                "actor_id": actor_id,
                "target_submission_ids": submission_ids,
            },
            client=supabase_client,
        )
        deleted_ids = deleted.get("deleted_ids")
        if not isinstance(deleted_ids, list) or not all(
            isinstance(sid, str) for sid in deleted_ids
        ):
            raise ValueError("Invalid deletion result")
    except HTTPException:
        raise
    except Exception as exc:
        logger.error(
            "Submission deletion failed: stage=database submission_ids=%s error_type=%s",
            submission_ids,
            type(exc).__name__,
        )
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail={
                "code": "INTERNAL_ERROR",
                "message": "Could not finish deleting the submission. Please try again.",
                "details": {},
            },
        ) from exc

    return deleted_ids


def _annotate_raw_output_words(
    raw_output: dict[str, Any],
    target_text: str,
    ml_result: Any,
    binary_crops: list[Any],
    word_transcriptions: list[str],
    word_ctc_probs: list[Any],
    word_width_ratios: list[float],
) -> list[dict[str, Any]]:
    """Attach CNN scores, aligned target words, casing notes, and letter zones to raw_output."""
    target_words = target_text.split() if target_text else []
    word_bboxes = [
        word["bbox"]
        for line in raw_output.get("lines", [])
        for word in line.get("words", [])
        if word.get("bbox")
    ]
    total_word_entries = sum(len(line.get("words", [])) for line in raw_output.get("lines", []))
    alignments = (
        align_words_to_targets(
            word_bboxes=word_bboxes,
            target_words=target_words,
            transcriptions=word_transcriptions if word_transcriptions else None,
        )
        if target_words and len(word_bboxes) == total_word_entries
        else []
    )

    casing_mismatches: list[dict[str, Any]] = []
    crop_idx = 0
    for line in raw_output.get("lines", []):
        for word in line.get("words", []):
            if ml_result and crop_idx < len(ml_result.word_scores):
                ws = ml_result.word_scores[crop_idx]
                word["letter_formation_score"] = round(ws.letter_formation_score, 2)
                word["saliency_polygons"] = ws.saliency_polygons
            else:
                word["letter_formation_score"] = None
                word["saliency_polygons"] = []

            alignment = alignments[crop_idx] if crop_idx < len(alignments) else None
            if alignment is not None:
                word["alignment_status"] = alignment.match_type
                expected_word_text = (
                    alignment.target_word if alignment.match_type == "matched" else None
                )
            elif target_words:
                expected_word_text = (
                    target_words[crop_idx] if crop_idx < len(target_words) else None
                )
            elif crop_idx < len(word_transcriptions):
                expected_word_text = word_transcriptions[crop_idx]
            else:
                expected_word_text = None

            if crop_idx < len(word_transcriptions):
                transcribed = word_transcriptions[crop_idx]
                word["transcription"] = transcribed
                if expected_word_text:
                    is_case_diff = (
                        transcribed != expected_word_text
                        and transcribed.lower() == expected_word_text.lower()
                    )
                    is_initial_cap_diff = (
                        len(transcribed) > 0
                        and len(expected_word_text) > 0
                        and expected_word_text[0].isupper()
                        and transcribed[0].islower()
                        and expected_word_text[0].lower() == transcribed[0].lower()
                    )
                    if is_case_diff:
                        casing_note = (
                            f"Target text expects '{expected_word_text}', "
                            f"but recognized '{transcribed}'."
                        )
                        word["casing_note"] = casing_note
                        casing_mismatches.append(
                            {
                                "word_index": crop_idx,
                                "expected": expected_word_text,
                                "detected": transcribed,
                                "note": casing_note,
                            }
                        )
                    elif is_initial_cap_diff:
                        exp_char = expected_word_text[0]
                        det_char = transcribed[0]
                        casing_note = (
                            f"Expected capital '{exp_char}' in '{expected_word_text}', "
                            f"but recognized lowercase '{det_char}'."
                        )
                        word["casing_note"] = casing_note
                        casing_mismatches.append(
                            {
                                "word_index": crop_idx,
                                "expected": expected_word_text,
                                "detected": transcribed,
                                "note": casing_note,
                            }
                        )

            binary_crop = (
                binary_crops[crop_idx] if binary_crops and crop_idx < len(binary_crops) else None
            )
            ctc_probs = (
                word_ctc_probs[crop_idx]
                if word_ctc_probs and crop_idx < len(word_ctc_probs)
                else None
            )
            width_ratio = (
                word_width_ratios[crop_idx]
                if word_width_ratios and crop_idx < len(word_width_ratios)
                else 1.0
            )
            if expected_word_text and word.get("bbox"):
                zones = segment_word_letter_zones(
                    binary_crop=binary_crop,
                    word_bbox=word["bbox"],
                    expected_text=expected_word_text,
                    ctc_probs=ctc_probs,
                    effective_width_ratio=width_ratio,
                )
                word["letter_zones"] = [
                    {
                        "char": z.char,
                        "bbox": z.bbox,
                        "confidence": z.confidence,
                        "peak_t": z.peak_t,
                    }
                    for z in zones
                ]
            else:
                word["letter_zones"] = []

            crop_idx += 1

    return casing_mismatches


@router.post("", status_code=status.HTTP_201_CREATED, response_model=SubmissionCreateResponse)
async def create_submission(
    image: UploadFile = File(...),
    activity_id: str = Form(...),
    student_id: str = Form(...),
    bypass_text_check: bool = Form(False),
    caller: dict = Depends(get_current_user),
):
    caller_id = caller.get("sub")
    caller_role = caller.get("role")

    # --- Validation ---

    # 1. Validate UUIDs
    try:
        uuid.UUID(activity_id)
        uuid.UUID(student_id)
    except ValueError:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "code": "VALIDATION_ERROR",
                "message": "activity_id and student_id must be valid UUIDs.",
                "details": {},
            },
        )

    # 2. Read file and check size
    file_bytes = await image.read()
    if len(file_bytes) > _MAX_FILE_SIZE:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "code": "FILE_TOO_LARGE",
                "message": "Image file must be 15 MB or smaller.",
                "details": {
                    "max_bytes": _MAX_FILE_SIZE,
                    "actual_bytes": len(file_bytes),
                },
            },
        )

    # 3. Fetch activity details
    activity_res = (
        supabase_client.table("activity")
        .select("id, target_text, is_take_home, created_by, due_at, close_after_due")
        .eq("id", activity_id)
        .execute()
    )
    if not activity_res.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={
                "code": "NOT_FOUND",
                "message": "Activity not found.",
                "details": {},
            },
        )
    activity_row = activity_res.data[0]
    target_text: str = activity_row["target_text"]
    expected_word_count = len(target_text.split())

    # 4. Role-conditional authorization
    if caller_role == "teacher":
        if activity_row["created_by"] != caller_id:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail={"code": "NOT_FOUND", "message": "Activity not found.", "details": {}},
            )
        roster_res = (
            supabase_client.table("teacher_student")
            .select("student_id")
            .eq("teacher_id", caller_id)
            .eq("student_id", student_id)
            .execute()
        )
        if not roster_res.data:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail={
                    "code": "NOT_FOUND",
                    "message": "Student not found on your roster.",
                    "details": {},
                },
            )
    elif caller_role == "parent":
        # Check 1: Parent linked to student
        parent_link_res = (
            supabase_client.table("student_parent")
            .select("student_id")
            .eq("parent_id", caller_id)
            .eq("student_id", student_id)
            .execute()
        )
        if not parent_link_res.data:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail={"code": "NOT_FOUND", "message": "Student not found.", "details": {}},
            )

        # Check 2: Activity must be take-home
        if not activity_row.get("is_take_home"):
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail={"code": "NOT_FOUND", "message": "Activity not found.", "details": {}},
            )

        # Check 3: Activity creator teacher is linked to student
        teacher_link_res = (
            supabase_client.table("teacher_student")
            .select("student_id")
            .eq("teacher_id", activity_row["created_by"])
            .eq("student_id", student_id)
            .execute()
        )
        if not teacher_link_res.data:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail={"code": "NOT_FOUND", "message": "Activity not found.", "details": {}},
            )
    else:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"code": "FORBIDDEN", "message": "Invalid role.", "details": {}},
        )

    accepted_at = datetime.now(timezone.utc)
    assert_upload_allowed(activity_row, student_id, caller_role, accepted_at)

    # 5. Image hardening: magic-byte check, decompression-bomb cap, EXIF strip
    hardened_bytes = validate_and_harden_image(file_bytes)

    # 6. Run the full CV pipeline (ARCHITECTURE §8):
    #    quality gate → preprocessing → deskew → segmentation →
    #    post-segmentation gate → feature extraction.
    #    Both QualityGateRejection and PostSegmentationRejection are caught
    #    and persisted as rejected submissions, then surfaced as 422.
    rejection = None
    pipeline_result = None
    htr_transcribe_fn = (
        None
        if is_htr_stub_mode()
        else (lambda gray, mask: predict_word_with_probs(gray, binary_mask=mask)[0])
    )
    try:
        pipeline_result = run_cv_pipeline(
            hardened_bytes,
            expected_word_count,
            target_text=target_text,
            transcribe_fn=htr_transcribe_fn,
        )
    except QualityGateRejection as exc:
        rejection = {
            "code": exc.code,
            "message": exc.message,
            "details": {
                "measured_value": exc.measured_value,
                "threshold": exc.threshold,
            },
        }
    except PostSegmentationRejection as exc:
        details: dict[str, Any] = {
            "detected_words": exc.detected_words,
            "expected_words": exc.expected_words,
        }
        if exc.detected_text:
            details["detected_text"] = exc.detected_text
        rejection = {
            "code": exc.code,
            "message": exc.message,
            "details": details,
        }

    # 6b. Run HTR text verification against target prompt (single pass with CTC probs)
    htr_detected_text: str | None = None
    htr_similarity: float | None = None
    word_transcriptions: list[str] = []
    word_ctc_probs: list[Any] = []
    word_width_ratios: list[float] = []

    if pipeline_result and pipeline_result.word_crops:
        has_masks = len(pipeline_result.binary_crops) == len(pipeline_result.word_crops)
        masks = (
            pipeline_result.binary_crops if has_masks else [None] * len(pipeline_result.word_crops)
        )
        for crop, mask in zip(pipeline_result.word_crops, masks):
            text, probs, width_ratio = predict_word_with_probs(crop, binary_mask=mask)
            word_transcriptions.append(text)
            word_ctc_probs.append(probs)
            word_width_ratios.append(width_ratio)
        htr_detected_text = " ".join(w for w in word_transcriptions if w)

    if rejection and rejection["code"] == "SEGMENTATION_COUNT_MISMATCH" and htr_detected_text:
        rejection["details"]["detected_text"] = htr_detected_text

    if not rejection and pipeline_result and pipeline_result.word_crops and target_text:
        _is_match, detected_text, similarity = verify_target_text(
            pipeline_result.word_crops,
            target_text=target_text,
            binary_masks=pipeline_result.binary_crops if pipeline_result.binary_crops else None,
            similarity_threshold=0.65,
            detected_words=word_transcriptions,
        )
        htr_detected_text = detected_text
        htr_similarity = round(similarity, 3)

    # 6c. Run CNN inference for letter formation on valid pipelines (ML_PIPELINE §8, §11)
    ml_result = None
    if not rejection:
        try:
            word_bboxes = [
                word.bbox for line in pipeline_result.measurement.lines for word in line.words
            ]
            ml_result = run_letter_formation_inference(
                pipeline_result.word_crops,
                word_bboxes=word_bboxes,
            )
        except ModelInferenceError as exc:
            logger.error("Letter formation inference failed: %s", exc)
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail={
                    "code": "MODEL_INFERENCE_ERROR",
                    "message": "Failed to run handwriting model inference.",
                    "details": {"error": str(exc)},
                },
            )

    # --- Upload & Persist ---

    # 7. Pre-generate submission UUID (need it for Storage path before DB insert)
    submission_id = str(uuid.uuid4())

    # 8. Construct image path per DATABASE §7/§11 convention
    image_path = f"{student_id}/{submission_id}.jpg"

    # 9. Upload to Supabase Storage (service-role key, bypasses RLS)
    # When the worksheet image was scale-normalized or deskewed, upload the
    # normalized image so stored pixels match measurement coordinates 1:1.
    image_to_upload = (
        pipeline_result.normalized_image_bytes
        if pipeline_result and pipeline_result.normalized_image_bytes
        else (
            pipeline_result.deskewed_image_bytes
            if pipeline_result
            and pipeline_result.deskewed_image_bytes
            and abs(pipeline_result.deskew_angle) >= 0.1
            else hardened_bytes
        )
    )
    storage_res = supabase_client.storage.from_("submission-images").upload(
        path=image_path,
        file=image_to_upload,
        file_options={"content-type": "image/jpeg"},
    )
    # The supabase-py storage client raises on failure, but check defensively
    if hasattr(storage_res, "error") and storage_res.error:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail={
                "code": "INTERNAL_ERROR",
                "message": "Failed to upload image to storage.",
                "details": {},
            },
        )

    # 10. Insert submission row
    lifecycle_rpc(
        "record_student_submission",
        {
            "actor_id": caller_id,
            "target_activity_id": activity_id,
            "target_student_id": student_id,
            "payload": {
                "id": submission_id,
                "activity_id": activity_id,
                "student_id": student_id,
                "image_path": image_path,
                "status": "rejected" if rejection else "processing",
                "rejection_code": rejection["code"] if rejection else None,
                "rejection_details": rejection["message"] if rejection else None,
                "uploader_role": caller_role,
                "accepted_at": accepted_at.isoformat(),
            },
        },
        client=supabase_client,
    )

    # 11. Rejected: return 422 with the standard error envelope (API_SPEC §3.3)
    if rejection:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail={
                "code": rejection["code"],
                "message": rejection["message"],
                "details": {
                    "submission_id": submission_id,
                    **rejection["details"],
                },
            },
        )

    # --- Pipeline succeeded: persist measurement & complete submission ---

    measurement_data = pipeline_result.measurement
    aggregate = measurement_data.aggregate
    raw_output = measurement_data.to_dict()

    casing_mismatches = _annotate_raw_output_words(
        raw_output=raw_output,
        target_text=target_text,
        ml_result=ml_result,
        binary_crops=pipeline_result.binary_crops or [],
        word_transcriptions=word_transcriptions,
        word_ctc_probs=word_ctc_probs,
        word_width_ratios=word_width_ratios,
    )

    if htr_detected_text:
        raw_output["detected_text"] = htr_detected_text
        raw_output["transcription_similarity"] = htr_similarity

    if casing_mismatches:
        raw_output["casing_mismatches"] = casing_mismatches

    if "aggregate" in raw_output:
        raw_output["aggregate"]["letter_formation"] = {
            "mean": round(ml_result.aggregate_mean, 2),
            "std": round(ml_result.aggregate_std, 2),
        }

    # 11b. Diagnostic Overlay generation (PRD §7.4, DESIGN §7.4)
    overlay_dict = None
    try:
        overlay_dict = generate_diagnostic_overlay(raw_output)
    except Exception as exc:
        logger.error(
            "Diagnostic overlay generation failed for submission_id=%s: %s",
            submission_id,
            exc,
        )

    # 11c. Compute criterion scores via active ScoreProvider (ARCHITECTURE §10, ML_PIPELINE §6.5)
    score_provider = get_score_provider()
    computed_scores = score_provider.compute_scores(aggregate, ml_result)

    # 12. Insert measurement row (DATABASE §8)
    measurement_row = {
        "submission_id": submission_id,
        # Raw CV aggregates — 5 pairs from the CV pipeline.
        "slant_mean": aggregate.slant.mean,
        "slant_std": aggregate.slant.std,
        "word_spacing_mean": aggregate.word_spacing.mean,
        "word_spacing_std": aggregate.word_spacing.std,
        "letter_spacing_mean": aggregate.letter_spacing.mean,
        "letter_spacing_std": aggregate.letter_spacing.std,
        "baseline_deviation_mean": aggregate.baseline_deviation.mean,
        "baseline_deviation_std": aggregate.baseline_deviation.std,
        "size_consistency_mean": aggregate.size_consistency.mean,
        "size_consistency_std": aggregate.size_consistency.std,
        # Letter formation aggregates from CNN inference
        "letter_formation_mean": round(ml_result.aggregate_mean, 2),
        "letter_formation_std": round(ml_result.aggregate_std, 2),
        # Score columns (populated when CalibratedScoreProvider is active; NULL in Phase 1)
        **computed_scores.to_db_dict(),
        # Full pipeline output for diagnostic overlay / downstream use.
        "raw_output": raw_output,
        "overlay": overlay_dict,
    }

    measurement_res = supabase_client.table("measurement").insert(measurement_row).execute()
    if not measurement_res.data:
        logger.error("Failed to insert measurement for submission_id=%s", submission_id)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail={
                "code": "INTERNAL_ERROR",
                "message": "Failed to save measurement data.",
                "details": {},
            },
        )

    # 13. Update submission status to 'completed' (ARCHITECTURE §8 step 8)
    lifecycle_rpc(
        "complete_student_submission",
        {
            "actor_id": caller_id,
            "target_submission_id": submission_id,
        },
        client=supabase_client,
    )

    # 14. Return API_SPEC §3.3 success response shape
    result = {
        "submission_id": submission_id,
        "status": "completed",
        "measurement": {
            "aggregate": {
                "slant": {"mean": aggregate.slant.mean, "std": aggregate.slant.std},
                "word_spacing": {
                    "mean": aggregate.word_spacing.mean,
                    "std": aggregate.word_spacing.std,
                },
                "letter_spacing": {
                    "mean": aggregate.letter_spacing.mean,
                    "std": aggregate.letter_spacing.std,
                },
                "baseline_deviation": {
                    "mean": aggregate.baseline_deviation.mean,
                    "std": aggregate.baseline_deviation.std,
                },
                "size_consistency": {
                    "mean": aggregate.size_consistency.mean,
                    "std": aggregate.size_consistency.std,
                },
                "letter_formation": {
                    "mean": round(ml_result.aggregate_mean, 2),
                    "std": round(ml_result.aggregate_std, 2),
                },
            },
            "scores": computed_scores.to_dict(),
            "raw_output": raw_output,
            "overlay": overlay_dict,
        },
    }
    return create_upload_response(submission_id, result["measurement"], caller_role)


@router.patch("/{submission_id}/manual-score")
async def submit_manual_score(
    submission_id: str,
    body: ManualScoreRequest,
    teacher: dict = Depends(get_current_teacher),
):
    """Enters or updates the teacher's independent rubric grade (Phase 1 calibration input).

    API_SPEC §3.3:
    - Teacher only, owning the student on this submission.
    - 403 MANUAL_SCORING_DISABLED when SCORING_ENGINE=calibrated.
    """
    teacher_id = teacher.get("sub")

    # 1. Check SCORING_ENGINE mode
    if settings.SCORING_ENGINE != "manual":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "MANUAL_SCORING_DISABLED",
                "message": "Manual scoring is only available in Phase 1 (SCORING_ENGINE=manual).",
                "details": {},
            },
        )

    # 2. Validate UUID
    try:
        uuid.UUID(submission_id)
    except ValueError:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "code": "VALIDATION_ERROR",
                "message": "submission_id must be a valid UUID.",
                "details": {},
            },
        )

    # 3. Verify submission exists
    sub_res = (
        supabase_client.table("submission")
        .select("id, activity_id, student_id, status")
        .eq("id", submission_id)
        .execute()
    )
    if not sub_res.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={
                "code": "NOT_FOUND",
                "message": "Submission not found.",
                "details": {},
            },
        )
    submission = sub_res.data[0]

    activity = (
        supabase_client.table("activity")
        .select("id")
        .eq("id", submission["activity_id"])
        .eq("created_by", teacher_id)
        .execute()
        .data
    )
    if not activity:
        raise HTTPException(
            404,
            detail={
                "code": "NOT_FOUND",
                "message": "Submission not found.",
                "details": {},
            },
        )

    # 4. Verify student is on this teacher's roster
    roster_res = (
        supabase_client.table("teacher_student")
        .select("student_id")
        .eq("teacher_id", teacher_id)
        .eq("student_id", submission["student_id"])
        .execute()
    )
    if not roster_res.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={
                "code": "NOT_FOUND",
                "message": "Submission not found on your roster.",
                "details": {},
            },
        )

    # 5. Check submission status is completed
    if submission["status"] != "completed":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "code": "INVALID_SUBMISSION_STATUS",
                "message": "Cannot score an uncompleted submission.",
                "details": {"status": submission["status"]},
            },
        )

    # 6. Save rubric and redraft changed results in the same work transaction.
    score_payload = {
        "letter_formation_band": body.letter_formation_band.value,
        "size_consistency_band": body.size_consistency_band.value,
        "spacing_band": body.spacing_band.value if body.spacing_band is not None else None,
        "slant_band": body.slant_band.value,
        "baseline_alignment_band": body.baseline_alignment_band.value,
        "graded_by": teacher_id,
    }

    row = lifecycle_rpc(
        "save_manual_submission_score",
        {
            "actor_id": teacher_id,
            "target_submission_id": submission_id,
            "payload": score_payload,
        },
        client=supabase_client,
    )

    # 8. Return response matching API_SPEC §3.3
    return {
        "submission_id": submission_id,
        "manual_score": {
            "letter_formation_band": row["letter_formation_band"],
            "letter_formation_score": float(row["letter_formation_score"])
            if row.get("letter_formation_score") is not None
            else None,
            "size_consistency_band": row["size_consistency_band"],
            "size_consistency_score": float(row["size_consistency_score"])
            if row.get("size_consistency_score") is not None
            else None,
            "spacing_band": row["spacing_band"],
            "spacing_score": float(row["spacing_score"])
            if row.get("spacing_score") is not None
            else None,
            "slant_band": row["slant_band"],
            "slant_score": float(row["slant_score"])
            if row.get("slant_score") is not None
            else None,
            "baseline_alignment_band": row["baseline_alignment_band"],
            "baseline_alignment_score": float(row["baseline_alignment_score"])
            if row.get("baseline_alignment_score") is not None
            else None,
        },
        "graded_by": row["graded_by"],
        "created_at": row["created_at"],
    }


@router.delete("/{submission_id}", status_code=status.HTTP_200_OK)
async def delete_submission(
    submission_id: str,
    caller: dict = Depends(get_current_user),
):
    caller_id = caller.get("sub")
    caller_role = caller.get("role")

    # 1. Validate UUID format
    try:
        uuid.UUID(submission_id)
    except ValueError:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "code": "VALIDATION_ERROR",
                "message": "submission_id must be a valid UUID.",
                "details": {},
            },
        )

    # 2. Fetch submission row
    sub_res = (
        supabase_client.table("submission")
        .select("id, student_id, uploader_id, uploader_role, image_path")
        .eq("id", submission_id)
        .execute()
    )
    if not sub_res.data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={
                "code": "NOT_FOUND",
                "message": "Submission not found.",
                "details": {},
            },
        )
    submission = sub_res.data[0]
    student_id = submission["student_id"]
    uploader_id = submission["uploader_id"]

    # 3. Role-based authorization
    if caller_role == "teacher":
        # Check roster link: teacher must teach this student
        roster_check = (
            supabase_client.table("teacher_student")
            .select("teacher_id")
            .eq("teacher_id", caller_id)
            .eq("student_id", student_id)
            .execute()
        )
        if not roster_check.data:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={
                    "code": "NOT_ROSTER_TEACHER",
                    "message": "You can only delete submissions for students on your roster.",
                    "details": {},
                },
            )
    elif caller_role == "parent":
        # Parent must be the uploader
        if uploader_id != caller_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={
                    "code": "NOT_SUBMISSION_UPLOADER",
                    "message": "Parents can only delete submissions they personally uploaded.",
                    "details": {},
                },
            )
        # Parent must be linked to the child
        link_check = (
            supabase_client.table("student_parent")
            .select("parent_id")
            .eq("parent_id", caller_id)
            .eq("student_id", student_id)
            .execute()
        )
        if not link_check.data:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={
                    "code": "NOT_CHILD_PARENT",
                    "message": "You are not linked to this student.",
                    "details": {},
                },
            )
        # Cannot delete if teacher has already entered manual_score
        score_check = (
            supabase_client.table("manual_score")
            .select("id")
            .eq("submission_id", submission_id)
            .execute()
        )
        if score_check.data:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={
                    "code": "SUBMISSION_ALREADY_GRADED",
                    "message": (
                        "This worksheet has already been graded by the teacher "
                        "and cannot be deleted."
                    ),
                    "details": {},
                },
            )
    else:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "FORBIDDEN",
                "message": "Unauthorized role for submission deletion.",
                "details": {},
            },
        )

    # 4. Remove photos, then delete the row and its dependent records atomically in Postgres.
    _delete_submission_artifacts([submission], caller_id)

    return {"id": submission_id, "deleted": True}


@router.post("/batch-delete", status_code=status.HTTP_200_OK)
async def batch_delete_submissions(
    body: BatchDeleteSubmissionsRequest,
    caller: dict = Depends(get_current_user),
):
    caller_id = caller.get("sub")
    caller_role = caller.get("role")

    # 1. Validate payload length
    if not body.submission_ids:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "code": "VALIDATION_ERROR",
                "message": "submission_ids list cannot be empty.",
                "details": {},
            },
        )

    if len(body.submission_ids) > 100:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "code": "VALIDATION_ERROR",
                "message": "Cannot delete more than 100 submissions in a single batch.",
                "details": {},
            },
        )

    # 2. Validate UUID format
    validated_ids: list[str] = []
    for sid in body.submission_ids:
        try:
            uuid.UUID(sid)
            validated_ids.append(sid)
        except (ValueError, TypeError):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={
                    "code": "VALIDATION_ERROR",
                    "message": f"Invalid UUID: {sid}",
                    "details": {"invalid_id": sid},
                },
            )

    unique_ids = list(dict.fromkeys(validated_ids))

    # 3. Fetch submissions
    sub_res = (
        supabase_client.table("submission")
        .select("id, student_id, uploader_id, uploader_role, image_path")
        .in_("id", unique_ids)
        .execute()
    )
    submissions = sub_res.data or []
    if not submissions:
        return {"deleted_count": 0, "deleted_ids": []}

    student_ids = list({s["student_id"] for s in submissions})

    # 4. Role-based authorization
    if caller_role == "teacher":
        roster_check = (
            supabase_client.table("teacher_student")
            .select("student_id")
            .eq("teacher_id", caller_id)
            .in_("student_id", student_ids)
            .execute()
        )
        linked_students = {row["student_id"] for row in (roster_check.data or [])}
        unauthorized_students = set(student_ids) - linked_students
        if unauthorized_students:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={
                    "code": "NOT_ROSTER_TEACHER",
                    "message": "You can only delete submissions for students on your roster.",
                    "details": {},
                },
            )
    elif caller_role == "parent":
        for sub in submissions:
            if sub["uploader_id"] != caller_id:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail={
                        "code": "NOT_SUBMISSION_UPLOADER",
                        "message": "Parents can only delete submissions they personally uploaded.",
                        "details": {},
                    },
                )
        parent_check = (
            supabase_client.table("student_parent")
            .select("student_id")
            .eq("parent_id", caller_id)
            .in_("student_id", student_ids)
            .execute()
        )
        linked_children = {row["student_id"] for row in (parent_check.data or [])}
        if set(student_ids) - linked_children:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={
                    "code": "NOT_CHILD_PARENT",
                    "message": "You are not linked to all selected students.",
                    "details": {},
                },
            )

        found_ids = [s["id"] for s in submissions]
        score_check = (
            supabase_client.table("manual_score")
            .select("submission_id")
            .in_("submission_id", found_ids)
            .execute()
        )
        if score_check.data:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={
                    "code": "SUBMISSION_ALREADY_GRADED",
                    "message": (
                        "One or more selected worksheets have already been graded by the teacher "
                        "and cannot be deleted."
                    ),
                    "details": {},
                },
            )
    else:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "FORBIDDEN",
                "message": "Unauthorized role for submission deletion.",
                "details": {},
            },
        )

    # 5. Remove photos, then delete the batch and its dependent records in one DB statement.
    deleted_ids = _delete_submission_artifacts(submissions, caller_id)

    return {"deleted_count": len(deleted_ids), "deleted_ids": deleted_ids}
