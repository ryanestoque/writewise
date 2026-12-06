# Results and Discussions — Section 1 Flow

**Working Title:** *Developed Computer Vision and CNN-Based Cursive Handwriting Assessment System*  
**Aligned Objective:** Objective 1 — *To develop a Computer Vision and CNN-based system capable of automatically assessing uploaded cursive handwriting activity sheets using the criteria of letter formation, size consistency, spacing, slant uniformity, and baseline alignment.* ([objectives-of-the-study.md](objectives-of-the-study.md))

---

## Paragraph-by-Paragraph Flow

### Paragraph 1 — System Overview & Architecture *(Results)*
- Re-anchor to Objective 1: state that WriteWise was developed as a web-based automated cursive handwriting assessment system accessible on desktop and mobile browsers.
- Describe the three-part architecture ([ARCHITECTURE.md](../ARCHITECTURE.md)):
  - **Frontend:** Next.js, React, TypeScript, Tailwind CSS, and shadcn/ui (deployed on Vercel), providing separate Teacher and Parent portals.
  - **Backend:** Python FastAPI service (deployed on Railway) running the OpenCV pipeline, HTR verification, and CNN inference **in-process** within a single synchronous worker (no separate ML microservice or background queue).
  - **Data & Storage:** Supabase (PostgreSQL with Row-Level Security, Auth, and private Storage buckets for worksheet images and model artifacts).
- **Attach:** **Figure 1.1** (*WriteWise System Architecture Diagram*).

### Paragraph 2 — Upload Hardening & Image Quality Gate *(Results)*
- Walk through what happens the moment a user uploads a worksheet photo (before any handwriting analysis runs):
  1. **Upload Hardening:** Magic-byte file-signature validation, pixel-dimension cap, and unconditional EXIF metadata stripping (removing GPS/device info for RA 10173 privacy compliance).
  2. **Quality Gate:** Fail-fast checks in order—resolution ($\ge 1500\text{px}$ shorter side), brightness, local stroke contrast, and noise-filtered Laplacian blur variance around stroke candidates ([CV_PIPELINE.md §2](../CV_PIPELINE.md)).
  3. **Guideline Presence Gate:** Verifies standard 3-line penmanship ruling (topline, midline, baseline); unruled sheets are rejected (`QUALITY_GATE_NO_GUIDELINES`).
- Note that rejected uploads are **persisted with their status and failure reason** rather than silently discarded, giving teachers/parents actionable retake guidance.
- **Attach:** **Figure 1.2** (*End-to-End CV and CNN Assessment Pipeline Flowchart*) and **Table 1.2** (*Quality Gate Checks and Rejection Conditions*, optional).

### Paragraph 3 — Preprocessing, Deskewing, Segmentation & Text Verification *(Results)*
- Explain how an accepted image is prepared and segmented ([CV_PIPELINE.md §3–§5](../CV_PIPELINE.md)):
  1. **Preprocessing:** Grayscale conversion → 3×3 median blur (to reduce sensor noise while preserving stroke edges) → Otsu adaptive thresholding.
  2. **Guide-Line Detection, Deskew & Scale Normalization:** Hough-transform detection of 3-line rulings (with chromatic red/blue prominence and missing-row interpolation), rotation deskewing using the ruling angle, and canonical `100px` midline-to-baseline unit-height normalization.
  3. **Line & Word Segmentation:** Row bands derived from consecutive baselines, followed by column-gap projection with bridge-preserving ruling suppression to isolate individual word crops.
  4. **Target Text Verification:** Post-segmentation word-count check and `SimpleHTR` + cursive-aware Levenshtein verification to confirm the uploaded sheet matches the assigned activity text.
- **Attach:** **Figure 1.3** (*Step-by-Step Image Processing Output on a Sample Worksheet*: raw photo → thresholded/ruling-detected → deskewed/segmented word boxes → extracted word crop).

### Paragraph 4 — Five-Criterion Feature Extraction & Scoring Engine *(Results)*
- Detail how the five Objective 1 criteria are computed and aggregated into 0–100 scores ([CALIBRATION_SCORING_GUIDE.md](../CALIBRATION_SCORING_GUIDE.md)):
  - **Four OpenCV Geometric Criteria:**
    1. **Size Consistency:** lowercase body height ratio relative to the canonical midline-to-baseline unit height.
    2. **Spacing:** inter-word gap ratio (primary) and inter-letter gap ratio (secondary) normalized to unit height.
    3. **Slant Uniformity:** stroke stem orientation angle (`lsd_stems_v2`) and inter-word slant consistency.
    4. **Baseline Alignment:** vertical deviation of word baselines relative to the printed baseline.
  - **Fifth Criterion (CNN):**
    5. **Letter Formation:** each padded `96×96` grayscale word crop is passed through the MobileNetV2 Stage 1 cursive backbone and Stage 2 regression head, then averaged across the submission.
  - **Composite Score:** `CalibratedScoreProvider` converts the four geometric measurements using empirically calibrated targets/penalties, passes through the CNN formation score, and computes the unweighted mean across all five criteria.
- **Attach:** **Table 1.1** (*Summary of the Five Handwriting Assessment Criteria, Extraction Methods, and Measured Features*) and **Figure 1.4** (*Screenshots of the Upload Interface and Automated Five-Criterion Assessment Output* — keep the diagnostic overlay and trend charts for Section 2 to avoid repeating them).

### Paragraph 5 — Discussion: Design Rationale, Advantages & Scope Constraints *(Discussion)*
- **Why CV + CNN instead of standard OCR:** Explain that OCR only transcribes text and discards physical/structural penmanship quality, whereas combining OpenCV geometry with a CNN captures both spatial alignment and stroke formation.
- **Why 3-line ruling & word-level segmentation:** Justify using printed 3-line paper as a camera-scale-invariant reference (avoiding circular handwriting-based normalization) and stopping segmentation at the word level rather than attempting error-prone automatic cursive letter segmentation.
- **Why in-process MobileNetV2:** Explain that MobileNetV2 (~14 MB, ~2.34M params in the exported model) enables synchronous CPU inference without requiring a GPU server or separate inference microservice.
- **Known constraints:** Note that the system assumes 3-line ruled paper, reasonably clear/non-perspective-distorted photos, and teacher-predefined target text (not freeform essays).

---

## Attachments Checklist

| Label | Type | What It Shows | Source in Repo |
|---|---|---|---|
| **Figure 1.1** | Architecture Diagram | Next.js (Vercel) + FastAPI/CV/CNN (Railway) + Supabase | [ARCHITECTURE.md](../ARCHITECTURE.md) |
| **Figure 1.2** | Pipeline Flowchart | Steps 0–9 from Upload Hardening to Score Assembly | [CV_PIPELINE.md](../CV_PIPELINE.md) |
| **Figure 1.3** | Multi-Panel Image | Real sample worksheet passing through preprocessing, ruling detection, and word cropping | Capture from a sample run |
| **Table 1.1** | Summary Table | 5 criteria, CV vs. CNN module, geometric/model metric, 0–100 output | [CALIBRATION_SCORING_GUIDE.md](../CALIBRATION_SCORING_GUIDE.md) |
| **Table 1.2** *(optional)* | Threshold Table | Quality Gate checks (Resolution, Brightness, Contrast, Blur, Ruling) | [CV_PIPELINE.md §2](../CV_PIPELINE.md) |
| **Figure 1.4** | UI Screenshots | Worksheet Upload screen + Automated 5-Criterion Score Breakdown | Capture from deployed Teacher/Parent portal |
