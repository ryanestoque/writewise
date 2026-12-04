# Target-Aware Geometric Word Count Detection Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Improve worksheet word count detection end-to-end on 3-line ruled pad paper by recovering missed ruling rows, replacing full-band vertical projection with core-zone component grouping + worksheet-wide bimodal gap classification, and adding target-aware bidirectional reconciliation with an optional HTR tie-breaker.

**Architecture:** `guide_lines.py` gains symmetric blue/red prominence and regular-grid missing-row interpolation. `segmentation.py` performs color-aware and bridge-preserving ruling suppression, extracts connected components with core-zone x-spans (attaching floating diacritics), and computes a worksheet-wide 1D bimodal split threshold. A new focused module `reconciliation.py` runs Pass A (same-line over-split merge), Pass B (width-prior core-zone valley split), and Pass C (optional injected-transcriber HTR tie-breaker) before `validate_segmentation`, keeping `app/cv/` free of TensorFlow imports while wiring `target_text` and optional HTR through `pipeline.py` and `submissions.py`.

**Tech Stack:** Python 3.13, OpenCV (`cv2`), NumPy, FastAPI, pytest, uv, ruff.

**Spec:** [docs/superpowers/specs/2026-12-05-word-count-detection-design.md](../specs/2026-12-05-word-count-detection-design.md)

## Global Constraints

- Pure 3-line ruled pad paper scope only; do not add printed-worksheet header classifiers or neural word detectors.
- Zero changes to `MeasurementData` JSON schema, HTTP status codes, or `error.code` catalog (`SEGMENTATION_COUNT_MISMATCH` and `QUALITY_GATE_*` codes stay unchanged).
- Anti-force-fit guarantee: never merge across lines, never merge wide clear word spaces (`> 0.85 * unit_height` and `> 1.10 * med_word_gap`), never split without a physical core-zone ink valley, and never interpolate blank ruling rows lacking handwriting ink.
- Keep `backend/app/cv/` completely free of TensorFlow/ML model imports; Pass C receives a `transcribe_fn` callback injected from `submissions.py`.
- Deterministic in `ENVIRONMENT=test` / HTR stub mode; happy-path scans (`N == M`) incur zero extra HTR calls.
- Total CV pipeline runtime must remain under the 5 s performance budget inside the single Uvicorn worker (`AGENTS.md` §6 Rules #14–15).
- Logs may only contain opaque IDs and counts/metrics — never student names or raw image bytes (`AGENTS.md` §6 Rule #4).
- All backend commands run from `backend/` via `uv run ...` (e.g., `uv run pytest`, `uv run ruff check .`).

---

## File Structure

| File | Responsibility |
|---|---|
| `backend/app/cv/guide_lines.py` | Symmetric blue/red local ruling prominence and `_interpolate_missing_rulings()` for missed interior rows on regular grids with handwriting ink. |
| `backend/app/cv/segmentation.py` | Color-aware & bridge-preserving ruling suppression, connected-component core-zone grouping + diacritic attachment, worksheet-wide 1D bimodal gap thresholding, and Stage 4 orchestration (`segment_lines_and_words`, `PostSegmentationRejection`). |
| `backend/app/cv/reconciliation.py` *(new)* | Pure, independently testable reconciliation passes: `reconcile_over_split_words` (Pass A), `reconcile_merged_words` (Pass B), and `htr_tiebreak_reconciliation` (Pass C). |
| `backend/app/cv/pipeline.py` | Accept optional `target_text` and `transcribe_fn` in `run_cv_pipeline` and forward `target_words`/`transcribe_fn` to `segment_lines_and_words`. |
| `backend/app/api/submissions.py` | Pass `target_text` and non-stub `transcribe_fn` into `run_cv_pipeline`; propagate `exc.detected_text` into `rejection["details"]["detected_text"]` on `SEGMENTATION_COUNT_MISMATCH`. |
| `backend/tests/cv/test_guide_lines.py` | Unit tests for faint blue rulings, occluded interior row interpolation, and negative blank-row non-interpolation. |
| `backend/tests/cv/test_segmentation.py` | Unit tests for slanted overhanging cursive, tight word spacing, detached capitals/diacritics, and color/bridge-preserving ruling suppression. |
| `backend/tests/cv/test_reconciliation.py` *(new)* | Unit tests for Pass A merges, Pass B mixed-length splits, anti-force-fit rejections, multi-line isolation, and Pass C mock-transcriber tie-breaking. |
| `backend/tests/cv/test_pipeline.py` | End-to-end pipeline test with `target_text` and mock `transcribe_fn` (both recovery and `detected_text` on rejection). |
| `docs/CV_PIPELINE.md` | Document §4 blue/red prominence + grid interpolation and §5 core-zone component segmentation + target-aware reconciliation. |

---

### Task 1: Upstream Blue-Ruling Extraction & Regular-Grid Interpolation

**Files:**
- Modify: `backend/app/cv/guide_lines.py:98-120`, `backend/app/cv/guide_lines.py:326-354`
- Test: `backend/tests/cv/test_guide_lines.py`

**Interfaces:**
- Consumes: `PreprocessResult` from `app.cv.preprocessing`.
- Produces:
  - `_interpolate_missing_rulings(topline_y: List[int], midline_y: List[int], baseline_y: List[int], binary: np.ndarray, h_only: np.ndarray, img_h: int, img_w: int, margin_guard: int) -> tuple[List[int], List[int], List[int]]`
  - Updated `detect_and_deskew(preprocessed: PreprocessResult) -> DeskewResult` recovering faint blue rulings and occluded interior rows.

- [ ] **Step 1: Write failing tests in `backend/tests/cv/test_guide_lines.py`**

Append these three tests to the end of `backend/tests/cv/test_guide_lines.py`:

```python
def test_detect_and_deskew_recovers_faint_blue_rulings_under_warm_lighting():
    """Faint blue top/baselines under warm indoor lighting are recovered via blue prominence."""
    import cv2
    import numpy as np

    from app.cv.preprocessing import preprocess_array

    h, w = 1000, 1400
    # Warm off-white paper (BGR: slightly lower B, higher R/G)
    color = np.full((h, w, 3), (226, 236, 242), dtype=np.uint8)

    # Row 0: top=300 (faint blue), mid=360 (faint red), base=420 (faint blue)
    # Row 1: top=540 (faint blue), mid=600 (faint red), base=660 (faint blue)
    for top_y, mid_y, base_y in ((300, 360, 420), (540, 600, 660)):
        # Faint blue: blue channel higher than R/G, grayscale contrast too subtle for Otsu alone
        cv2.line(color, (60, top_y), (w - 60, top_y), (236, 212, 206), thickness=3)
        cv2.line(color, (60, mid_y), (w - 60, mid_y), (206, 210, 240), thickness=2)
        cv2.line(color, (60, base_y), (w - 60, base_y), (236, 212, 206), thickness=3)

    # Add dark handwriting ink so Otsu threshold tracks dark strokes rather than faint lines
    for y_core in (395, 635):
        for x in range(180, 900, 35):
            cv2.line(color, (x, y_core - 25), (x + 15, y_core + 18), (25, 25, 25), thickness=5)

    prep = preprocess_array(color)
    result = detect_and_deskew(prep)

    assert len(result.baseline_y) == 2
    assert abs(result.topline_y[0] - 300) <= 5
    assert abs(result.midline_y[0] - 360) <= 5
    assert abs(result.baseline_y[0] - 420) <= 5
    assert abs(result.baseline_y[1] - 660) <= 5


def test_detect_and_deskew_interpolates_occluded_interior_row_with_ink():
    """An occluded interior ruling row on a regular 3-line grid is recovered when handwriting ink is present."""
    import cv2
    import numpy as np

    from app.cv.preprocessing import PreprocessResult

    h, w = 1600, 1400
    binary = np.zeros((h, w), dtype=np.uint8)

    # Regular distinct 3-line grid with sp1=60, sp2=60, pitch=240:
    # Row 0: 200, 260, 320 (visible)
    # Row 1: 440, 500, 560 (occluded/missing ruling lines, but HAS handwriting ink)
    # Row 2: 680, 740, 800 (visible)
    # Row 3: 920, 980, 1040 (visible)
    for y in (200, 260, 320, 680, 740, 800, 920, 980, 1040):
        cv2.line(binary, (80, y), (w - 80, y), 255, thickness=3)

    # Draw handwriting ink inside Row 1's core band (y=500..560)
    for x in range(200, 800, 20):
        cv2.line(binary, (x, 505), (x + 10, 555), 255, thickness=4)

    gray = 255 - binary
    prep = PreprocessResult(gray=gray, denoised=gray, binary=binary, otsu_threshold=128.0)
    result = detect_and_deskew(prep)

    assert len(result.baseline_y) == 4
    assert abs(result.topline_y[1] - 440) <= 4
    assert abs(result.midline_y[1] - 500) <= 4
    assert abs(result.baseline_y[1] - 560) <= 4


def test_detect_and_deskew_does_not_interpolate_empty_skipped_row():
    """A skipped interior row with NO handwriting ink must not be falsely interpolated."""
    import cv2
    import numpy as np

    from app.cv.preprocessing import PreprocessResult

    h, w = 1600, 1400
    binary = np.zeros((h, w), dtype=np.uint8)

    # Row 0, Row 2, Row 3 present; Row 1 (440, 500, 560) missing AND completely blank
    for y in (200, 260, 320, 680, 740, 800, 920, 980, 1040):
        cv2.line(binary, (80, y), (w - 80, y), 255, thickness=3)

    gray = 255 - binary
    prep = PreprocessResult(gray=gray, denoised=gray, binary=binary, otsu_threshold=128.0)
    result = detect_and_deskew(prep)

    assert len(result.baseline_y) == 3
    assert result.baseline_y == [320, 800, 1040]
```

- [ ] **Step 2: Run the new tests to verify they fail**

Run from `backend/`:
`uv run pytest tests/cv/test_guide_lines.py -k "faint_blue or occluded_interior or empty_skipped" -v`
Expected: `test_detect_and_deskew_recovers_faint_blue_rulings_under_warm_lighting` and `test_detect_and_deskew_interpolates_occluded_interior_row_with_ink` FAIL.

- [ ] **Step 3: Implement blue prominence extraction and `_interpolate_missing_rulings` in `backend/app/cv/guide_lines.py`**

1. In `detect_and_deskew` (`backend/app/cv/guide_lines.py:103-115`), add symmetric local `blue_prominence` right next to `red_prominence`:

```python
    if deskewed_color is not None:
        b_ch, g_ch, r_ch = cv2.split(deskewed_color)
        v_ksize = max(9, int(h * 0.008))
        if v_ksize % 2 == 0:
            v_ksize += 1
        v_kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (1, v_ksize))

        red_diff = cv2.subtract(r_ch, cv2.max(g_ch, b_ch))
        bg_red = cv2.morphologyEx(red_diff, cv2.MORPH_OPEN, v_kernel)
        red_prominence = cv2.subtract(red_diff, bg_red)
        _, red_lines = cv2.threshold(red_prominence, 8, 255, cv2.THRESH_BINARY)
        h_red = cv2.morphologyEx(red_lines, cv2.MORPH_OPEN, h_kernel)
        h_only = cv2.bitwise_or(h_only, h_red)

        blue_diff = cv2.subtract(b_ch, cv2.max(r_ch, g_ch))
        bg_blue = cv2.morphologyEx(blue_diff, cv2.MORPH_OPEN, v_kernel)
        blue_prominence = cv2.subtract(blue_diff, bg_blue)
        _, blue_lines = cv2.threshold(blue_prominence, 8, 255, cv2.THRESH_BINARY)
        h_blue = cv2.morphologyEx(blue_lines, cv2.MORPH_OPEN, h_kernel)
        h_only = cv2.bitwise_or(h_only, h_blue)
```

2. Add module-level helper `_interpolate_missing_rulings` above `detect_and_deskew` in `backend/app/cv/guide_lines.py`:

```python
def _interpolate_missing_rulings(
    topline_y: List[int],
    midline_y: List[int],
    baseline_y: List[int],
    binary: np.ndarray,
    h_only: np.ndarray,
    img_h: int,
    img_w: int,
    margin_guard: int,
) -> tuple[List[int], List[int], List[int]]:
    """Interpolate occluded interior 3-line triples on regular grids when handwriting ink is present."""
    if len(baseline_y) < 2:
        return topline_y, midline_y, baseline_y

    med_sp1 = float(np.median([m - t for t, m in zip(topline_y, midline_y)]))
    med_sp2 = float(np.median([b - m for m, b in zip(midline_y, baseline_y)]))
    if med_sp1 <= 0 or med_sp2 <= 0:
        return topline_y, midline_y, baseline_y

    deltas = [baseline_y[k + 1] - baseline_y[k] for k in range(len(baseline_y) - 1)]
    positive_deltas = [d for d in deltas if d > 0]
    if not positive_deltas:
        return topline_y, midline_y, baseline_y

    if len(baseline_y) >= 3:
        min_delta = float(min(positive_deltas))
        base_cluster = [d for d in positive_deltas if d <= 1.35 * min_delta]
        unit_pitch = float(np.median(base_cluster)) if base_cluster else min_delta
    else:
        continuous_pitch = med_sp1 + med_sp2
        if abs(deltas[0] - 2.0 * continuous_pitch) <= 0.15 * continuous_pitch:
            unit_pitch = continuous_pitch
        else:
            return topline_y, midline_y, baseline_y

    if unit_pitch <= 0:
        return topline_y, midline_y, baseline_y

    stroke_only = cv2.bitwise_and(binary, cv2.bitwise_not(h_only))
    x1 = int(img_w * 0.05)
    x2 = int(img_w * 0.95)
    min_core_ink = max(40, int(0.12 * (med_sp2**2)))

    out_top: List[int] = [topline_y[0]]
    out_mid: List[int] = [midline_y[0]]
    out_base: List[int] = [baseline_y[0]]

    for k in range(len(baseline_y) - 1):
        delta = float(baseline_y[k + 1] - baseline_y[k])
        matched_mult = None
        for mult in (2, 3):
            if abs(delta - mult * unit_pitch) <= 0.15 * unit_pitch:
                matched_mult = mult
                break

        if matched_mult is not None:
            step = delta / matched_mult
            for slot in range(1, matched_mult):
                cand_base = int(round(baseline_y[k] + slot * step))
                cand_mid = int(round(cand_base - med_sp2))
                cand_top = int(round(cand_mid - med_sp1))
                if cand_top < margin_guard or cand_base > (img_h - margin_guard):
                    continue
                if cand_mid >= cand_base:
                    continue
                core_ink = int(np.sum(stroke_only[cand_mid:cand_base, x1:x2] > 0))
                if core_ink >= min_core_ink:
                    out_top.append(cand_top)
                    out_mid.append(cand_mid)
                    out_base.append(cand_base)

        out_top.append(topline_y[k + 1])
        out_mid.append(midline_y[k + 1])
        out_base.append(baseline_y[k + 1])

    return out_top, out_mid, out_base
```

3. Call `_interpolate_missing_rulings` right after the global spacing consistency filter (`backend/app/cv/guide_lines.py:342`):

```python
    topline_y, midline_y, baseline_y = _interpolate_missing_rulings(
        topline_y=topline_y,
        midline_y=midline_y,
        baseline_y=baseline_y,
        binary=binary,
        h_only=h_only,
        img_h=h,
        img_w=w,
        margin_guard=margin_guard,
    )
```

- [ ] **Step 4: Run all guide-line tests and ruff check**

Run from `backend/`:
`uv run pytest tests/cv/test_guide_lines.py -v; uv run ruff check app/cv/guide_lines.py tests/cv/test_guide_lines.py`
Expected: All tests in `test_guide_lines.py` PASS, ruff exits 0.

- [ ] **Step 5: Commit**

```bash
git add backend/app/cv/guide_lines.py backend/tests/cv/test_guide_lines.py
git commit -m "feat(cv): recover faint blue rulings and interpolate occluded interior rows"
```

---

### Task 2: Color-Aware & Bridge-Preserving Cleanup + Core-Zone Component Grouping & Bimodal Threshold

**Files:**
- Modify: `backend/app/cv/segmentation.py:19-30`, `backend/app/cv/segmentation.py:474-925`
- Test: `backend/tests/cv/test_segmentation.py`

**Interfaces:**
- Consumes: `DeskewResult` from `app.cv.guide_lines`.
- Produces:
  - `PostSegmentationRejection` with optional `detected_text: Optional[str] = None`.
  - `_CoreGroup` dataclass (`core_x1: int`, `core_x2: int`, `full_x1: int`, `full_x2: int`, `full_y1: int`, `full_y2: int`, `ink_mask: np.ndarray` or component label list).
  - `_suppress_color_rulings(proj_mask: np.ndarray, band_color: Optional[np.ndarray], band_gray: np.ndarray) -> np.ndarray`
  - `_erase_ruling_strip_preserving_bridges(proj_mask: np.ndarray, band_top: int, guidelines: Sequence[int], unit_height: float) -> np.ndarray`
  - `_extract_line_core_groups(proj_mask: np.ndarray, band_top: int, mid_y: int, base_y: int, unit_height: float, img_w: int) -> tuple[List[_CoreGroup], np.ndarray]`
  - `_compute_worksheet_split_threshold(all_norm_gaps: Sequence[float]) -> float`
  - Updated `segment_lines_and_words(deskew: DeskewResult, expected_word_count: Optional[int] = None, word_gap_multiplier: float = 2.5, validate_script: bool = True, validate_guidelines: bool = True, target_words: Optional[Sequence[str]] = None, transcribe_fn: Optional[Callable[[np.ndarray, Optional[np.ndarray]], str]] = None) -> SegmentationResult`

- [ ] **Step 1: Write failing tests in `backend/tests/cv/test_segmentation.py`**

Append these tests to `backend/tests/cv/test_segmentation.py`:

```python
def test_slanted_overhanging_ascenders_do_not_merge_adjacent_words():
    """Forward-slanted ascenders overhanging a neighboring word's x-range must not fuse words."""
    import cv2
    import numpy as np

    from app.cv.guide_lines import DeskewResult

    h, w = 600, 1400
    top_y, mid_y, base_y = 140, 220, 300  # unit_height = 80
    binary = np.zeros((h, w), dtype=np.uint8)

    # Word 1 core body: x=120..300 (y=226..296)
    for x in range(120, 296, 18):
        cv2.line(binary, (x, 228), (x + 8, 294), 255, thickness=4)
    cv2.line(binary, (120, 280), (300, 280), 255, thickness=4)
    # Long forward-slanted 't'/'d' ascender tail overhanging x=300..365 ABOVE midline (y=145..205)
    cv2.line(binary, (292, 228), (365, 148), 255, thickness=4)
    cv2.line(binary, (330, 168), (378, 165), 255, thickness=3)

    # Word 2 core body starts at x=355 (core gap = 55px = 0.69 * unit_height),
    # even though Word 1's overhanging ascender reaches x=378!
    for x in range(355, 540, 18):
        cv2.line(binary, (x, 228), (x + 8, 294), 255, thickness=4)
    cv2.line(binary, (355, 280), (540, 280), 255, thickness=4)

    # Word 3 at x=620..800
    for x in range(620, 795, 18):
        cv2.line(binary, (x, 228), (x + 8, 294), 255, thickness=4)
    cv2.line(binary, (620, 280), (800, 280), 255, thickness=4)

    gray = 255 - binary
    deskew = DeskewResult(
        gray=gray,
        denoised=gray,
        binary=binary,
        topline_y=[top_y],
        midline_y=[mid_y],
        baseline_y=[base_y],
    )

    result = segment_lines_and_words(deskew, expected_word_count=3, validate_script=False)
    assert result.total_word_count == 3
    assert len(result.lines[0].words) == 3


def test_tight_word_spacing_0_48_unit_height_segments_without_expected_count():
    """Uniformly tight word spacing (~0.48 * unit_height) separates via bimodal gap classification."""
    import cv2
    import numpy as np

    from app.cv.guide_lines import DeskewResult

    h, w = 600, 1400
    top_y, mid_y, base_y = 140, 240, 340  # unit_height = 100
    binary = np.zeros((h, w), dtype=np.uint8)

    # 3 words, each 4 vertical strokes (20px wide, 14px intra-word gaps -> word_w=122px),
    # separated by tight 48px inter-word gaps (0.48 * unit_height)
    word_w = 122
    gap_px = 48
    for idx in range(3):
        sx = 120 + idx * (word_w + gap_px)
        for k in range(4):
            x0 = sx + k * 34
            cv2.rectangle(binary, (x0, mid_y + 8), (x0 + 20, base_y - 6), 255, thickness=-1)

    gray = 255 - binary
    deskew = DeskewResult(
        gray=gray,
        denoised=gray,
        binary=binary,
        topline_y=[top_y],
        midline_y=[mid_y],
        baseline_y=[base_y],
    )

    # No expected_word_count passed — pure geometric bimodal classification must find all 3 words
    result = segment_lines_and_words(deskew, expected_word_count=None, validate_script=False)
    assert result.total_word_count == 3
    assert len(result.lines[0].words) == 3


def test_floating_diacritics_attach_to_parent_word_and_do_not_inflate_count():
    """Floating i-dots and t-crossbars attach to their parent word's bbox without adding words."""
    import cv2
    import numpy as np

    from app.cv.guide_lines import DeskewResult

    h, w = 600, 1200
    top_y, mid_y, base_y = 140, 220, 300  # unit_height = 80
    binary = np.zeros((h, w), dtype=np.uint8)

    # Word 1 ('it'): core x=150..290, floating i-dot at x=165, y=195 and t-bar at x=240..280, y=175
    cv2.line(binary, (165, 224), (165, 294), 255, thickness=5)
    cv2.line(binary, (165, 284), (255, 284), 255, thickness=4)
    cv2.line(binary, (255, 160), (255, 294), 255, thickness=5)
    cv2.circle(binary, (165, 195), 5, 255, thickness=-1)
    cv2.line(binary, (238, 178), (278, 176), 255, thickness=4)

    # Word 2 ('is'): core x=380..520, floating i-dot at x=395, y=195
    cv2.line(binary, (395, 224), (395, 294), 255, thickness=5)
    cv2.line(binary, (395, 284), (505, 284), 255, thickness=4)
    cv2.rectangle(binary, (485, 226), (510, 294), 255, thickness=-1)
    cv2.circle(binary, (395, 195), 5, 255, thickness=-1)

    gray = 255 - binary
    deskew = DeskewResult(
        gray=gray,
        denoised=gray,
        binary=binary,
        topline_y=[top_y],
        midline_y=[mid_y],
        baseline_y=[base_y],
    )

    result = segment_lines_and_words(deskew, expected_word_count=2, validate_script=False)
    assert result.total_word_count == 2
    # Diacritic y=195 (and t-bar y=176) included in Word 1's bbox
    assert result.lines[0].words[0].bbox[1] <= 180
    assert result.lines[0].words[1].bbox[1] <= 200


def test_bridge_preserving_ruling_mask_keeps_baseline_ligature_connected():
    """A cursive ligature touching baseline_y must not be severed into two words."""
    import cv2
    import numpy as np

    from app.cv.guide_lines import DeskewResult

    h, w = 600, 1200
    top_y, mid_y, base_y = 140, 240, 340  # unit_height = 100
    binary = np.zeros((h, w), dtype=np.uint8)

    # Printed baseline across page
    cv2.line(binary, (40, base_y), (w - 40, base_y), 255, thickness=2)

    # Single word whose two halves dip across baseline_y via a thick stroke bridge
    cv2.rectangle(binary, (200, 250), (260, 348), 255, thickness=-1)
    cv2.line(binary, (255, 332), (320, 348), 255, thickness=6)
    cv2.line(binary, (320, 348), (345, 328), 255, thickness=6)
    cv2.rectangle(binary, (340, 250), (410, 346), 255, thickness=-1)

    gray = 255 - binary
    deskew = DeskewResult(
        gray=gray,
        denoised=gray,
        binary=binary,
        topline_y=[top_y],
        midline_y=[mid_y],
        baseline_y=[base_y],
    )

    result = segment_lines_and_words(deskew, expected_word_count=1, validate_script=False)
    assert result.total_word_count == 1
```

- [ ] **Step 2: Run the new segmentation tests to verify they fail**

Run from `backend/`:
`uv run pytest tests/cv/test_segmentation.py -k "slanted_overhanging or tight_word_spacing_0_48 or floating_diacritics or bridge_preserving" -v`
Expected: `test_slanted_overhanging_ascenders_do_not_merge_adjacent_words` and `test_tight_word_spacing_0_48_unit_height_segments_without_expected_count` FAIL.

- [ ] **Step 3: Implement core-zone component grouping, color/bridge cleanup, and bimodal threshold in `backend/app/cv/segmentation.py`**

1. Update imports and `PostSegmentationRejection` in `backend/app/cv/segmentation.py`:

```python
from typing import Callable, List, Optional, Sequence, Tuple
```

```python
@dataclass
class PostSegmentationRejection(Exception):
    """Raised when segmentation fails the post-segmentation quality gate (CV_PIPELINE §5.3)."""

    code: str
    message: str
    detected_words: int
    expected_words: int
    detected_text: Optional[str] = None
```

2. Add the focused geometric helper functions right above `segment_lines_and_words` in `backend/app/cv/segmentation.py`:

```python
MIN_WORD_GAP_RATIO = 0.42
MAX_WORD_GAP_RATIO = 0.95
DEFAULT_WORD_GAP_RATIO = 0.60


@dataclass
class _CoreGroup:
    """An ordered horizontal cluster of core-zone connected components + attached diacritics."""

    core_x1: int
    core_x2: int
    full_x1: int
    full_x2: int
    full_y1: int
    full_y2: int
    component_labels: List[int] = field(default_factory=list)


def _suppress_color_rulings(
    proj_mask: np.ndarray,
    band_color: Optional[np.ndarray],
    band_gray: np.ndarray,
) -> np.ndarray:
    """Zero light chromatic blue/red ruling pixels in proj_mask while preserving dark ink."""
    if band_color is None or band_color.ndim != 3 or band_color.shape[:2] != proj_mask.shape[:2]:
        return proj_mask
    h = proj_mask.shape[0]
    v_ksize = max(9, int(h * 0.08))
    if v_ksize % 2 == 0:
        v_ksize += 1
    v_kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (1, v_ksize))

    b_ch, g_ch, r_ch = cv2.split(band_color)
    red_diff = cv2.subtract(r_ch, cv2.max(g_ch, b_ch))
    red_prom = cv2.subtract(red_diff, cv2.morphologyEx(red_diff, cv2.MORPH_OPEN, v_kernel))

    blue_diff = cv2.subtract(b_ch, cv2.max(r_ch, g_ch))
    blue_prom = cv2.subtract(blue_diff, cv2.morphologyEx(blue_diff, cv2.MORPH_OPEN, v_kernel))

    chromatic_ruling = (red_prom >= 12) | (blue_prom >= 12)
    light_pixels = band_gray > 75
    out = proj_mask.copy()
    out[chromatic_ruling & light_pixels] = 0
    return out


def _erase_ruling_strip_preserving_bridges(
    proj_mask: np.ndarray,
    band_top: int,
    guidelines: Sequence[int],
    unit_height: float,
) -> np.ndarray:
    """Erase horizontal ruling strips around guidelines while keeping vertical/slanted stroke bridges."""
    out = proj_mask.copy()
    sh = out.shape[0]
    line_half = max(3, int(0.06 * unit_height))
    bridge_reach = line_half + max(4, int(0.06 * unit_height))

    for gy in guidelines:
        rel_y = gy - band_top
        if rel_y + line_half < 0 or rel_y - line_half >= sh:
            continue
        by1 = max(0, rel_y - line_half)
        by2 = min(sh, rel_y + line_half + 1)
        above_y1 = max(0, rel_y - bridge_reach)
        above_y2 = max(0, rel_y - line_half)
        below_y1 = min(sh, rel_y + line_half + 1)
        below_y2 = min(sh, rel_y + bridge_reach + 1)

        if above_y2 > above_y1 and below_y2 > below_y1:
            has_above = np.any(out[above_y1:above_y2, :] > 0, axis=0)
            has_below = np.any(out[below_y1:below_y2, :] > 0, axis=0)
            bridge_mask = (has_above & has_below).astype(np.uint8)[None, :]
            bridge = cv2.dilate(bridge_mask, np.ones((1, 5), np.uint8))[0] > 0
            out[by1:by2, ~bridge] = 0
        else:
            out[by1:by2, :] = 0
    return out


def _extract_line_core_groups(
    proj_mask: np.ndarray,
    band_top: int,
    mid_y: int,
    base_y: int,
    unit_height: float,
    img_w: int,
) -> tuple[List[_CoreGroup], np.ndarray]:
    """Extract ordered core-zone component groups and attach nearby floating diacritics."""
    band_h, band_w = proj_mask.shape[:2]
    n_cc, labels, stats, _ = cv2.connectedComponentsWithStats((proj_mask > 0).astype(np.uint8))
    if n_cc <= 1:
        return [], labels

    core_y1 = max(0, mid_y - band_top - int(0.15 * unit_height))
    core_y2 = min(band_h, base_y - band_top + int(0.15 * unit_height))
    min_speck = max(6, int(0.004 * (unit_height**2)))
    min_core_px = max(6, int(0.01 * (unit_height**2)))
    max_diacritic_area = max(40, int(0.15 * (unit_height**2)))

    core_items: List[_CoreGroup] = []
    floating_items: List[tuple[int, int, int, int, int]] = []  # (label, x1, x2, y1, y2)

    for lbl in range(1, n_cc):
        x = int(stats[lbl, cv2.CC_STAT_LEFT])
        y = int(stats[lbl, cv2.CC_STAT_TOP])
        w = int(stats[lbl, cv2.CC_STAT_WIDTH])
        h = int(stats[lbl, cv2.CC_STAT_HEIGHT])
        area = int(stats[lbl, cv2.CC_STAT_AREA])

        if area < min_speck:
            continue
        if w > int(img_w * 0.85) or (w / max(1, h) > 12.0):
            continue

        comp_sub = labels[y : y + h, x : x + w] == lbl
        cy1 = max(y, core_y1)
        cy2 = min(y + h, core_y2)
        core_px = 0
        core_xs = np.array([], dtype=np.int64)
        if cy2 > cy1:
            core_slice = comp_sub[cy1 - y : cy2 - y, :]
            _, core_xs = np.where(core_slice)
            core_px = int(len(core_xs))

        if core_px >= min_core_px:
            cx1 = int(x + np.min(core_xs))
            cx2 = int(x + np.max(core_xs) + 1)
            core_items.append(
                _CoreGroup(
                    core_x1=cx1,
                    core_x2=cx2,
                    full_x1=x,
                    full_x2=x + w,
                    full_y1=y,
                    full_y2=y + h,
                    component_labels=[lbl],
                )
            )
        elif area <= max_diacritic_area:
            floating_items.append((lbl, x, x + w, y, y + h))

    if not core_items:
        return [], labels

    # Sort by core-zone left edge and merge horizontally overlapping core components
    core_items.sort(key=lambda g: (g.core_x1, g.core_x2))
    overlap_tol = max(2, int(0.03 * unit_height))
    merged_groups: List[_CoreGroup] = [core_items[0]]
    for item in core_items[1:]:
        prev = merged_groups[-1]
        if item.core_x1 <= prev.core_x2 + overlap_tol:
            prev.core_x2 = max(prev.core_x2, item.core_x2)
            prev.full_x1 = min(prev.full_x1, item.full_x1)
            prev.full_x2 = max(prev.full_x2, item.full_x2)
            prev.full_y1 = min(prev.full_y1, item.full_y1)
            prev.full_y2 = max(prev.full_y2, item.full_y2)
            prev.component_labels.extend(item.component_labels)
        else:
            merged_groups.append(item)

    # Attach floating diacritics (i-dots, t-bars) to nearest horizontally compatible group
    max_attach_dist = max(10, int(0.30 * unit_height))
    for lbl, fx1, fx2, fy1, fy2 in floating_items:
        best_grp: Optional[_CoreGroup] = None
        best_dist = max_attach_dist + 1
        for grp in merged_groups:
            if fx2 >= grp.full_x1 and fx1 <= grp.full_x2:
                dist = 0
            else:
                dist = min(abs(fx1 - grp.full_x2), abs(grp.full_x1 - fx2))
            if dist < best_dist:
                best_dist = dist
                best_grp = grp
        if best_grp is not None and best_dist <= max_attach_dist:
            best_grp.full_x1 = min(best_grp.full_x1, fx1)
            best_grp.full_x2 = max(best_grp.full_x2, fx2)
            best_grp.full_y1 = min(best_grp.full_y1, fy1)
            best_grp.full_y2 = max(best_grp.full_y2, fy2)
            best_grp.component_labels.append(lbl)

    return merged_groups, labels


def _compute_worksheet_split_threshold(all_norm_gaps: Sequence[float]) -> float:
    """Compute a worksheet-wide 1D bimodal threshold separating intra-word vs inter-word gaps."""
    non_fissure = sorted(g for g in all_norm_gaps if g >= 0.08)
    if not non_fissure:
        return DEFAULT_WORD_GAP_RATIO
    if len(non_fissure) == 1:
        return MIN_WORD_GAP_RATIO if non_fissure[0] >= MIN_WORD_GAP_RATIO else DEFAULT_WORD_GAP_RATIO
    if non_fissure[0] >= MIN_WORD_GAP_RATIO:
        return MIN_WORD_GAP_RATIO
    if non_fissure[-1] < MIN_WORD_GAP_RATIO:
        return DEFAULT_WORD_GAP_RATIO

    vals = np.asarray(non_fissure, dtype=np.float64)
    best_var = float("inf")
    best_split_idx = -1
    for split_idx in range(1, len(vals)):
        low = vals[:split_idx]
        high = vals[split_idx:]
        within_var = float(np.var(low) * len(low) + np.var(high) * len(high))
        if within_var < best_var:
            best_var = within_var
            best_split_idx = split_idx

    if best_split_idx <= 0:
        return DEFAULT_WORD_GAP_RATIO

    low_cluster = vals[:best_split_idx]
    high_cluster = vals[best_split_idx:]
    low_mean = float(np.mean(low_cluster))
    high_mean = float(np.mean(high_cluster))

    if high_mean >= 1.6 * max(low_mean, 0.12) and high_mean >= MIN_WORD_GAP_RATIO:
        midpoint = 0.5 * (float(low_cluster[-1]) + float(high_cluster[0]))
        return float(max(MIN_WORD_GAP_RATIO, min(MAX_WORD_GAP_RATIO, midpoint)))

    return DEFAULT_WORD_GAP_RATIO
```

3. Refactor `segment_lines_and_words` in `backend/app/cv/segmentation.py` into a clean two-phase pass over lines:
   - **Pass 1 (per ruling row `i`):** build `proj_mask` using `_suppress_color_rulings`, `_erase_ruling_strip_preserving_bridges`, thin-horizontal remnant removal, and speckle cleanup; extract `(core_groups, cc_labels)` via `_extract_line_core_groups`; collect positive normalized inter-group core gaps (`(g[k+1].core_x1 - g[k].core_x2) / unit_height`) into `all_worksheet_norm_gaps`.
   - Compute `split_threshold_ratio = _compute_worksheet_split_threshold(all_worksheet_norm_gaps)` once across the entire worksheet.
   - **Pass 2 (per ruling row `i`):** group consecutive `_CoreGroup` items into candidate words whenever `gap_norm < split_threshold_ratio` (and `gap_px < max(18, int(MIN_WORD_GAP_RATIO * unit_height))` guard). For each candidate group cluster:
     - Build `word_ink_mask` from the union of `cc_labels` belonging to those `_CoreGroup` items (so overhanging strokes from neighboring words are excluded from this word's mask and tight bbox!).
     - Run the exact existing filters (full-width artifact, vertical margin curvature, density, min width/height/area, border proximity, core-zone ink, upper/lower overhang check, `_is_descender_bleed_from_above`, faint ghost text).
     - Record `raw_intra_word_gaps` from the grouped inter-component core gaps (plus sub-run gaps inside wide single components if needed so `test_segment_lines_and_words_structure` and `spacing.py` keep exact intra-word gap metrics).
   - Remove the old `n_rulings == 1` boundary cap (`segmentation.py:734-740`).
   - Accept optional `target_words: Optional[Sequence[str]] = None` and `transcribe_fn: Optional[Callable[[np.ndarray, Optional[np.ndarray]], str]] = None` (if `expected_word_count is None and target_words`, set `expected_word_count = len(target_words)`). Keep existing §5.2c fallback active until Task 3 wires `reconciliation.py`.

- [ ] **Step 4: Run full segmentation and CV feature tests + ruff**

Run from `backend/`:
`uv run pytest tests/cv/test_segmentation.py tests/cv/test_spacing.py tests/cv/test_baseline.py tests/cv/test_size.py -v; uv run ruff check app/cv/segmentation.py tests/cv/test_segmentation.py`
Expected: ALL tests PASS (zero regressions in existing segmentation/feature tests + all 4 new tests PASS), ruff exits 0.

- [ ] **Step 5: Commit**

```bash
git add backend/app/cv/segmentation.py backend/tests/cv/test_segmentation.py
git commit -m "feat(cv): add core-zone component grouping and bimodal gap thresholding"
```

---

### Task 3: Target-Aware Bidirectional Reconciliation Module (Pass A Merge & Pass B Split)

**Files:**
- Create: `backend/app/cv/reconciliation.py`
- Modify: `backend/app/cv/segmentation.py` (replace inline §5.2c block with calls to `reconcile_over_split_words` and `reconcile_merged_words`)
- Create: `backend/tests/cv/test_reconciliation.py`

**Interfaces:**
- Consumes:
  - `DeskewResult` from `app.cv.guide_lines`
  - `LineSegment`, `WordSegment`, `_make_word_from_span`, `_find_best_tight_split_x`, `_find_ink_runs` from `app.cv.segmentation`
  - `align_words_to_targets`, `word_width_prior`, `_width_compatibility` from `app.cv.alignment`
- Produces in `backend/app/cv/reconciliation.py`:
  - `reconcile_over_split_words(line_segments: List[LineSegment], deskew: DeskewResult, line_proj_masks: dict[int, np.ndarray], expected_word_count: int, target_words: Optional[Sequence[str]] = None) -> int`
  - `reconcile_merged_words(line_segments: List[LineSegment], deskew: DeskewResult, line_proj_masks: dict[int, np.ndarray], expected_word_count: int, target_words: Optional[Sequence[str]] = None) -> int`

- [ ] **Step 1: Write failing tests in `backend/tests/cv/test_reconciliation.py`**

Create `backend/tests/cv/test_reconciliation.py`:

```python
"""Unit tests for target-aware bidirectional word reconciliation (Pass A & Pass B)."""

import cv2
import numpy as np
import pytest

from app.cv.guide_lines import DeskewResult
from app.cv.segmentation import PostSegmentationRejection, segment_lines_and_words


def _draw_word(
    binary: np.ndarray, x1: int, x2: int, mid_y: int, base_y: int, step: int = 20
) -> None:
    for x in range(x1, max(x1 + 1, x2 - 8), step):
        cv2.rectangle(binary, (x, mid_y + 8), (min(x2, x + 12), base_y - 4), 255, thickness=-1)
    cv2.line(binary, (x1, base_y - 10), (x2, base_y - 10), 255, thickness=4)


def test_pass_a_merges_detached_capital_on_multiline_worksheet():
    """Detached capital 'T' + 'he' on line 1 merges back to 'The' on a multi-line worksheet."""
    h, w = 900, 1400
    binary = np.zeros((h, w), dtype=np.uint8)

    # Line 0 (unit_h = 80): top=100, mid=180, base=260 -> "The" (split as 'T' + 'he') + "fox"
    # Detached 'T': x=100..145 (45px < 1.1*80), gap=44px (0.55*unit_h), 'he': x=189..300
    _draw_word(binary, 100, 145, 180, 260)
    _draw_word(binary, 189, 300, 180, 260)
    # Normal space (~110px) then 'fox'
    _draw_word(binary, 410, 560, 180, 260)

    # Line 1 (unit_h = 80): top=380, mid=460, base=540 -> "jumps" + "high"
    _draw_word(binary, 100, 340, 460, 540)
    _draw_word(binary, 450, 660, 460, 540)

    deskew = DeskewResult(
        gray=255 - binary,
        denoised=255 - binary,
        binary=binary,
        topline_y=[100, 380],
        midline_y=[180, 460],
        baseline_y=[260, 540],
    )

    result = segment_lines_and_words(
        deskew,
        target_words=["The", "fox", "jumps", "high"],
        validate_script=False,
    )
    assert result.total_word_count == 4
    assert len(result.lines[0].words) == 2
    assert len(result.lines[1].words) == 2
    # Merged 'The' spans x=100..300
    assert result.lines[0].words[0].bbox[0] <= 105
    assert result.lines[0].words[0].bbox[0] + result.lines[0].words[0].bbox[2] >= 295


def test_pass_b_splits_merged_short_words_not_wide_single_word():
    """On 'I am happy', merged 'I'+'am' splits instead of splitting the wide word 'happy'."""
    h, w = 600, 1600
    top_y, mid_y, base_y = 140, 240, 340  # unit_height = 100
    binary = np.zeros((h, w), dtype=np.uint8)

    # Merged "I am": 'I' at x=120..165 (45px), tight 22px gap, 'am' at x=187..365 (178px)
    _draw_word(binary, 120, 165, mid_y, base_y)
    _draw_word(binary, 187, 365, mid_y, base_y)

    # Single wide word "happy": x=490..870 (380px, solid continuous strokes, no valley)
    _draw_word(binary, 490, 870, mid_y, base_y, step=18)

    deskew = DeskewResult(
        gray=255 - binary,
        denoised=255 - binary,
        binary=binary,
        topline_y=[top_y],
        midline_y=[mid_y],
        baseline_y=[base_y],
    )

    result = segment_lines_and_words(
        deskew,
        target_words=["I", "am", "happy"],
        validate_script=False,
    )
    assert result.total_word_count == 3
    w0, w1, w2 = result.lines[0].words
    assert w0.bbox[2] < 80
    assert 130 <= w1.bbox[2] <= 220
    assert w2.bbox[2] >= 350


def test_anti_force_fit_rejects_incomplete_worksheet_without_valleys():
    """2 solid words written for a 5-word prompt must still raise SEGMENTATION_COUNT_MISMATCH."""
    h, w = 600, 1600
    top_y, mid_y, base_y = 140, 240, 340  # unit_height = 100
    binary = np.zeros((h, w), dtype=np.uint8)

    # Only 2 solid continuous words (no internal valleys)
    _draw_word(binary, 120, 360, mid_y, base_y, step=14)
    _draw_word(binary, 500, 740, mid_y, base_y, step=14)

    deskew = DeskewResult(
        gray=255 - binary,
        denoised=255 - binary,
        binary=binary,
        topline_y=[top_y],
        midline_y=[mid_y],
        baseline_y=[base_y],
    )

    with pytest.raises(PostSegmentationRejection) as exc_info:
        segment_lines_and_words(
            deskew,
            target_words=["the", "quick", "brown", "fox", "jumps"],
            validate_script=False,
        )
    assert exc_info.value.code == "SEGMENTATION_COUNT_MISMATCH"
    assert exc_info.value.detected_words == 2


def test_anti_force_fit_rejects_extra_clearly_separated_words():
    """8 well-spaced words for a 4-word prompt must not be force-merged; must reject."""
    h, w = 900, 1800
    binary = np.zeros((h, w), dtype=np.uint8)

    # 4 well-spaced words on line 0, 4 well-spaced words on line 1 (gap=130px > 0.85*80)
    for row_mid, row_base in ((180, 260), (460, 540)):
        for k in range(4):
            sx = 100 + k * 330
            _draw_word(binary, sx, sx + 200, row_mid, row_base)

    deskew = DeskewResult(
        gray=255 - binary,
        denoised=255 - binary,
        binary=binary,
        topline_y=[100, 380],
        midline_y=[180, 460],
        baseline_y=[260, 540],
    )

    with pytest.raises(PostSegmentationRejection) as exc_info:
        segment_lines_and_words(
            deskew,
            target_words=["the", "quick", "brown", "fox"],
            validate_script=False,
        )
    assert exc_info.value.code == "SEGMENTATION_COUNT_MISMATCH"
    assert exc_info.value.detected_words == 8
```

- [ ] **Step 2: Run the new reconciliation tests to verify they fail**

Run from `backend/`:
`uv run pytest tests/cv/test_reconciliation.py -v`
Expected: `test_pass_a_merges_detached_capital_on_multiline_worksheet` and `test_pass_b_splits_merged_short_words_not_wide_single_word` FAIL.

- [ ] **Step 3: Create `backend/app/cv/reconciliation.py` implementing Pass A & Pass B and wire into `segmentation.py`**

Create `backend/app/cv/reconciliation.py`:

```python
"""Target-aware bidirectional word reconciliation (CV_PIPELINE §5.2c).

Reconciles geometric word segmentation against activity target word width priors:
- Pass A (`reconcile_over_split_words`): merges same-line over-split fragments
  (e.g., detached leading capitals) when gaps are narrow and alignment improves.
- Pass B (`reconcile_merged_words`): splits merged word crops around expected
  width-prior split points only when a real physical core-zone ink valley exists.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, List, Optional, Sequence, Tuple

import numpy as np

from app.cv.alignment import _width_compatibility, align_words_to_targets, word_width_prior
from app.cv.guide_lines import DeskewResult

if TYPE_CHECKING:
    from app.cv.segmentation import LineSegment, WordSegment


def _reindex_lines(line_segments: List[LineSegment]) -> int:
    """Reassign sequential word_index across all lines and return total word count."""
    running_idx = 0
    for seg in line_segments:
        for w_item in seg.words:
            w_item.word_index = running_idx
            running_idx += 1
    return running_idx


def _refresh_line_gaps(seg: LineSegment) -> None:
    """Recompute line-level word_gaps, raw_word_gaps, and intra_word_gaps from seg.words."""
    u_h = max(1.0, float(seg.baseline_y - seg.midline_y))
    seg.raw_word_gaps = [
        max(0, seg.words[k + 1].bbox[0] - (seg.words[k].bbox[0] + seg.words[k].bbox[2]))
        for k in range(len(seg.words) - 1)
    ]
    seg.word_gaps = [round(g / u_h, 3) for g in seg.raw_word_gaps]
    seg.intra_word_gaps = [ig for w_item in seg.words for ig in w_item.intra_word_gaps]


def _alignment_quality_score(
    bboxes: Sequence[Tuple[int, int, int, int]],
    target_words: Sequence[str],
) -> float:
    """Score global width-prior alignment between segmented bboxes and target_words."""
    if not bboxes or not target_words:
        return 0.0
    alignments = align_words_to_targets(bboxes, target_words, transcriptions=None)
    matched = sum(a.similarity for a in alignments if a.match_type == "matched")
    unmatched_penalty = 0.35 * sum(1 for a in alignments if a.match_type == "unmatched")
    merged_penalty = 0.25 * sum(1 for a in alignments if a.match_type == "merged")
    count_penalty = 0.15 * abs(len(bboxes) - len(target_words))
    return (matched - unmatched_penalty - merged_penalty - count_penalty) / max(
        1, len(target_words)
    )


def _merge_two_words(
    left: WordSegment,
    right: WordSegment,
    deskew: DeskewResult,
    unit_height: float,
) -> WordSegment:
    """Combine two adjacent same-line WordSegments into one, absorbing their gap as intra-word."""
    from app.cv.segmentation import WordSegment

    lx, ly, lw, lh = left.bbox
    rx, ry, rw, rh = right.bbox
    x1 = min(lx, rx)
    y1 = min(ly, ry)
    x2 = max(lx + lw, rx + rw)
    y2 = max(ly + lh, ry + rh)
    bw = max(1, x2 - x1)
    bh = max(1, y2 - y1)

    absorbed_gap = max(0, rx - (lx + lw))
    raw_intra = list(left.raw_intra_word_gaps) + [absorbed_gap] + list(right.raw_intra_word_gaps)
    norm_intra = [round(g / unit_height, 3) for g in raw_intra]

    return WordSegment(
        word_index=left.word_index,
        bbox=(x1, y1, bw, bh),
        gray_crop=deskew.gray[y1 : y1 + bh, x1 : x1 + bw],
        binary_crop=deskew.binary[y1 : y1 + bh, x1 : x1 + bw],
        intra_word_gaps=norm_intra,
        raw_intra_word_gaps=raw_intra,
    )


def reconcile_over_split_words(
    line_segments: List[LineSegment],
    deskew: DeskewResult,
    line_proj_masks: dict[int, np.ndarray],
    expected_word_count: int,
    target_words: Optional[Sequence[str]] = None,
) -> int:
    """Pass A: Merge same-line over-split word fragments while total_words > expected_word_count."""
    del line_proj_masks  # Kept in signature for symmetry with Pass B/C
    total_words = _reindex_lines(line_segments)
    if expected_word_count <= 0 or total_words <= expected_word_count:
        return total_words

    target_priors = [word_width_prior(w) for w in target_words] if target_words else []

    while total_words > expected_word_count:
        all_word_gaps = [g for seg in line_segments for g in seg.word_gaps]
        med_word_gap = float(np.median(all_word_gaps)) if all_word_gaps else 0.75
        all_bboxes = [w.bbox for seg in line_segments for w in seg.words]
        base_score = (
            _alignment_quality_score(all_bboxes, target_words) if target_words else 0.0
        )
        px_per_unit = (
            sum(max(1, b[2]) for b in all_bboxes) / max(1e-6, sum(target_priors))
            if target_priors
            else 1.0
        )

        best_candidate: Optional[Tuple[LineSegment, int, float]] = None
        flat_offset = 0
        for seg in line_segments:
            u_h = max(1.0, float(seg.baseline_y - seg.midline_y))
            for idx in range(len(seg.words) - 1):
                w_left = seg.words[idx]
                w_right = seg.words[idx + 1]
                raw_gap = max(0, w_right.bbox[0] - (w_left.bbox[0] + w_left.bbox[2]))
                g_norm = raw_gap / u_h

                # Hard gap guardrail: never merge clearly separated words
                if g_norm > 0.85 and g_norm > 1.10 * med_word_gap:
                    continue

                narrow_piece = min(w_left.bbox[2], w_right.bbox[2]) < (1.10 * u_h)

                if target_words:
                    merged_x1 = min(w_left.bbox[0], w_right.bbox[0])
                    merged_x2 = max(
                        w_left.bbox[0] + w_left.bbox[2], w_right.bbox[0] + w_right.bbox[2]
                    )
                    merged_y1 = min(w_left.bbox[1], w_right.bbox[1])
                    merged_y2 = max(
                        w_left.bbox[1] + w_left.bbox[3], w_right.bbox[1] + w_right.bbox[3]
                    )
                    merged_bbox = (
                        merged_x1,
                        merged_y1,
                        max(1, merged_x2 - merged_x1),
                        max(1, merged_y2 - merged_y1),
                    )
                    flat_i = flat_offset + idx
                    cand_bboxes = (
                        all_bboxes[:flat_i] + [merged_bbox] + all_bboxes[flat_i + 2 :]
                    )
                    cand_align = align_words_to_targets(
                        cand_bboxes, target_words, transcriptions=None
                    )
                    merged_align = cand_align[flat_i]
                    if merged_align.target_word is not None:
                        exp_px = word_width_prior(merged_align.target_word) * px_per_unit
                        if merged_bbox[2] > 1.65 * max(1.0, exp_px):
                            continue
                        is_multi_char_target = len(merged_align.target_word) >= 2
                    else:
                        is_multi_char_target = False

                    cand_score = _alignment_quality_score(cand_bboxes, target_words)
                    delta = cand_score - base_score
                    detached_bonus = 0.08 if (narrow_piece and is_multi_char_target) else 0.0
                    if delta >= 0.05 or (detached_bonus > 0.0 and delta >= -0.02):
                        rank_score = delta + detached_bonus - 0.15 * g_norm
                        if best_candidate is None or rank_score > best_candidate[2]:
                            best_candidate = (seg, idx, rank_score)
                else:
                    if g_norm <= 0.65 and narrow_piece:
                        rank_score = 1.0 - g_norm
                        if best_candidate is None or rank_score > best_candidate[2]:
                            best_candidate = (seg, idx, rank_score)

            flat_offset += len(seg.words)

        if best_candidate is None:
            break

        target_seg, merge_idx, _ = best_candidate
        u_h = max(1.0, float(target_seg.baseline_y - target_seg.midline_y))
        merged = _merge_two_words(
            target_seg.words[merge_idx],
            target_seg.words[merge_idx + 1],
            deskew=deskew,
            unit_height=u_h,
        )
        target_seg.words[merge_idx : merge_idx + 2] = [merged]
        _refresh_line_gaps(target_seg)
        total_words = _reindex_lines(line_segments)

    return total_words


def _find_core_valley_near_ratio(
    proj_mask: np.ndarray,
    band_top: int,
    mid_y: int,
    base_y: int,
    word: WordSegment,
    unit_height: float,
    expected_ratio: float,
) -> Optional[Tuple[int, float]]:
    """Find a physical gap or deep low-ink valley in the core zone near expected_ratio."""
    from app.cv.segmentation import _find_ink_runs

    bx, _, bw, _ = word.bbox
    min_side_w = max(14, int(0.35 * unit_height))
    if bw < 2 * min_side_w + 4:
        return None

    core_y1 = max(0, mid_y - band_top - int(0.15 * unit_height))
    core_y2 = min(proj_mask.shape[0], base_y - band_top + int(0.15 * unit_height))
    if core_y2 <= core_y1:
        core_y1, core_y2 = 0, proj_mask.shape[0]

    core_slice = proj_mask[core_y1:core_y2, bx : bx + bw]
    core_proj = np.sum(core_slice > 0, axis=0)
    nonzero_vals = core_proj[core_proj > 0]
    if nonzero_vals.size == 0:
        return None

    target_rel = int(round(expected_ratio * bw))
    win_half = max(12, int(0.22 * bw))
    win_start = max(min_side_w, target_rel - win_half)
    win_end = min(bw - min_side_w, target_rel + win_half)
    if win_end <= win_start:
        return None

    ink_threshold = max(3, int(0.05 * unit_height))
    min_run_w = max(2, int(0.04 * unit_height))
    min_gap_w = max(3, int(0.05 * unit_height))

    # Pass 1: clear zero/near-zero core-zone gap inside search window
    runs = _find_ink_runs(core_proj, ink_threshold=ink_threshold, min_run_width=min_run_w)
    best_clear: Optional[Tuple[int, float]] = None
    for idx in range(len(runs) - 1):
        gs, ge = runs[idx][1], runs[idx + 1][0]
        gw = ge - gs
        g_mid = (gs + ge) // 2
        if gw >= min_gap_w and win_start <= g_mid <= win_end:
            proximity = 1.0 - abs(g_mid - target_rel) / max(1.0, float(win_half))
            score = (gw / unit_height) + 0.35 * proximity
            if best_clear is None or score > best_clear[1]:
                best_clear = (bx + g_mid, score)
    if best_clear is not None:
        return best_clear

    # Pass 2: genuine low-ink valley (thin ligature bridge) inside search window
    med_core = float(np.median(nonzero_vals))
    valley_thresh = min(
        max(ink_threshold + 2, int(0.08 * unit_height)),
        int(round(0.35 * med_core)),
    )
    if valley_thresh <= 0:
        return None

    valley_runs = _find_ink_runs(
        (core_proj <= valley_thresh).astype(np.int32) * 2,
        ink_threshold=1,
        min_run_width=max(4, int(0.05 * unit_height)),
    )
    best_valley: Optional[Tuple[int, float]] = None
    for vs, ve in valley_runs:
        v_mid = (vs + ve) // 2
        vw = ve - vs
        if win_start <= v_mid <= win_end:
            proximity = 1.0 - abs(v_mid - target_rel) / max(1.0, float(win_half))
            score = 0.75 * (vw / unit_height) + 0.30 * proximity
            if best_valley is None or score > best_valley[1]:
                best_valley = (bx + v_mid, score)
    return best_valley


def reconcile_merged_words(
    line_segments: List[LineSegment],
    deskew: DeskewResult,
    line_proj_masks: dict[int, np.ndarray],
    expected_word_count: int,
    target_words: Optional[Sequence[str]] = None,
) -> int:
    """Pass B: Split merged words using target width priors + physical core-zone valleys."""
    from app.cv.segmentation import _find_best_tight_split_x, _make_word_from_span

    img_h, img_w = deskew.binary.shape[:2]
    total_words = _reindex_lines(line_segments)
    if expected_word_count <= 0 or total_words == 0 or total_words >= expected_word_count:
        return total_words

    while total_words < expected_word_count:
        flat_refs: List[Tuple[LineSegment, int, WordSegment]] = [
            (seg, idx, w) for seg in line_segments for idx, w in enumerate(seg.words)
        ]
        if not flat_refs:
            break

        best_candidate: Optional[Tuple[LineSegment, int, int, float]] = None

        if target_words:
            bboxes = [w.bbox for _, _, w in flat_refs]
            priors = [word_width_prior(t) for t in target_words]
            px_per_unit = sum(max(1, b[2]) for b in bboxes) / max(1e-6, sum(priors))
            alignments = align_words_to_targets(bboxes, target_words, transcriptions=None)

            # Collect candidate (flat_idx, left_prior, right_prior, priority_bonus)
            split_targets: List[Tuple[int, float, float, float]] = []
            for flat_i, aln in enumerate(alignments):
                if aln.match_type == "merged" and len(aln.target_indices) == 2:
                    j0, j1 = aln.target_indices
                    split_targets.append((flat_i, priors[j0], priors[j1], 0.50))

            if not split_targets:
                # Fallback: check crops significantly wider than their aligned single target
                for flat_i, aln in enumerate(alignments):
                    if aln.target_indices:
                        j0 = aln.target_indices[0]
                        if j0 + 1 < len(priors):
                            exp_single = priors[j0] * px_per_unit
                            actual_w = float(bboxes[flat_i][2])
                            if actual_w >= 1.45 * max(1.0, exp_single):
                                compat_m = _width_compatibility(
                                    actual_w, priors[j0] + priors[j0 + 1], px_per_unit
                                )
                                if compat_m >= 0.45:
                                    split_targets.append(
                                        (flat_i, priors[j0], priors[j0 + 1], 0.20 * compat_m)
                                    )

            for flat_i, p_left, p_right, bonus in split_targets:
                seg, w_idx, w_seg = flat_refs[flat_i]
                pm = line_proj_masks.get(seg.line_index)
                if pm is None:
                    continue
                u_h = max(1.0, float(seg.baseline_y - seg.midline_y))
                expected_ratio = p_left / max(1e-6, p_left + p_right)
                found = _find_core_valley_near_ratio(
                    proj_mask=pm,
                    band_top=seg.row_band[0],
                    mid_y=seg.midline_y,
                    base_y=seg.baseline_y,
                    word=w_seg,
                    unit_height=u_h,
                    expected_ratio=expected_ratio,
                )
                if found is not None:
                    split_x, score = found
                    total_score = score + bonus
                    if best_candidate is None or total_score > best_candidate[3]:
                        best_candidate = (seg, w_idx, split_x, total_score)
        else:
            all_widths = [w.bbox[2] for _, _, w in flat_refs]
            median_w = float(np.median(all_widths))
            for seg, w_idx, w_seg in flat_refs:
                pm = line_proj_masks.get(seg.line_index)
                if pm is None:
                    continue
                u_h = max(1.0, float(seg.baseline_y - seg.midline_y))
                found = _find_best_tight_split_x(
                    proj_mask=pm,
                    word=w_seg,
                    unit_height=u_h,
                    median_word_w=median_w,
                    num_total_words=total_words,
                )
                if found is not None:
                    split_x, score = found
                    if best_candidate is None or score > best_candidate[3]:
                        best_candidate = (seg, w_idx, split_x, score)

        if best_candidate is None:
            break

        target_seg, w_idx, split_x, _ = best_candidate
        pm = line_proj_masks[target_seg.line_index]
        u_h = max(1.0, float(target_seg.baseline_y - target_seg.midline_y))
        orig_word = target_seg.words[w_idx]
        ox, _, ow, _ = orig_word.bbox
        left_word = _make_word_from_span(
            proj_mask=pm,
            deskew=deskew,
            band_top=target_seg.row_band[0],
            band_bottom=target_seg.row_band[1],
            top_y=target_seg.topline_y,
            mid_y=target_seg.midline_y,
            base_y=target_seg.baseline_y,
            x_start=ox,
            x_end=split_x,
            word_index=orig_word.word_index,
            unit_height=u_h,
            img_w=img_w,
            img_h=img_h,
        )
        right_word = _make_word_from_span(
            proj_mask=pm,
            deskew=deskew,
            band_top=target_seg.row_band[0],
            band_bottom=target_seg.row_band[1],
            top_y=target_seg.topline_y,
            mid_y=target_seg.midline_y,
            base_y=target_seg.baseline_y,
            x_start=split_x,
            x_end=ox + ow,
            word_index=orig_word.word_index + 1,
            unit_height=u_h,
            img_w=img_w,
            img_h=img_h,
        )
        if left_word is None or right_word is None:
            break

        target_seg.words[w_idx : w_idx + 1] = [left_word, right_word]
        _refresh_line_gaps(target_seg)
        total_words = _reindex_lines(line_segments)

    return total_words
```

Then in `backend/app/cv/segmentation.py`, replace the old inline §5.2c `while total_words < expected_word_count:` block with:

```python
    from app.cv.reconciliation import reconcile_merged_words, reconcile_over_split_words

    if expected_word_count is not None and total_words > expected_word_count:
        total_words = reconcile_over_split_words(
            line_segments=line_segments,
            deskew=deskew,
            line_proj_masks=line_proj_masks,
            expected_word_count=expected_word_count,
            target_words=target_words,
        )
    elif expected_word_count is not None and 0 < total_words < expected_word_count:
        total_words = reconcile_merged_words(
            line_segments=line_segments,
            deskew=deskew,
            line_proj_masks=line_proj_masks,
            expected_word_count=expected_word_count,
            target_words=target_words,
        )
```

- [ ] **Step 4: Run reconciliation + segmentation tests and ruff**

Run from `backend/`:
`uv run pytest tests/cv/test_reconciliation.py tests/cv/test_segmentation.py -v; uv run ruff check app/cv/reconciliation.py app/cv/segmentation.py tests/cv/test_reconciliation.py`
Expected: ALL tests PASS, ruff exits 0.

- [ ] **Step 5: Commit**

```bash
git add backend/app/cv/reconciliation.py backend/app/cv/segmentation.py backend/tests/cv/test_reconciliation.py
git commit -m "feat(cv): add target-aware bidirectional word reconciliation"
```

---

### Task 4: Optional HTR Tie-Breaker (Pass C) & Pipeline/API Wiring

**Files:**
- Modify: `backend/app/cv/reconciliation.py` (add `htr_tiebreak_reconciliation`)
- Modify: `backend/app/cv/segmentation.py` (invoke Pass C before `validate_segmentation`, attach `detected_text` on `PostSegmentationRejection`)
- Modify: `backend/app/cv/pipeline.py:113-220`
- Modify: `backend/app/api/submissions.py:395-450`
- Test: `backend/tests/cv/test_reconciliation.py`, `backend/tests/cv/test_pipeline.py`

**Interfaces:**
- Consumes:
  - `levenshtein_similarity` from `app.ml.htr` (pure Python string similarity — no TensorFlow import at module load)
  - `predict_word_with_probs`, `is_htr_stub_mode` in `app.api.submissions`
- Produces:
  - `htr_tiebreak_reconciliation(line_segments: List[LineSegment], deskew: DeskewResult, line_proj_masks: dict[int, np.ndarray], target_words: Sequence[str], transcribe_fn: Callable[[np.ndarray, Optional[np.ndarray]], str]) -> Tuple[int, Optional[List[str]]]`
  - `run_cv_pipeline(image_bytes: bytes, expected_word_count: Optional[int] = None, target_text: Optional[str] = None, transcribe_fn: Optional[Callable[[np.ndarray, Optional[np.ndarray]], str]] = None) -> CVPipelineResult`

- [ ] **Step 1: Write failing tests in `backend/tests/cv/test_reconciliation.py` and `backend/tests/cv/test_pipeline.py`**

Append to `backend/tests/cv/test_reconciliation.py`:

```python
def test_pass_c_htr_tiebreaker_accepts_borderline_merge_when_similarity_improves():
    """When geometric passes still leave N = M + 1, Pass C accepts a merge if HTR confirms it."""
    h, w = 600, 1400
    top_y, mid_y, base_y = 140, 220, 300  # unit_height = 80
    binary = np.zeros((h, w), dtype=np.uint8)

    # 'sun' + 'shine' separated by 66px (0.825 * unit_h) -> Pass A conservative on similar-width halves
    # followed by 'bright' separated by 120px
    _draw_word(binary, 100, 240, mid_y, base_y)
    _draw_word(binary, 306, 460, mid_y, base_y)
    _draw_word(binary, 580, 760, mid_y, base_y)

    deskew = DeskewResult(
        gray=255 - binary,
        denoised=255 - binary,
        binary=binary,
        topline_y=[top_y],
        midline_y=[mid_y],
        baseline_y=[base_y],
    )

    def fake_transcribe(gray_crop: np.ndarray, _mask: np.ndarray | None) -> str:
        cw = gray_crop.shape[1]
        if cw >= 320:
            return "sunshine"
        if cw <= 145:
            return "sun"
        if cw <= 165:
            return "shine"
        return "bright"

    result = segment_lines_and_words(
        deskew,
        target_words=["sunshine", "bright"],
        validate_script=False,
        transcribe_fn=fake_transcribe,
    )
    assert result.total_word_count == 2


def test_pass_c_populates_detected_text_when_mismatch_still_rejects():
    """If Pass C cannot improve similarity, PostSegmentationRejection carries detected_text."""
    h, w = 600, 1400
    top_y, mid_y, base_y = 140, 220, 300  # unit_height = 80
    binary = np.zeros((h, w), dtype=np.uint8)

    _draw_word(binary, 100, 260, mid_y, base_y)
    _draw_word(binary, 400, 560, mid_y, base_y)
    _draw_word(binary, 700, 860, mid_y, base_y)

    deskew = DeskewResult(
        gray=255 - binary,
        denoised=255 - binary,
        binary=binary,
        topline_y=[top_y],
        midline_y=[mid_y],
        baseline_y=[base_y],
    )

    calls = iter(["apple", "banana", "cherry", "apple", "banana", "cherry"])

    def fake_transcribe(_gray: np.ndarray, _mask: np.ndarray | None) -> str:
        return next(calls, "other")

    with pytest.raises(PostSegmentationRejection) as exc_info:
        segment_lines_and_words(
            deskew,
            target_words=["sunshine"],
            validate_script=False,
            transcribe_fn=fake_transcribe,
        )
    assert exc_info.value.code == "SEGMENTATION_COUNT_MISMATCH"
    assert exc_info.value.detected_text is not None
    assert "apple" in exc_info.value.detected_text
```

Append to `backend/tests/cv/test_pipeline.py`:

```python
def test_run_cv_pipeline_accepts_target_text_and_skips_transcribe_fn_on_exact_match():
    """Happy-path scans matching target_text word count never invoke transcribe_fn."""
    img_bytes = make_segmented_worksheet(num_lines=2, words_per_line=3, letter_width=17)
    called = False

    def fail_if_called(_gray, _mask):
        nonlocal called
        called = True
        return "unexpected"

    result = run_cv_pipeline(
        img_bytes,
        target_text="the quick brown fox jumps high",
        transcribe_fn=fail_if_called,
    )
    assert len(result.word_crops) == 6
    assert called is False
```

- [ ] **Step 2: Run the new tests to verify they fail**

Run from `backend/`:
`uv run pytest tests/cv/test_reconciliation.py -k "pass_c" tests/cv/test_pipeline.py -k "target_text" -v`
Expected: FAIL (`run_cv_pipeline` does not accept `target_text`, Pass C not implemented yet).

- [ ] **Step 3: Implement `htr_tiebreak_reconciliation` in `reconciliation.py` and wire through `segmentation.py`, `pipeline.py`, and `submissions.py`**

1. Append `htr_tiebreak_reconciliation` to `backend/app/cv/reconciliation.py`:

```python
def _mean_target_similarity(
    transcriptions: Sequence[str],
    bboxes: Sequence[Tuple[int, int, int, int]],
    target_words: Sequence[str],
) -> float:
    """Compute mean cursive-aware Levenshtein similarity across aligned target words."""
    if not transcriptions or not target_words:
        return 0.0
    alignments = align_words_to_targets(bboxes, target_words, transcriptions=transcriptions)
    matched_sum = sum(a.similarity for a in alignments if a.match_type == "matched")
    return matched_sum / max(1, len(target_words))


def htr_tiebreak_reconciliation(
    line_segments: List[LineSegment],
    deskew: DeskewResult,
    line_proj_masks: dict[int, np.ndarray],
    target_words: Sequence[str],
    transcribe_fn: Callable[[np.ndarray, Optional[np.ndarray]], str],
) -> Tuple[int, Optional[List[str]]]:
    """Pass C: Optional HTR tie-breaker for borderline mismatches (|N - M| <= 2, N > 0).

    Returns (updated_total_word_count, transcriptions_or_None).
    """
    from app.cv.segmentation import _make_word_from_span

    total_words = _reindex_lines(line_segments)
    expected = len(target_words)
    if expected == 0 or total_words == 0 or total_words == expected:
        return total_words, None
    if abs(total_words - expected) > 2:
        return total_words, None

    flat_words = [w for seg in line_segments for w in seg.words]
    base_trans = [transcribe_fn(w.gray_crop, w.binary_crop) for w in flat_words]
    base_bboxes = [w.bbox for w in flat_words]
    base_sim = _mean_target_similarity(base_trans, base_bboxes, target_words)

    if total_words > expected:
        # Propose up to 3 narrowest same-line adjacent merges (respecting hard 1.15*unit_h ceiling)
        proposals: List[Tuple[float, LineSegment, int, int]] = []
        flat_offset = 0
        for seg in line_segments:
            u_h = max(1.0, float(seg.baseline_y - seg.midline_y))
            for idx in range(len(seg.words) - 1):
                raw_gap = max(
                    0,
                    seg.words[idx + 1].bbox[0] - (seg.words[idx].bbox[0] + seg.words[idx].bbox[2]),
                )
                g_norm = raw_gap / u_h
                if g_norm <= 1.15:
                    proposals.append((g_norm, seg, idx, flat_offset + idx))
            flat_offset += len(seg.words)
        proposals.sort(key=lambda item: item[0])

        best_choice: Optional[Tuple[float, LineSegment, int, WordSegment, List[str]]] = None
        for _, seg, idx, flat_i in proposals[:3]:
            u_h = max(1.0, float(seg.baseline_y - seg.midline_y))
            merged = _merge_two_words(seg.words[idx], seg.words[idx + 1], deskew, u_h)
            merged_text = transcribe_fn(merged.gray_crop, merged.binary_crop)
            cand_trans = base_trans[:flat_i] + [merged_text] + base_trans[flat_i + 2 :]
            cand_bboxes = base_bboxes[:flat_i] + [merged.bbox] + base_bboxes[flat_i + 2 :]
            cand_sim = _mean_target_similarity(cand_trans, cand_bboxes, target_words)
            cand_align = align_words_to_targets(
                cand_bboxes, target_words, transcriptions=cand_trans
            )
            if (cand_sim - base_sim) >= 0.10 and cand_align[flat_i].similarity >= 0.35:
                if best_choice is None or cand_sim > best_choice[0]:
                    best_choice = (cand_sim, seg, idx, merged, cand_trans)

        if best_choice is not None:
            _, seg, idx, merged, new_trans = best_choice
            seg.words[idx : idx + 2] = [merged]
            _refresh_line_gaps(seg)
            return _reindex_lines(line_segments), new_trans

        return total_words, base_trans

    # total_words < expected: propose up to 3 core-zone valley splits on widest crops
    img_h, img_w = deskew.binary.shape[:2]
    flat_refs = [(seg, idx, w) for seg in line_segments for idx, w in enumerate(seg.words)]
    ranked_wide = sorted(
        enumerate(flat_refs), key=lambda item: item[1][2].bbox[2], reverse=True
    )[:3]

    best_split: Optional[Tuple[float, LineSegment, int, WordSegment, WordSegment, List[str]]] = (
        None
    )
    for flat_i, (seg, idx, w_seg) in ranked_wide:
        pm = line_proj_masks.get(seg.line_index)
        if pm is None:
            continue
        u_h = max(1.0, float(seg.baseline_y - seg.midline_y))
        found = _find_core_valley_near_ratio(
            proj_mask=pm,
            band_top=seg.row_band[0],
            mid_y=seg.midline_y,
            base_y=seg.baseline_y,
            word=w_seg,
            unit_height=u_h,
            expected_ratio=0.5,
        )
        if found is None:
            continue
        split_x, _ = found
        ox, _, ow, _ = w_seg.bbox
        left_w = _make_word_from_span(
            proj_mask=pm,
            deskew=deskew,
            band_top=seg.row_band[0],
            band_bottom=seg.row_band[1],
            top_y=seg.topline_y,
            mid_y=seg.midline_y,
            base_y=seg.baseline_y,
            x_start=ox,
            x_end=split_x,
            word_index=w_seg.word_index,
            unit_height=u_h,
            img_w=img_w,
            img_h=img_h,
        )
        right_w = _make_word_from_span(
            proj_mask=pm,
            deskew=deskew,
            band_top=seg.row_band[0],
            band_bottom=seg.row_band[1],
            top_y=seg.topline_y,
            mid_y=seg.midline_y,
            base_y=seg.baseline_y,
            x_start=split_x,
            x_end=ox + ow,
            word_index=w_seg.word_index + 1,
            unit_height=u_h,
            img_w=img_w,
            img_h=img_h,
        )
        if left_w is None or right_w is None:
            continue

        left_text = transcribe_fn(left_w.gray_crop, left_w.binary_crop)
        right_text = transcribe_fn(right_w.gray_crop, right_w.binary_crop)
        cand_trans = base_trans[:flat_i] + [left_text, right_text] + base_trans[flat_i + 1 :]
        cand_bboxes = base_bboxes[:flat_i] + [left_w.bbox, right_w.bbox] + base_bboxes[flat_i + 1 :]
        cand_sim = _mean_target_similarity(cand_trans, cand_bboxes, target_words)
        cand_align = align_words_to_targets(cand_bboxes, target_words, transcriptions=cand_trans)
        if (
            (cand_sim - base_sim) >= 0.10
            and cand_align[flat_i].similarity >= 0.35
            and cand_align[flat_i + 1].similarity >= 0.35
        ):
            if best_split is None or cand_sim > best_split[0]:
                best_split = (cand_sim, seg, idx, left_w, right_w, cand_trans)

    if best_split is not None:
        _, seg, idx, left_w, right_w, new_trans = best_split
        seg.words[idx : idx + 1] = [left_w, right_w]
        _refresh_line_gaps(seg)
        return _reindex_lines(line_segments), new_trans

    return total_words, base_trans
```

*(Ensure `Callable` is imported in `backend/app/cv/reconciliation.py`.)*

2. In `backend/app/cv/segmentation.py`, invoke Pass C right after Pass A / Pass B (before `validate_segmentation`), and attach `detected_text` if `validate_segmentation` raises:

```python
    htr_transcriptions: Optional[List[str]] = None
    if (
        transcribe_fn is not None
        and target_words
        and total_words > 0
        and total_words != len(target_words)
    ):
        from app.cv.reconciliation import htr_tiebreak_reconciliation

        total_words, htr_transcriptions = htr_tiebreak_reconciliation(
            line_segments=line_segments,
            deskew=deskew,
            line_proj_masks=line_proj_masks,
            target_words=target_words,
            transcribe_fn=transcribe_fn,
        )
```

And wrap `validate_segmentation`:

```python
    if expected_word_count is not None:
        try:
            validate_segmentation(
                detected_words=total_words,
                expected_words=expected_word_count,
            )
        except PostSegmentationRejection as exc:
            if htr_transcriptions:
                joined = " ".join(t for t in htr_transcriptions if t)
                if joined:
                    exc.detected_text = joined
            raise
```

3. Update `run_cv_pipeline` in `backend/app/cv/pipeline.py`:

```python
def run_cv_pipeline(
    image_bytes: bytes,
    expected_word_count: Optional[int] = None,
    target_text: Optional[str] = None,
    transcribe_fn: Optional[Callable[[np.ndarray, Optional[np.ndarray]], str]] = None,
) -> CVPipelineResult:
```

Compute `target_words = target_text.split() if target_text else None`, default `expected_word_count = len(target_words)` when `expected_word_count is None and target_words`, and forward `target_words=target_words, transcribe_fn=transcribe_fn` to `segment_lines_and_words(...)`.

4. Update `backend/app/api/submissions.py` around lines 395–439:

```python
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
        details = {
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
```

*(Ensure `is_htr_stub_mode` is imported from `app.ml.htr` in `backend/app/api/submissions.py`.)*

- [ ] **Step 4: Run CV + API unit tests and ruff**

Run from `backend/`:
`uv run pytest tests/cv/ -v; uv run ruff check app/cv/ app/api/submissions.py tests/cv/`
Expected: All CV tests PASS, ruff exits 0.

- [ ] **Step 5: Commit**

```bash
git add backend/app/cv/reconciliation.py backend/app/cv/segmentation.py backend/app/cv/pipeline.py backend/app/api/submissions.py backend/tests/cv/test_reconciliation.py backend/tests/cv/test_pipeline.py
git commit -m "feat(cv,api): wire target text and optional HTR tie-breaker into segmentation"
```

---

### Task 5: Update `docs/CV_PIPELINE.md` & Full Verification Suite

**Files:**
- Modify: `docs/CV_PIPELINE.md:97-145`

**Interfaces:**
- Consumes: Final implemented behavior from Tasks 1–4.
- Produces: Updated `docs/CV_PIPELINE.md` §4 & §5 matching code 1:1.

- [ ] **Step 1: Update `docs/CV_PIPELINE.md` §4 and §5**

Update §4 to document symmetric blue/red local ruling prominence and `_interpolate_missing_rulings()` (regular-grid interior row recovery requiring handwriting ink).
Update §5.2 to document:
1. Color-aware + bridge-preserving ruling suppression.
2. Core-zone connected-component grouping + floating diacritic attachment (`0.30 × unit_height`).
3. Worksheet-wide 1D bimodal gap threshold bounded to `[0.42, 0.95] × unit_height`.
4. §5.2c Target-aware bidirectional reconciliation (`backend/app/cv/reconciliation.py` — Pass A same-line over-split merge, Pass B width-prior core-zone valley split, Pass C optional HTR tie-breaker for `|N - M| <= 2` when HTR model is active, plus anti-force-fit guardrails).

- [ ] **Step 2: Run lint and CV test suite**

Run from `backend/`:
`uv run ruff check .; uv run pytest tests/cv/ -v`
Expected: 0 lint errors, all `tests/cv/` PASS.

- [ ] **Step 3: Run full ephemeral Supabase stack pytest (required by `AGENTS.md` §5 because `app/api/submissions.py` changed)**

Run from repo root / `backend/`:
```powershell
supabase start
supabase db reset
cd backend
uv run pytest -v
cd ..
supabase stop
```
Expected: Full backend test suite PASSES.

- [ ] **Step 4: Commit documentation update**

```bash
git add docs/CV_PIPELINE.md
git commit -m "docs(cv): document ruling interpolation and target-aware word segmentation"
```
