"""CV Pipeline Orchestrator (CV_PIPELINE.md §9).

Executes Stages 1 through 6 synchronously on an input worksheet image and returns
both structured measurement data and CNN handoff word crops.
"""

from dataclasses import dataclass, field
from typing import Callable, List, Optional, Sequence, Tuple

import cv2
import numpy as np

from app.cv.features import extract_features
from app.cv.guide_lines import DeskewResult, detect_and_deskew
from app.cv.models import MeasurementData
from app.cv.preprocessing import preprocess, preprocess_array
from app.cv.quality_gate import run_quality_gate
from app.cv.segmentation import segment_lines_and_words

# Canonical midline-to-baseline height in pixels (CV_PIPELINE §3a).
# At 100 px every fixed pixel floor in segmentation, baseline, and tracing sits
# below its proportional counterpart, keeping behavior consistent across devices
# and capture distances.
CANONICAL_UNIT_HEIGHT_PX = 100

# Upper bound on the working image's long side after upscaling so compact writing
# on high-resolution frames cannot blow up memory usage in the single worker.
MAX_WORKING_LONG_SIDE_PX = 5200

_MIN_SCALE_FACTOR = 0.33
_MAX_SCALE_FACTOR = 3.0
_IDENTITY_TOLERANCE = 0.10
_RETRY_PROBE_SCALE = 2.0


def choose_scale_factor(
    unit_heights: Sequence[float],
    image_shape: Optional[Tuple[int, int]] = None,
) -> float:
    """Compute resize factor to bring median guideline unit height to CANONICAL_UNIT_HEIGHT_PX.

    Parameters
    ----------
    unit_heights : Sequence[float]
        Detected midline-to-baseline distances in pixels.
    image_shape : Optional[Tuple[int, int]]
        ``(height, width)`` of the source image. When provided, upscaling is capped
        so the resized long side does not exceed ``MAX_WORKING_LONG_SIDE_PX``.

    Returns
    -------
    float
        Scale factor to apply to the source image, or ``1.0`` when no resize is
        needed (missing guidelines, within ±10% of canonical height, or already
        above the working pixel budget for an upscale).
    """
    valid = [float(u) for u in unit_heights if u > 0]
    if not valid:
        return 1.0

    median_unit = float(np.median(valid))
    raw_scale = CANONICAL_UNIT_HEIGHT_PX / median_unit

    if abs(raw_scale - 1.0) <= _IDENTITY_TOLERANCE:
        return 1.0

    scale = max(_MIN_SCALE_FACTOR, min(_MAX_SCALE_FACTOR, raw_scale))

    if image_shape is not None and scale > 1.0:
        long_side = max(image_shape[:2])
        if long_side > 0:
            max_allowed = MAX_WORKING_LONG_SIDE_PX / float(long_side)
            if max_allowed <= 1.0:
                return 1.0
            scale = min(scale, max_allowed)
            if abs(scale - 1.0) <= _IDENTITY_TOLERANCE:
                return 1.0

    return float(scale)


def _resize_image(image: np.ndarray, scale: float) -> np.ndarray:
    """Resize an image by *scale* using area downsampling or cubic upsampling."""
    h, w = image.shape[:2]
    new_w = max(1, int(round(w * scale)))
    new_h = max(1, int(round(h * scale)))
    interp = cv2.INTER_AREA if scale < 1.0 else cv2.INTER_CUBIC
    return cv2.resize(image, (new_w, new_h), interpolation=interp)


def _encode_jpeg(image: np.ndarray) -> Optional[bytes]:
    """Encode BGR image to EXIF-free JPEG bytes."""
    success, enc = cv2.imencode(".jpg", image, [int(cv2.IMWRITE_JPEG_QUALITY), 95])
    return enc.tobytes() if success else None


def _unit_heights_from_deskew(deskew: DeskewResult) -> List[float]:
    return [float(b - m) for m, b in zip(deskew.midline_y, deskew.baseline_y) if b > m]


@dataclass
class CVPipelineResult:
    """Output of the complete CV pipeline."""

    measurement: MeasurementData
    word_crops: List[np.ndarray]  # Deskewed grayscale crops for CNN (§7)
    binary_crops: List[np.ndarray] = field(default_factory=list)
    deskewed_image_bytes: Optional[bytes] = None
    deskew_angle: float = 0.0
    normalized_image_bytes: Optional[bytes] = None


def run_cv_pipeline(
    image_bytes: bytes,
    expected_word_count: Optional[int] = None,
    target_text: Optional[str] = None,
    transcribe_fn: Optional[Callable[[np.ndarray, Optional[np.ndarray]], str]] = None,
) -> CVPipelineResult:
    """Execute the full CV feature extraction pipeline.

    Parameters
    ----------
    image_bytes : bytes
        Validated, EXIF-stripped JPEG image bytes.
    expected_word_count : Optional[int]
        Target text word count for the post-segmentation gate check (§5.3).
    target_text : Optional[str]
        Optional target prompt text for width-prior and HTR reconciliation.
    transcribe_fn : Optional[Callable[[np.ndarray, Optional[np.ndarray]], str]]
        Optional HTR callback used by Pass C tie-breaking on borderline mismatches.

    Returns
    -------
    CVPipelineResult
        Structured measurements and grayscale word crops.

    Raises
    ------
    QualityGateRejection
        If image fails blur, brightness, contrast, or resolution checks.
    PostSegmentationRejection
        If detected word count deviates significantly from expected count,
        or if handwriting is printed rather than cursive (QUALITY_GATE_SCRIPT_NOT_CURSIVE).
    """
    # 1. Stage 1: Quality Gate
    run_quality_gate(image_bytes)

    # 2. Stage 2: First-pass preprocessing & guide-line detection at native resolution
    prep = preprocess(image_bytes)
    deskew = detect_and_deskew(prep)
    was_resized = False

    # 3. Stage 3a: Scale normalization to CANONICAL_UNIT_HEIGHT_PX
    source_color = prep.color
    if source_color is not None:
        source_shape = (source_color.shape[0], source_color.shape[1])

        if not deskew.baseline_y:
            # Thin (~1 px) rulings on distant or low-detail shots can be erased by
            # the 3x3 median blur at native resolution. Retry once on an upscaled
            # copy within the working pixel budget.
            long_side = max(source_shape)
            retry_scale = min(_RETRY_PROBE_SCALE, MAX_WORKING_LONG_SIDE_PX / float(long_side))
            if retry_scale > 1.0 + _IDENTITY_TOLERANCE:
                retry_prep = preprocess_array(_resize_image(source_color, retry_scale))
                retry_deskew = detect_and_deskew(retry_prep)
                if retry_deskew.baseline_y:
                    native_units = [
                        u / retry_scale for u in _unit_heights_from_deskew(retry_deskew)
                    ]
                    target_scale = choose_scale_factor(native_units, image_shape=source_shape)
                    if (
                        target_scale == 1.0
                        or abs(target_scale - retry_scale) / retry_scale <= _IDENTITY_TOLERANCE
                    ):
                        deskew = retry_deskew
                        was_resized = True
                    else:
                        pass2_prep = preprocess_array(_resize_image(source_color, target_scale))
                        pass2_deskew = detect_and_deskew(pass2_prep)
                        deskew = pass2_deskew if pass2_deskew.baseline_y else retry_deskew
                        was_resized = True
        else:
            native_units = _unit_heights_from_deskew(deskew)
            target_scale = choose_scale_factor(native_units, image_shape=source_shape)
            if target_scale != 1.0:
                pass2_prep = preprocess_array(_resize_image(source_color, target_scale))
                pass2_deskew = detect_and_deskew(pass2_prep)
                if pass2_deskew.baseline_y:
                    deskew = pass2_deskew
                    was_resized = True

    if was_resized:
        normalized_image_bytes = (
            deskew.deskewed_image_bytes
            if deskew.deskewed_image_bytes is not None
            else (_encode_jpeg(deskew.color) if deskew.color is not None else None)
        )
    else:
        normalized_image_bytes = deskew.deskewed_image_bytes

    # 4. Stage 4: Segmentation & Post-Segmentation Gate
    target_words = target_text.split() if target_text else None
    if expected_word_count is None and target_words:
        expected_word_count = len(target_words)
    segmentation = segment_lines_and_words(
        deskew=deskew,
        expected_word_count=expected_word_count,
        target_words=target_words,
        transcribe_fn=transcribe_fn,
    )

    # 5. Stage 5: Feature Extraction & Output Assembly
    measurement = extract_features(segmentation, deskew)

    # Collect grayscale and binary crops for CNN handoff (§7)
    word_crops: List[np.ndarray] = []
    binary_crops: List[np.ndarray] = []
    for line in segmentation.lines:
        for word in line.words:
            word_crops.append(word.gray_crop)
            binary_crops.append(word.binary_crop)

    return CVPipelineResult(
        measurement=measurement,
        word_crops=word_crops,
        binary_crops=binary_crops,
        deskewed_image_bytes=deskew.deskewed_image_bytes,
        deskew_angle=deskew.deskew_angle,
        normalized_image_bytes=normalized_image_bytes,
    )
