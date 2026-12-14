# WriteWise — ML_PIPELINE.md

**CNN Letter-Formation Model — Build Guide**

- **Document type:** Internal engineering build guide (companion to PRD.md, ARCHITECTURE.md, DESIGN.md, CV_PIPELINE.md, DATABASE.md, API_SPEC.md, TECH_STACK.md, SECURITY.md, TESTING.md, DEPLOYMENT.md)
- **Scope:** the CNN itself — architecture, training (both stages), evaluation, export, and deployed inference for letter-formation scoring. Picks up exactly where CV_PIPELINE.md §7 leaves off (a deskewed grayscale word crop) and ends at a per-word letter-formation score fed into the same `Measurement` output CV_PIPELINE.md defined (§8 there).
- **Status:** Production (Post-Defense, December 2026) — Stage 1, Stage 2 calibration, and SimpleHTR training/export completed.

---

## 1. The Core Problem This Doc Solves

Two mismatches had to be resolved before any model code gets written:

1. **Training data is per-character; runtime input is per-word.** Both candidate datasets (Kaggle's original cursive alphabet set, and CCC/C-Cube — see §2) are individual character images. CV_PIPELINE.md §1/§5 already committed to word-level segmentation only, not letter-level, so the model has to somehow bridge single-character training to whole-word inference.
2. **"Letter formation quality" was never a labeled target in any available dataset.** CCC and Kaggle both label *which* letter an image shows, not *how well-formed* it is. There's no off-the-shelf ground truth for the actual thing this system needs to score.

**Resolution — a two-stage model:**

- **Stage 1 — Character classifier**, fine-tuned on CCC. Its real purpose isn't to ship as a production classifier — it's to force the convolutional backbone to learn strong, cursive-specific stroke features (loops, joins, proportions) from a large labeled dataset. This is also what satisfies PRD §11's stated CNN evaluation (Accuracy/Precision/Recall/F1 on a held-out split) — see §5.
- **Stage 2 — Letter-formation regression head**, built on top of Stage 1's backbone, trained on the paired raw-measurement/teacher-score dataset Phase 1 is already collecting for the OpenCV criteria (PRD §5). This calibrates formation-quality scoring against real teacher judgment, the same calibration philosophy the other four criteria use — see §6.

Considered and rejected: a sliding-window approach using known target-text letter counts to estimate rough letter positions within a word crop, then classifying each window and aggregating. This reintroduces the exact window-misalignment risk CV_PIPELINE.md already rejected letter-level segmentation over — just moved into the ML layer instead of the CV layer.

---

## 2. Dataset — CCC (Cursive Character Challenge / C-Cube)

Switched from the originally-scoped Kaggle cursive alphabet dataset to CCC (Idiap): 57,293 individual cursive characters, manually extracted from cursive words, including both upper- and lowercase letters, each with baseline/upperline/extreme-point metadata.

### 2.1 Split
CCC ships its own predefined split — used as-is (`training/convert_ccc.py`, seed `42`, 10% validation carve-out, `52` case-sensitive classes `A–Z, a–z`):
- **Train: 34,344 characters**
- **Validation: 3,816 characters**
- **Test: 19,133 characters** — kept completely untouched for the final Stage 1 evaluation in §5.

### 2.2 Format Conversion
CCC data is stored in a custom `.chr` bitmap format. `training/convert_ccc.py` parses each `.chr` file into an inverted grayscale numpy array (`0` background → `255` white, `1` ink → `0` black via `(1 - bitmap) * 255`).

CCC also ships a `.vec` format with 34-dimensional pre-extracted feature vectors per character. **These are not used** — feeding pre-extracted vectors instead of raw pixels would bypass the CNN entirely, defeating Stage 1's actual purpose (teaching the backbone stroke features from raw pixels).

### 2.3 Input Sizing
Character bitmaps are variable-sized; MobileNetV2 needs a fixed input. Pipeline: **pad to square** (preserves stroke proportions, avoids distortion) → **resize to 96×96** — the smallest of Keras's official MobileNetV2 pretrained-weight sizes, chosen to keep CPU inference fast for Stage 2's later per-word-crop cost at runtime (§8).

---

## 3. Backbone Architecture

**MobileNetV2** (`tf.keras.applications.MobileNetV2`), ImageNet-pretrained, fine-tuned on CCC.

Chosen over heavier options (ResNet50, VGG, etc.) for two reasons:
- **Deployment constraint** — inference runs in-process on the same single Railway container as everything else (ARCHITECTURE's decision, no GPU, no separate inference service), and a submission with multiple words means multiple forward passes per submission (§8). MobileNetV2's small footprint (~14MB) and CPU-inference speed fit this directly.
- **Team constraint** — it's the most heavily documented "default" transfer-learning backbone in Keras tutorials, which matters for a 4-person team building this for the first time under a tight deadline.

*(EfficientNet-B0 would likely edge out MobileNetV2 on raw accuracy for similar compute cost — a genuinely close call, but not worth the extra unfamiliarity given the timeline.)*

---

## 4. Stage 1 — Fine-Tuning on CCC

**Goal:** teach the backbone cursive-specific stroke features via character classification. This model is never deployed as-is — only its (later frozen) convolutional layers carry forward into Stage 2.

### 4.1 Two-Phase Fine-Tuning
- **Phase A** — freeze the entire MobileNetV2 base. Train only the 52-class classification head (Adam `1e-3`).
- **Phase B** — unfreeze the upper ~30% of the MobileNetV2 base with **`adaptive_bn`** (allowing BatchNormalization layers in the unfrozen top block to adapt) at Adam `1e-5`. Controlled ablation (`stage1_bn_comparison.ipynb`) showed `adaptive_bn` beat `frozen_bn` on clean validation (`val_loss 0.4967` vs `0.5683`, `val_acc 84.72%` vs `83.36%`, `macro F1 74.55%` vs `73.97%`).

### 4.2 Augmentation
Keras `RandomRotation(±15°)` and `RandomZoom(±10%)` (**no elastic distortion** is used). `RandomTranslation(±5%)` was **removed** (`no_translation`) in the winning Experiment 5 run (`stage1_translation_comparison.ipynb`) after an input audit of `1,000` CCC training images found all touched a canvas edge and `21.6%` lost `>5%` ink under worst-case shift; removing translation improved clean validation from `val_loss 0.4992` / `val_acc 84.49%` / `macro F1 74.05%` to **`val_loss 0.4623` / `val_acc 86.11%` / `macro F1 79.00%`**.

### 4.3 Training Schedule
- **Optimizer:** Adam (`1e-3` in Phase A, `1e-5` in Phase B) with full dataset shuffle and early stopping on validation loss. Best checkpoint selected at **Epoch 48** (`2,324,596` parameters).

---

## 5. Stage 1 Evaluation *(Completed — Verified Defense Results)*

Evaluated once on CCC's **untouched 19,133-character test set** (`training/results/stage1_app_backbone_evaluation/summary.json`, `docs/research/results-and-discussion-flow/section-4.md`):

| Metric | Result (52 case-sensitive classes) |
|---|---|
| **Overall Accuracy** | **79.96%** (`15,298 / 19,133`) *(below the 90.0% aspirational PRD target)* |
| **Macro Avg** | Precision **71.87%**, Recall **70.27%**, F1 **70.34%** |
| **Weighted Avg** | Precision **80.65%**, Recall **79.96%**, F1 **79.78%** |
| **Best Clean Validation (Epoch 48)** | Accuracy **86.11%**, Loss **0.4623**, Macro F1 **79.00%** |

---

## 6. Stage 2 — Letter-Formation Regression Head

### 6.1 Granularity: Per-Word Scoring
Calibration data (the teacher's `ManualScore`, PRD §5/§8) is entered **once per submission**, but inference runs **per word crop** (CV_PIPELINE.md's handoff unit). Resolution: each word crop is scored **independently**, then averaged across the submission for calibration against the teacher's single per-submission score.

Chosen over pooling embeddings first and scoring once, for two reasons: simpler to train (no variable-length pooling logic across submissions with different word counts), and it produces a **per-word letter-formation score for free** — exactly the granular, spatially-anchored data PRD §7.4's diagnostic overlay needs to point at *which word* has weak formation, matching how every other criterion in CV_PIPELINE.md's schema already works per-word.

### 6.2 Training Labels — A Known Limitation
The teacher's per-submission score is inherited as the training target by **every word crop from that submission** (weak labeling) — there's no finer-grained ground truth, since asking teachers to score individual words during Phase 1 would be a heavier ask on top of what they're already doing manually.

**This means:** the model learns "how good is formation on a typical word from a submission this teacher rated this way," not "how good is this specific word." The **submission-level average** is what's actually calibrated against real teacher judgment; individual per-word scores are a reasonable-but-unverified interpolation. Document this limitation wherever per-word scores are surfaced (§13).

### 6.3 Architecture & Completed Stage 2 Calibration
- **Backbone: frozen** Stage 1 MobileNetV2 (`2.34M` total params in exported `writewise-model.keras`).
- **Head:** `GlobalAveragePooling2D` → `Dense(64, relu)` → optional `Dropout` (`--dropout`, default `0.0`) → `Dense(1, activation='linear')`. (`stage2_calibrate.py` also supports `--baseline` initialization with output bias `72.5`.)
- **Completed calibration run (`verification_report.md`, `section-3.md`):** Trained on **`611` real student word crops** from **`52` Phase 1 pilot worksheets** (`13` students × `4` activities), 90/10 crop split (`550` train / `61` val), MSE loss, Adam `1e-3`, early stopping patience `7` (best weights restored at Epoch 24):
  - **Static calibration crops (in-sample, `INTER_AREA`):** predictions `25.66–81.54`, **$\rho = 0.8595$**, **$\text{MAE} = 12.90$** (vs. uncalibrated baseline head `72.37–72.47`, $\rho = 0.0631$, $\text{MAE} = 25.35$); band group means monotonic (`29.32 → 47.35 → 56.61 → 66.73`).
  - **End-to-end worksheet re-capture (`N = 52`):** **$\rho = +0.2931$ ($p = 0.0349$)**; **`88.5%`** within one rubric band of teacher ratings.
- **Verified methodological caveats:**
  1. **Crop-level split overlap:** `stage2_calibrate.py` shuffles at crop level (`seed=42`), so all `13` students and `38` validation submissions also appear in training (static crop $\rho = 0.8595$ is an in-sample check, not held-out student generalization).
  2. **Resize interpolation difference:** `stage2_calibrate.py` resizes via OpenCV default `INTER_LINEAR` ($\rho = 0.9001$, $\text{MAE} = 12.41$), whereas production `backend/app/ml/inference.py` uses `INTER_AREA` ($\rho = 0.8595$, $\text{MAE} = 12.90$, ~`2.40` pt average shift).

### 6.4 Output — Already a Calibrated Score
Unlike the four OpenCV criteria, this head's output is **not** a raw pre-calibration measurement. Stage 2's head is trained directly against teacher rubric anchors (**12.5 / 37.5 / 62.5 / 87.5**) with MSE loss so its output already lives on the calibrated 0–100 scale.

**Output clamping:** raw head output is clamped to `[0, 100]` (`§8`).

### 6.5 Integration with `ScoreProvider`
`CV_PIPELINE.md`'s schema adds `letter_formation_score` per word and `letter_formation: { mean, std }` to `aggregate` (full schema in `§12`). For letter formation, `CalibratedScoreProvider` applies an **identity passthrough** (falling back to `65.0` only if unavailable).

### 6.6 Explainable AI (XAI) via Grad-CAM Defect Saliency *(Superseded)*

> ⚠️ **Status: Superseded by Stroke Tracing (`CV_PIPELINE.md` §10)**  
> Grad-CAM heatmap/polygon extraction was originally prototyped to explain letter formation defects. In production, the frontend diagnostic overlay renders vector stroke skeleton tracing and CTC-assisted letter zoning (`app/cv/tracing.py`) exclusively. Backend `_run_real_inference` still computes `_compute_gradcam_saliency` automatically whenever a word's clamped score is `< 75.0` (stub mode `< 65.0`) and attaches `saliency_polygons` on `WordFormationScore`.

1. **Target Feature Map:** The final convolutional layer of MobileNetV2 (`Conv_1` / `out_relu`, shape $3 \times 3 \times 1280$).
2. **Defect Gradient:** Gradients of the negative score `loss = -score` are extracted and spatially pooled into neuron weights $\alpha_k = \text{GAP}(\partial(-y)/\partial A^k)$.
3. **Activation Mask:** $L_{\text{defect}} = \text{ReLU}\left(\sum_k \alpha_k A^k\right)$, isolating the stroke regions driving the score downward.
4. **Vector Polygon Approximation:** Upsampled, smoothed, thresholded, and simplified via `cv2.approxPolyDP` into canvas-space `saliency_polygons`.

---


## 7. Training Operations

**Where training runs:** entirely offline, outside the Railway production container. Railway serves the finished artifact; it does not train it — mirrors how PRD §5 already frames calibration analysis as offline work.
- **Stage 1:** Google Colab's free GPU tier recommended — fine-tuning on 34K+ images benefits significantly from GPU access a Railway container doesn't have.
- **Stage 2:** light enough to run on CPU, even locally.

**Export:** the **combined final inference model** — frozen Stage 1 backbone + trained Stage 2 head — exported as a **single artifact**, not two files the FastAPI service has to stitch together at runtime. Format: plain Keras `.keras` (or TF SavedModel), matching PRD §10's TensorFlow/Keras stack.

**TFLite — deliberately deferred.** A legitimate CPU-inference speedup, but extra conversion-pipeline complexity to debug under a tight deadline, for a speed gain not yet confirmed necessary. Reasonable escape hatch if §8's performance budget turns out too optimistic once real numbers come in — not built preemptively against a hypothetical problem.

---

## 8. Deployed Inference

Exported `.keras` artifacts are downloaded from private Supabase Storage (`MODEL_STORAGE_BUCKET`) at FastAPI startup, cached atomically on disk via `backend/app/ml/cache.py` (`backend/.cache/models/`), and kept resident in memory for the single Uvicorn worker.

**Failure handling & Stub mode:**
- **Stub fallback:** When `ENVIRONMENT=test` or `MODEL_ARTIFACT_PATH` is empty/unset, `app.ml.model` activates deterministic stub mode across environments.
- **Configured artifact load failure:** When `MODEL_ARTIFACT_PATH` is configured, a failed download or load crashes startup loudly (`AGENTS.md` §6 Rule 13).
- **Runtime inference guards:** `_run_real_inference` raises `ModelInferenceError` on non-finite (`NaN`/`Inf`) predictions and clamps valid outputs to `[0, 100]`; `CalibratedScoreProvider` falls back to `65.0` if letter formation is unavailable.

---

## 9. HTR Model — Transcription & CTC Letter Zoning

A second model artifact alongside the scoring CNN (`simplehtr_iam.keras`, trained via `training/train_htr.ipynb`) provides word transcription, casing annotations, optional Pass C reconciliation tie-breaking, and **CTC Viterbi forced-alignment letter zoning** (`ctc_forced_align`). Full rationale in **ADR 0003**.

### 9.1 Architecture
SimpleHTR CTC sequence model trained on IAM Words. Input: `(128, 32, 1)` width-first grayscale tensor (recording `effective_width_ratio`). Output: character probability sequence (`predict_word_with_probs`) over 79 classes (78 printable + `[UNK]`) supporting greedy decoding and `ctc_forced_align()`.

### 9.2 Deployment
Downloaded from Supabase Storage with atomic local disk caching (`backend/app/ml/cache.py`) and loaded with `compile=False` as a module-level singleton (`backend/app/ml/htr.py`). If `HTR_MODEL_ARTIFACT_PATH` is empty or fails to load, it falls back gracefully to stub mode without crashing the container.

### 9.3 Integration Point
`cv/pipeline.py` never imports `app.ml.htr` directly. Instead, `backend/app/api/submissions.py` passes an optional `transcribe_fn` callback into Pass C word reconciliation (`CV_PIPELINE.md` §5.2c) and invokes `predict_word_with_probs()` + `verify_target_text()` + `ctc_forced_align()` **after** `run_cv_pipeline()`. Production `submissions.py` runs HTR in **non-rejecting annotation mode** (recording `detected_text`, `transcription_similarity`, `casing_note`, and `letter_zones` without raising `TARGET_TEXT_MISMATCH`).

---

## 10. Module Structure

```
backend/app/ml/
├── __init__.py       # model loading exports
├── cache.py          # atomic local disk cache (backend/.cache/models/)
├── model.py          # loads the scoring .keras artifact once at startup
├── inference.py      # run_letter_formation_inference(word_crops) → scores + saliency_polygons
├── htr.py            # SimpleHTR loader, preprocessing, CTC decode, ctc_forced_align, verify_target_text
├── models.py         # WordFormationScore & LetterFormationResult dataclasses
└── exceptions.py     # ModelInferenceError

training/             # repo root, NOT under backend/app — never deployed
├── convert_ccc.py                      # CCC .chr -> .npy conversion
├── stage1_finetune.ipynb               # Initial Stage 1 Colab notebook
├── stage1_finetune_v2.ipynb            # Corrected Stage 1 v2 (full shuffle)
├── stage1_bn_comparison.ipynb          # Exp 4: frozen_bn vs adaptive_bn
├── stage1_translation_comparison.ipynb # Exp 5: translation_5pct vs no_translation (winning run)
├── evaluate_stage1.py                  # Stage 1 test metrics & confusion matrix
├── stage2_calibrate.py                 # Stage 2 regression head training (--baseline / --paired-data-path)
├── export_model.py                     # Combines backbone + head into writewise-model.keras
├── upload_model.py                     # Uploads .keras artifacts to Supabase Storage + local cache
├── train_htr.ipynb                     # SimpleHTR training on IAM Words
└── tests/                              # 3 notebook regression suites (25 tests)
```

---

## 11. Testing Strategy

See **`TESTING.md` §4.2** — Stage 2 plumbing tests and `ENVIRONMENT=test` stubbing (`backend/tests/ml/`), plus `training/tests/` for notebook regression checks.

---

## 12. Output Schema (extends `CV_PIPELINE.md` §8)

`ml/inference.py` adds per-word `letter_formation_score` and `saliency_polygons` plus `aggregate.letter_formation: { mean, std }` onto `measurement.raw_output` (alongside HTR's `detected_text`, `transcription_similarity`, `casing_mismatches`, `transcription`, `alignment_status`, `casing_note`, and `letter_zones` — see `CV_PIPELINE.md` §8).

---

## 13. Known Risks & Open Items

- **Weak-labeling limitation (§6.2):** Per-word letter-formation scores inherit submission-level teacher labels during Stage 2 training; submission-level averages are the calibrated quantity.
- **Stage 1 accuracy vs. PRD benchmark (§5):** MobileNetV2 achieved `79.96%` untouched 52-class CCC test accuracy (`86.11%` clean val acc), below the aspirational `90%` PRD target; documented transparently in defense results (`section-4.md`).
- **Stage 2 crop-level split & resize parity (§6.3):** Future retraining runs should adopt student-grouped splits and align `stage2_calibrate.py` resizing to `cv2.INTER_AREA` to match `backend/app/ml/inference.py`.
- **Stage 2 accuracy gate (§11):** Offline Spearman's Rho validation against pilot teacher ratings is complete (`CALIBRATION_SCORING_GUIDE.md` §7); future model updates should repeat offline correlation verification before promoting a new `.keras` artifact.
