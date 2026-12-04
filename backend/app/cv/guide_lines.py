"""CV Pipeline §4: Guide-Line Detection & Deskew.

Detects the 3-line ruling (topline, midline, baseline) and deskews the image.
"""

from dataclasses import dataclass
from typing import List, Optional

import cv2
import numpy as np

from app.cv.preprocessing import PreprocessResult


@dataclass
class DeskewResult:
    """Output of the guide-line detection and deskew stage."""

    gray: np.ndarray
    denoised: np.ndarray
    binary: np.ndarray
    baseline_y: List[int]
    midline_y: List[int]
    topline_y: List[int]
    deskew_angle: float = 0.0
    color: Optional[np.ndarray] = None
    deskewed_image_bytes: Optional[bytes] = None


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
    """Interpolate occluded interior 3-line triples on regular grids with handwriting ink."""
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


def detect_and_deskew(preprocessed: PreprocessResult) -> DeskewResult:
    """Detect guide lines and deskew the image.

    Parameters
    ----------
    preprocessed : PreprocessResult
        The output from the preprocessing stage.

    Returns
    -------
    DeskewResult
        The deskewed images and the Y-coordinates of the detected guide lines.
    """
    h, w = preprocessed.binary.shape

    # 1. Detect lines using HoughLinesP
    lines = cv2.HoughLinesP(
        preprocessed.binary,
        rho=1,
        theta=np.pi / 180,
        threshold=int(w * 0.2),  # Require line to span at least 20% of width
        minLineLength=w * 0.3,
        maxLineGap=w * 0.05,
    )

    deskew_angle = 0.0
    if lines is not None:
        angles = []
        for line in lines:
            x1, y1, x2, y2 = line.flatten()
            angle = np.degrees(np.arctan2(y2 - y1, x2 - x1))
            if -15 < angle < 15:
                angles.append(angle)

        if angles:
            deskew_angle = float(np.median(angles))

    # 2. Deskew the images
    center = (w // 2, h // 2)
    M = cv2.getRotationMatrix2D(center, deskew_angle, 1.0)

    gray = cv2.warpAffine(preprocessed.gray, M, (w, h), flags=cv2.INTER_LINEAR, borderValue=255)
    denoised = cv2.warpAffine(
        preprocessed.denoised, M, (w, h), flags=cv2.INTER_LINEAR, borderValue=255
    )
    binary = cv2.warpAffine(preprocessed.binary, M, (w, h), flags=cv2.INTER_NEAREST, borderValue=0)

    # Deskew color image for storage persistence when tilted
    deskewed_color = None
    deskewed_bytes = None
    if preprocessed.color is not None:
        if abs(deskew_angle) >= 0.1:
            deskewed_color = cv2.warpAffine(
                preprocessed.color, M, (w, h), flags=cv2.INTER_LINEAR, borderValue=(255, 255, 255)
            )
            success, enc = cv2.imencode(".jpg", deskewed_color, [int(cv2.IMWRITE_JPEG_QUALITY), 95])
            if success:
                deskewed_bytes = enc.tobytes()
        else:
            deskewed_color = preprocessed.color

    # 3. Find line Y-coordinates in deskewed image
    # Extract true horizontal line structures before finding row projection peaks
    # to prevent wide cursive handwriting words from being misidentified as guidelines.
    k_w = max(30, int(w * 0.035))
    h_kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (k_w, 1))
    h_only = cv2.morphologyEx(binary, cv2.MORPH_OPEN, h_kernel)

    # If color image is available, extract faint red ruling lines relative to local background
    # (ADR 0003) on blue-red-blue paper where red midlines are faint in grayscale.
    # Note: Global HSV thresholding (e.g. S >= 15) must NOT be used because warm indoor lighting
    # gives the entire paper an amber/reddish tint (Hue 0-15, S=30-80), flooding the image.
    # Instead, we measure the local red prominence above the surrounding paper background.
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

    row_proj = np.sum(h_only > 0, axis=1)  # number of guideline ink pixels per row

    # Find peaks (rows with many guideline ink pixels)
    peak_threshold = max(50, int(w * 0.05))
    # Fixed pixel floor rather than a fraction of image height so distant or
    # lower-resolution captures with compact rulings (<2% of frame height) are
    # still detected before scale normalization.
    min_line_spacing = 12
    max_total_span = int(h * 0.35)
    margin_guard = max(15, int(h * 0.02))

    # Filter out candidate rows whose horizontal ink span is too narrow (< 25% of image width)
    # to avoid wide cursive handwriting words or crossbars triggering guideline peaks.
    min_span = int(w * 0.25)
    filtered_row_proj = np.zeros(h, dtype=np.float32)
    for y in range(h):
        if row_proj[y] >= peak_threshold:
            window_mask = h_only[max(0, y - 3) : min(h, y + 4), :]
            nonzeros = np.where(window_mask > 0)[1]
            # np.where orders by row, so a sloped line's first/last X values need
            # not be its leftmost/rightmost pixels across this multi-row window.
            if len(nonzeros) > 0 and np.ptp(nonzeros) >= min_span:
                filtered_row_proj[y] = float(row_proj[y])

    peaks: List[int] = []
    peak_strengths: List[float] = []
    in_peak = False
    peak_start = 0
    for y, val in enumerate(filtered_row_proj):
        if val > 0:
            if not in_peak:
                in_peak = True
                peak_start = y
        else:
            if in_peak:
                in_peak = False
                peak_center = (peak_start + y - 1) // 2
                strength = float(np.max(filtered_row_proj[peak_start:y]))
                if peaks and (peak_center - peaks[-1]) < min_line_spacing:
                    if strength > peak_strengths[-1]:
                        peaks[-1] = peak_center
                        peak_strengths[-1] = strength
                else:
                    peaks.append(peak_center)
                    peak_strengths.append(strength)
    if in_peak:
        peak_center = (peak_start + len(filtered_row_proj) - 1) // 2
        strength = float(np.max(filtered_row_proj[peak_start:]))
        if peaks and (peak_center - peaks[-1]) < min_line_spacing:
            if strength > peak_strengths[-1]:
                peaks[-1] = peak_center
                peak_strengths[-1] = strength
        else:
            peaks.append(peak_center)
            peak_strengths.append(strength)

    kept_peaks = [
        (p, s) for p, s in zip(peaks, peak_strengths) if margin_guard <= p <= (h - margin_guard)
    ]
    peaks = [p for p, _ in kept_peaks]
    peak_strengths = [s for _, s in kept_peaks]

    # Group and validate rulings (topline, midline, baseline)
    # A standard worksheet has a repeating 3-line ruling.
    # Geometry validation ensures border noise, shadows, or absurd spacing (<12px)
    # are never accepted as handwriting guidelines.
    def _is_valid_triple(t: int, m: int, b: int) -> bool:
        sp1 = m - t
        sp2 = b - m
        return (
            sp1 >= min_line_spacing
            and sp2 >= min_line_spacing
            and (b - t) <= max_total_span
            and (0.55 <= (sp1 / sp2) <= 1.8)
            and t >= margin_guard
            and b <= (h - margin_guard)
        )

    def _group_rulings(start_offset: int) -> tuple[List[int], List[int], List[int]]:
        r_top, r_mid, r_base = [], [], []
        if len(peaks) < 3:
            return r_top, r_mid, r_base
        i = start_offset
        while i <= len(peaks) - 3:
            t = peaks[i]
            m_idx = i + 1
            b_idx = i + 2

            # A wide horizontal cursive stroke or ligature row can create a weak
            # secondary peak inside the core zone just above the real baseline.
            # If skipping a weaker peak yields a stronger baseline that is also
            # closer to symmetric ruling spacing (sp1 ~= sp2), prefer the true baseline.
            if (
                b_idx + 1 < len(peaks)
                and _is_valid_triple(t, peaks[m_idx], peaks[b_idx + 1])
                and peak_strengths[b_idx] < 0.65 * peak_strengths[b_idx + 1]
                and (
                    not _is_valid_triple(t, peaks[m_idx], peaks[b_idx])
                    or abs((peaks[b_idx + 1] - peaks[m_idx]) - (peaks[m_idx] - t))
                    < abs((peaks[b_idx] - peaks[m_idx]) - (peaks[m_idx] - t))
                )
            ):
                b_idx += 1

            m = peaks[m_idx]
            b = peaks[b_idx]

            if _is_valid_triple(t, m, b):
                sp1 = m - t
                sp2 = b - m
                r_top.append(t)
                r_mid.append(m)
                r_base.append(b)

                avg_sp = (sp1 + sp2) / 2.0
                # Determine if next row is continuous (shared baseline) or distinct.
                # On distinct 3-line paper, an inter-row gap separates row N's baseline and
                # row N+1's topline.
                # On continuous paper, peak b_idx is shared (base of row N is top of row N+1).
                next_i = b_idx + 1
                if b_idx + 2 < len(peaks):
                    c_sp1 = peaks[b_idx + 1] - peaks[b_idx]
                    c_sp2 = peaks[b_idx + 2] - peaks[b_idx + 1]
                    # Continuous grid requires the next ruling spacings to continue uniformly
                    if (
                        abs(c_sp1 - avg_sp) <= 0.20 * avg_sp
                        and abs(c_sp2 - avg_sp) <= 0.20 * avg_sp
                    ):
                        next_i = b_idx

                i = next_i
                continue
            i += 1
        return r_top, r_mid, r_base

    top0, mid0, base0 = _group_rulings(0)
    top1, mid1, base1 = _group_rulings(1)

    # On continuous paper (e.g. blue-red-blue), determine if row 0 starts at peak 0 or peak 1
    # by selecting the phase whose midlines match red guidelines or have higher core zone ink.
    if len(base1) >= 2 and len(base0) >= 2:
        score0, score1 = 0.0, 0.0
        if deskewed_color is not None:
            r0 = [
                float(
                    np.mean(
                        deskewed_color[
                            max(0, m - 2) : min(h, m + 3), int(w * 0.2) : int(w * 0.8), 2
                        ]
                    )
                    - np.mean(
                        deskewed_color[
                            max(0, m - 2) : min(h, m + 3), int(w * 0.2) : int(w * 0.8), 0
                        ]
                    )
                )
                for m in mid0
            ]
            r1 = [
                float(
                    np.mean(
                        deskewed_color[
                            max(0, m - 2) : min(h, m + 3), int(w * 0.2) : int(w * 0.8), 2
                        ]
                    )
                    - np.mean(
                        deskewed_color[
                            max(0, m - 2) : min(h, m + 3), int(w * 0.2) : int(w * 0.8), 0
                        ]
                    )
                )
                for m in mid1
            ]
            score0, score1 = float(np.mean(r0)), float(np.mean(r1))
            if abs(score1 - score0) >= 5.0:
                if score1 > score0:
                    topline_y, midline_y, baseline_y = top1, mid1, base1
                else:
                    topline_y, midline_y, baseline_y = top0, mid0, base0
            else:
                ink0 = [
                    float(np.sum(binary[m:b, int(w * 0.1) : int(w * 0.9)] > 0))
                    for m, b in zip(mid0, base0)
                ]
                ink1 = [
                    float(np.sum(binary[m:b, int(w * 0.1) : int(w * 0.9)] > 0))
                    for m, b in zip(mid1, base1)
                ]
                if np.mean(ink1) > np.mean(ink0) * 1.5:
                    topline_y, midline_y, baseline_y = top1, mid1, base1
                else:
                    topline_y, midline_y, baseline_y = top0, mid0, base0
        else:
            ink0 = [
                float(np.sum(binary[m:b, int(w * 0.1) : int(w * 0.9)] > 0))
                for m, b in zip(mid0, base0)
            ]
            ink1 = [
                float(np.sum(binary[m:b, int(w * 0.1) : int(w * 0.9)] > 0))
                for m, b in zip(mid1, base1)
            ]
            if np.mean(ink1) > np.mean(ink0) * 1.5:
                topline_y, midline_y, baseline_y = top1, mid1, base1
            else:
                topline_y, midline_y, baseline_y = top0, mid0, base0
    elif len(base1) > len(base0):
        topline_y, midline_y, baseline_y = top1, mid1, base1
    else:
        topline_y, midline_y, baseline_y = top0, mid0, base0

    # Filter rulings for global spacing consistency across the page.
    # Hand-ruled or printed worksheets have uniform line height; noise clusters
    # near paper margins (like shadows, barcodes, or text) with abnormal spacing are rejected.
    if len(baseline_y) >= 2:
        sps = [(b - t) / 2.0 for t, b in zip(topline_y, baseline_y)]
        med_sp = float(np.median(sps))
        filtered_top = []
        filtered_mid = []
        filtered_base = []
        for t, m, b, sp in zip(topline_y, midline_y, baseline_y, sps):
            if 0.6 <= (sp / med_sp) <= 1.5:
                filtered_top.append(t)
                filtered_mid.append(m)
                filtered_base.append(b)
        topline_y = filtered_top
        midline_y = filtered_mid
        baseline_y = filtered_base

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

    return DeskewResult(
        gray=gray,
        denoised=denoised,
        binary=binary,
        baseline_y=baseline_y,
        midline_y=midline_y,
        topline_y=topline_y,
        deskew_angle=deskew_angle,
        color=deskewed_color,
        deskewed_image_bytes=deskewed_bytes,
    )
