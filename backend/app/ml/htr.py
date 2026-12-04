"""SimpleHTR word-level text recognition and target text verification (CTC HTR).

Provides inference on deskewed word crops to transcribe cursive words and verify
that the uploaded worksheet matches the activity's target prompt.

In stub mode (ENVIRONMENT=test or dev with no HTR_MODEL_ARTIFACT_PATH),
returns matching or simulated transcriptions without loading real weights.
"""

import logging
from typing import Any, Optional, Tuple

import cv2
import numpy as np

from app.core.config import settings

logger = logging.getLogger(__name__)

# Standard vocabulary for IAM Words model ([UNK] at index 0 + 78 characters)
DEFAULT_VOCABULARY = ["[UNK]"] + list(
    "!\"#&'()*+,-./0123456789:;?ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"
)


# Standard word crop dimensions (SimpleHTR design)
HTR_IMAGE_WIDTH = 128
HTR_IMAGE_HEIGHT = 32

# Module-level singleton
_htr_model: Any = None
_htr_stub_mode: bool = False
_vocabulary: list[str] = DEFAULT_VOCABULARY


def _should_use_stub() -> bool:
    """Determine whether to use stub mode for HTR."""
    if settings.ENVIRONMENT == "test":
        return True
    if not getattr(settings, "HTR_MODEL_ARTIFACT_PATH", ""):
        return True
    return False


def is_htr_stub_mode() -> bool:
    """Check if HTR stub mode is active."""
    return _htr_stub_mode or _should_use_stub()


def load_htr_model() -> None:
    """Load the HTR model artifact or activate stub mode.

    Called once at application startup via FastAPI lifespan.
    """
    global _htr_model, _htr_stub_mode

    if _should_use_stub():
        _htr_stub_mode = True
        logger.info(
            "HTR model loader: stub mode active (ENVIRONMENT=%s, HTR_MODEL_ARTIFACT_PATH=%s)",
            settings.ENVIRONMENT,
            getattr(settings, "HTR_MODEL_ARTIFACT_PATH", "<empty>"),
        )
        return

    htr_path = getattr(settings, "HTR_MODEL_ARTIFACT_PATH", "")
    try:
        import tensorflow as tf

        from app.ml.cache import get_cached_model_path

        local_model_path = get_cached_model_path(settings.MODEL_STORAGE_BUCKET, htr_path)
        _htr_model = tf.keras.models.load_model(str(local_model_path), compile=False)
        _htr_stub_mode = False
        logger.info("HTR model loader: model loaded successfully from %s", local_model_path)

    except Exception as exc:
        logger.error(
            "HTR model failed to load (%s). Falling back to stub mode: %s",
            htr_path,
            exc,
        )
        _htr_stub_mode = True


def get_htr_model() -> Any:
    """Return the loaded HTR model, or None if in stub mode."""
    return _htr_model


def suppress_notebook_rulings(
    crop: np.ndarray,
    binary_mask: Optional[np.ndarray] = None,
) -> np.ndarray:
    """Suppress 3-line blue-red notebook ruling lines from a word crop.

    Uses HSV color filtering (if BGR image) and morphological horizontal line extraction
    with vertical stroke intersection preservation to erase ruling line artifacts while
    preserving cursive handwriting loops and stems.

    Parameters
    ----------
    crop : np.ndarray
        Grayscale (HxW) or BGR (HxWx3) image crop.
    binary_mask : Optional[np.ndarray], default=None
        Optional binary mask (ink > 0) to assist line extraction.

    Returns
    -------
    np.ndarray
        Cleaned single-channel grayscale crop (HxW, uint8).
    """
    if crop is None or crop.size == 0:
        return crop

    if len(crop.shape) == 3 and crop.shape[2] == 3:
        # BGR image: use HSV color channel analysis to detect blue and red ruling lines
        hsv = cv2.cvtColor(crop, cv2.COLOR_BGR2HSV)
        # Blue lines: H in [80, 135], S > 40, V > 50
        blue_mask = cv2.inRange(hsv, (80, 40, 50), (135, 255, 255))
        # Red lines: H in [0, 15] or [165, 180], S > 40, V > 50
        red_mask1 = cv2.inRange(hsv, (0, 40, 50), (15, 255, 255))
        red_mask2 = cv2.inRange(hsv, (165, 40, 50), (180, 255, 255))
        color_ruling_mask = blue_mask | red_mask1 | red_mask2

        gray = cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY)
        # Neutralize color ruling pixels to white background if they are not very dark stroke pixels
        dark_stroke_mask = gray < 60
        ruling_pixels = (color_ruling_mask > 0) & (~dark_stroke_mask)
        gray[ruling_pixels] = 255
    else:
        gray = crop.copy()

    h, w = gray.shape[:2]
    if h < 5 or w < 10:
        return gray

    # Obtain binary image for structural line detection
    if binary_mask is not None and binary_mask.shape[:2] == (h, w):
        bin_img = (binary_mask > 0).astype(np.uint8) * 255
    else:
        _, bin_img = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)

    # Detect horizontal lines spanning at least 15% of crop width
    line_k_w = max(10, int(w * 0.15))
    h_kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (line_k_w, 1))
    horizontal_lines = cv2.morphologyEx(bin_img, cv2.MORPH_OPEN, h_kernel)

    if not np.any(horizontal_lines > 0):
        return gray

    # Detect vertical/diagonal strokes to protect intersections (stem of l, t, b, h, etc.)
    v_kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (1, 3))
    vertical_strokes = cv2.morphologyEx(bin_img, cv2.MORPH_OPEN, v_kernel)

    # Pure ruling line pixels (horizontal line minus vertical stroke elements)
    ruling_mask = cv2.subtract(horizontal_lines, vertical_strokes)

    if np.any(ruling_mask > 0):
        # Replace ruling line pixels with local white background
        gray[ruling_mask > 0] = 255
        # Apply subtle vertical closing to bridge micro-gaps at stroke-line intersections
        v_close_kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (1, 2))
        gray = cv2.morphologyEx(gray, cv2.MORPH_CLOSE, v_close_kernel)

    return gray


def _preprocess_word_crop_htr_with_ratio(
    crop: np.ndarray,
    binary_mask: Optional[np.ndarray] = None,
    target_width: int = HTR_IMAGE_WIDTH,
    target_height: int = HTR_IMAGE_HEIGHT,
) -> Tuple[np.ndarray, float]:
    """Preprocess a single word crop for SimpleHTR and return (tensor, effective_width_ratio)."""
    # 0. Suppress notebook ruling lines before thresholding and aspect-ratio scaling
    crop = suppress_notebook_rulings(crop, binary_mask=binary_mask)

    if len(crop.shape) == 3:
        crop = cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY)

    h, w = crop.shape[:2]
    if h == 0 or w == 0:
        return np.ones((target_width, target_height, 1), dtype=np.float32), 1.0

    # If binary mask is provided (where ink > 0), isolate ink strokes on white background
    # to prevent blue/red notebook lines from creating solid black bars after Otsu
    if binary_mask is not None and binary_mask.shape[:2] == (h, w):
        isolated = np.where(binary_mask > 0, crop, 255).astype(np.uint8)
        _, crop = cv2.threshold(isolated, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    else:
        # Background illumination normalization to remove paper shadows & suppress guidelines
        k_size = max(15, int(max(h, w) * 0.1))
        kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (k_size, k_size))
        bg = cv2.morphologyEx(crop, cv2.MORPH_DILATE, kernel)
        norm = cv2.divide(crop, bg, scale=255)
        _, crop = cv2.threshold(norm, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)

    # Scale to target height preserving aspect ratio
    scale = target_height / max(h, 1)
    new_w = max(1, min(int(w * scale), target_width))
    resized = cv2.resize(crop, (new_w, target_height), interpolation=cv2.INTER_AREA)

    # Pad width to target_width with 255 (white background)
    padded = np.full((target_height, target_width), 255, dtype=np.uint8)
    padded[:, :new_w] = resized

    # Transpose so time/sequence axis (width) is first: (128, 32, 1)
    transposed = np.transpose(padded, (1, 0))
    normalized = transposed.astype(np.float32) / 255.0

    effective_ratio = float(new_w) / float(max(1, target_width))
    return np.expand_dims(normalized, axis=-1), effective_ratio


def preprocess_word_crop_htr(
    crop: np.ndarray,
    binary_mask: Optional[np.ndarray] = None,
    target_width: int = HTR_IMAGE_WIDTH,
    target_height: int = HTR_IMAGE_HEIGHT,
) -> np.ndarray:
    """Preprocess a single word crop for SimpleHTR inference.

    Resizes with aspect-ratio preservation to height 32, pads width to 128 with white (255),
    and normalizes to [0, 1].
    """
    processed, _ = _preprocess_word_crop_htr_with_ratio(
        crop,
        binary_mask=binary_mask,
        target_width=target_width,
        target_height=target_height,
    )
    return processed


def ctc_greedy_decode(probs: np.ndarray, vocabulary: list[str]) -> str:
    """Decode raw model softmax probabilities using CTC greedy best-path.

    Parameters
    ----------
    probs : np.ndarray
        Softmax probability distribution of shape (T, num_classes).
    vocabulary : list[str]
        Character vocabulary including [UNK] at index 0. Blank index is assumed to be
        the last index (probs.shape[-1] - 1).

    Returns
    -------
    str
        Decoded text string.
    """
    blank_idx = probs.shape[-1] - 1
    best_path = np.argmax(probs, axis=-1)

    chars = []
    prev_idx = -1
    for idx in best_path:
        if idx != prev_idx:
            if 0 < idx < len(vocabulary) and idx != blank_idx:
                token = vocabulary[idx]
                if token != "[UNK]":
                    chars.append(token)
            prev_idx = idx

    return "".join(chars).strip()


def predict_word_with_probs(
    crop: np.ndarray,
    binary_mask: Optional[np.ndarray] = None,
    vocabulary: Optional[list[str]] = None,
) -> Tuple[str, Optional[np.ndarray], float]:
    """Transcribe a single word crop and also return CTC probabilities and width ratio.

    Returns
    -------
    Tuple[str, Optional[np.ndarray], float]
        (transcribed_text, ctc_probs_or_None_in_stub, effective_width_ratio)
    """
    vocab = vocabulary or _vocabulary
    processed, effective_ratio = _preprocess_word_crop_htr_with_ratio(crop, binary_mask=binary_mask)

    if is_htr_stub_mode() or _htr_model is None:
        return "", None, effective_ratio

    batch_input = np.expand_dims(processed, axis=0)
    preds = _htr_model.predict(batch_input, verbose=0)[0]
    text = ctc_greedy_decode(preds, vocab)
    return text, preds, effective_ratio


def ctc_forced_align(
    probs: np.ndarray,
    target_text: str,
    vocabulary: Optional[list[str]] = None,
    effective_width_ratio: float = 1.0,
) -> Optional[list[dict[str, Any]]]:
    """Run CTC Viterbi forced alignment of target_text onto softmax probabilities.

    Returns per-character normalized horizontal spans ``x_start_frac`` / ``x_end_frac``
    within the active (unpadded) word crop width, plus ``peak_t`` and ``confidence``.
    """
    if probs is None or probs.ndim != 2 or not target_text:
        return None

    vocab = vocabulary or _vocabulary
    T, num_classes = probs.shape
    blank_idx = num_classes - 1
    vocab_lookup = {tok: idx for idx, tok in enumerate(vocab)}

    target_indices: list[int] = []
    for ch in target_text:
        if ch in vocab_lookup:
            target_indices.append(vocab_lookup[ch])
        elif ch.lower() in vocab_lookup:
            target_indices.append(vocab_lookup[ch.lower()])
        elif ch.upper() in vocab_lookup:
            target_indices.append(vocab_lookup[ch.upper()])
        else:
            target_indices.append(0)

    L = len(target_indices)
    min_frames = L + sum(1 for k in range(1, L) if target_indices[k] == target_indices[k - 1])
    T_active = min(T, max(1, int(round(T * max(0.05, min(1.0, effective_width_ratio))))))
    if T_active < min_frames:
        return None

    # Standard CTC expanded sequence: [blank, c0, blank, c1, ..., blank]
    S = 2 * L + 1
    expanded = [blank_idx if s % 2 == 0 else target_indices[s // 2] for s in range(S)]
    log_probs = np.log(np.clip(probs[:T_active], 1e-12, 1.0))

    neg_inf = -1e18
    dp = np.full((T_active, S), neg_inf, dtype=np.float64)
    back = np.zeros((T_active, S), dtype=np.int32)

    dp[0, 0] = float(log_probs[0, expanded[0]])
    dp[0, 1] = float(log_probs[0, expanded[1]])

    for t in range(1, T_active):
        for s in range(S):
            best_prev_s = s
            best_score = dp[t - 1, s]
            if s > 0 and dp[t - 1, s - 1] > best_score:
                best_score = dp[t - 1, s - 1]
                best_prev_s = s - 1
            if (
                s >= 2
                and expanded[s] != blank_idx
                and expanded[s] != expanded[s - 2]
                and dp[t - 1, s - 2] > best_score
            ):
                best_score = dp[t - 1, s - 2]
                best_prev_s = s - 2

            if best_score > neg_inf / 2:
                dp[t, s] = best_score + float(log_probs[t, expanded[s]])
                back[t, s] = best_prev_s

    end_state = S - 1 if dp[T_active - 1, S - 1] >= dp[T_active - 1, S - 2] else S - 2
    if dp[T_active - 1, end_state] <= neg_inf / 2:
        return None

    path = [0] * T_active
    curr = end_state
    for t in range(T_active - 1, -1, -1):
        path[t] = curr
        curr = int(back[t, curr])

    # Extract [t_start, t_end], peak_t, and confidence per character state (2*i + 1)
    char_spans: list[tuple[int, int, int, float]] = []
    for i in range(L):
        state_idx = 2 * i + 1
        frames = [t for t, st in enumerate(path) if st == state_idx]
        if not frames:
            return None
        t_start = frames[0]
        t_end = frames[-1]
        c_idx = target_indices[i]
        seg_probs = probs[t_start : t_end + 1, c_idx]
        rel_peak = int(np.argmax(seg_probs))
        peak_t = t_start + rel_peak
        conf = float(seg_probs[rel_peak])
        char_spans.append((t_start, t_end, peak_t, conf))

    # Build contiguous [0.0, 1.0] horizontal boundaries placing splits midway between char spans
    boundaries = [0.0]
    for i in range(L - 1):
        mid_frame = 0.5 * ((char_spans[i][1] + 0.5) + (char_spans[i + 1][0] + 0.5))
        frac = max(boundaries[-1] + 1e-4, min(1.0 - 1e-4, mid_frame / float(T_active)))
        boundaries.append(frac)
    boundaries.append(1.0)

    results: list[dict[str, Any]] = []
    for i, ch in enumerate(target_text):
        _, _, peak_t, conf = char_spans[i]
        results.append(
            {
                "char": ch,
                "x_start_frac": boundaries[i],
                "x_end_frac": boundaries[i + 1],
                "peak_t": peak_t,
                "confidence": round(conf, 3),
            }
        )
    return results


def predict_word_text(
    crop: np.ndarray,
    binary_mask: Optional[np.ndarray] = None,
    vocabulary: Optional[list[str]] = None,
) -> str:
    """Transcribe a single word crop using the HTR model."""
    text, _, _ = predict_word_with_probs(crop, binary_mask=binary_mask, vocabulary=vocabulary)
    return text


# Standard cursive loop/stroke confusion pairs between elementary handwriting and IAM adult priors
CURSIVE_CONFUSION_PAIRS: set[tuple[str, str]] = {
    ("a", "e"),
    ("e", "a"),
    ("a", "o"),
    ("o", "a"),
    ("n", "v"),
    ("v", "n"),
    ("n", "u"),
    ("u", "n"),
    ("m", "n"),
    ("n", "m"),
    ("l", "t"),
    ("t", "l"),
    ("i", "e"),
    ("e", "i"),
    ("r", "v"),
    ("v", "r"),
}


def levenshtein_similarity(str1: str, str2: str) -> float:
    """Compute normalized Levenshtein similarity between two strings in [0.0, 1.0].

    Incorporates cursive character confusion pair tolerance (e.g. 'a' vs 'e', 'n' vs 'v')
    to prevent minor student handwriting loop ambiguities from triggering prompt rejection.
    """
    s1, s2 = str1.lower().strip(), str2.lower().strip()
    if not s1 and not s2:
        return 1.0
    if not s1 or not s2:
        return 0.0

    len1, len2 = len(s1), len(s2)
    dp = np.zeros((len1 + 1, len2 + 1), dtype=np.float32)

    for i in range(len1 + 1):
        dp[i][0] = float(i)
    for j in range(len2 + 1):
        dp[0][j] = float(j)

    for i in range(1, len1 + 1):
        for j in range(1, len2 + 1):
            c1, c2 = s1[i - 1], s2[j - 1]
            if c1 == c2:
                cost = 0.0
            elif (c1, c2) in CURSIVE_CONFUSION_PAIRS:
                cost = 0.25
            else:
                cost = 1.0

            dp[i][j] = min(
                dp[i - 1][j] + 1.0,  # deletion
                dp[i][j - 1] + 1.0,  # insertion
                dp[i - 1][j - 1] + cost,  # substitution
            )

    edit_distance = float(dp[len1][len2])
    max_len = float(max(len1, len2))
    return max(0.0, 1.0 - (edit_distance / max_len))


def verify_target_text(
    word_crops: list[np.ndarray],
    target_text: str,
    binary_masks: Optional[list[np.ndarray]] = None,
    similarity_threshold: float = 0.65,
    min_word_similarity: float = 0.60,
    detected_words: Optional[list[str]] = None,
) -> Tuple[bool, str, float]:
    """Transcribe word crops and verify match against expected activity target text.

    Uses both global Levenshtein distance and word-level alignment to prevent
    garbled submissions from passing.

    Parameters
    ----------
    word_crops : list[np.ndarray]
        List of segmented word crops.
    target_text : str
        Expected prompt text (e.g. "Saara Eliana Ibag").
    binary_masks : Optional[list[np.ndarray]]
        Corresponding binary stroke masks without ruling lines.
    similarity_threshold : float, default=0.65
        Minimum combined similarity score to pass.
    min_word_similarity : float, default=0.60
        Minimum required similarity for individual matching words.

    Returns
    -------
    Tuple[bool, str, float]
        (is_match, detected_text, similarity_score)
    """
    if is_htr_stub_mode() or _htr_model is None:
        if settings.ENVIRONMENT != "test":
            logger.warning(
                "verify_target_text: HTR is running in stub mode. "
                "Target text '%s' accepted without AI verification.",
                target_text,
            )
            return True, "", 0.0
        # Stub mode in test environment: accept by default for mock test pipelines
        return True, target_text, 1.0

    if detected_words is None:
        has_valid_masks = binary_masks is not None and len(binary_masks) == len(word_crops)
        masks = binary_masks if has_valid_masks else [None] * len(word_crops)
        detected_words = [
            predict_word_text(crop, binary_mask=mask) for crop, mask in zip(word_crops, masks)
        ]
    detected_text = " ".join(w for w in detected_words if w)

    if not detected_text:
        return True, "", 0.0

    det_words = [w for w in detected_text.lower().strip().split() if w]
    tgt_words = [w for w in target_text.lower().strip().split() if w]

    global_sim = levenshtein_similarity(detected_text, target_text)

    if not det_words or not tgt_words:
        return global_sim >= similarity_threshold, detected_text, round(global_sim, 3)

    # Word-by-word alignment check
    word_sims = []
    min_len = min(len(det_words), len(tgt_words))
    for i in range(min_len):
        w_sim = levenshtein_similarity(det_words[i], tgt_words[i])
        word_sims.append(w_sim)

    count_penalty = min(len(det_words), len(tgt_words)) / max(len(det_words), len(tgt_words))
    avg_word_sim = (sum(word_sims) / max(len(tgt_words), 1)) * count_penalty

    # Combined score: 50% global Levenshtein + 50% word-level average
    combined_similarity = round(0.5 * global_sim + 0.5 * avg_word_sim, 3)

    # Pass only if combined score meets threshold AND individual words meet min_word_similarity
    has_weak_word = any(w < min_word_similarity for w in word_sims)
    is_match = (combined_similarity >= similarity_threshold) and not has_weak_word

    return is_match, detected_text, combined_similarity
