# WriteWise — ML Training Workflow

Offline training scripts for the CNN letter-formation model.
See [ML_PIPELINE.md](../docs/ML_PIPELINE.md) for full architecture details.

**These scripts are never deployed** — only the exported `.keras` artifact
(uploaded to Supabase Storage) is used by the production backend.

## Prerequisites

- Python 3.13+ with TensorFlow/Keras, `opencv-python-headless`, and `numpy` installed
- CCC (Cursive Character Challenge) dataset downloaded to `data/raw/`
- Google Colab account (for Stage 1 / HTR GPU training)
- `scikit-learn`, `matplotlib` (for evaluation — `pip install scikit-learn matplotlib`)

## Directory Structure

```
training/
├── convert_ccc.py                      # Step 1: CCC format conversion
├── stage1_finetune.ipynb               # Step 2: Initial MobileNetV2 fine-tuning on CCC (Colab)
├── stage1_finetune_v2.ipynb            # Corrected retraining v2 (full shuffle)
├── stage1_bn_comparison.ipynb          # Exp 4: Matched Phase B BN ablation (frozen_bn vs adaptive_bn)
├── stage1_translation_comparison.ipynb # Exp 5: Matched translation ablation (winning run: no_translation)
├── evaluate_stage1.py                  # Step 3: Stage 1 evaluation metrics
├── stage2_calibrate.py                 # Step 4: Regression head training on paired crops
├── export_model.py                     # Step 5: Combine into deployable .keras artifact
├── upload_model.py                     # Step 6: Upload .keras artifact to Supabase Storage + local cache
├── train_htr.ipynb                     # HTR: Fine-tune SimpleHTR on IAM Words (Colab)
├── tests/                              # 3 notebook regression suites (25 tests)
├── checkpoints/                        # Gitignored — local Stage 1 & Stage 2 checkpoints
├── artifacts/                          # Gitignored — exported writewise-model*.keras artifacts
├── data/                               # Gitignored — dataset files (raw/ and processed/)
└── results/                            # Gitignored — evaluation outputs (stage1_app_backbone_evaluation/)
```

## Workflow

### Stage 1 *(Completed — 5 Controlled Runs)*

*(Run script commands from `training/` unless noted as repository root.)*

1. **Download CCC** from [Idiap](https://www.idiap.ch/en/dataset/ccc) into `training/data/raw/`
2. **Convert dataset:** `python convert_ccc.py` — produces `training/data/processed/` (`34,344` train / `3,816` val / `19,133` test)
3. **Upload to Drive** — copy `data/processed/` to your Google Drive
4. **Train in Colab** — run `stage1_finetune.ipynb` (or the ablation notebooks below) on a GPU runtime
5. **Download checkpoint** — save `stage1_best.keras` to `training/checkpoints/`
6. **Evaluate:** `python evaluate_stage1.py --checkpoint checkpoints/stage1_best.keras` — outputs `results/stage1_app_backbone_evaluation/summary.json`
7. **Target vs. Verified Result:** PRD benchmark was `>= 90%`; the winning Stage 1 model (`no_translation` + `adaptive_bn`, Epoch 48) achieved **`86.11%`** clean validation accuracy and **`79.96%`** untouched test accuracy (`70.34%` macro F1, `79.78%` weighted F1).

### Stage 1 corrected retraining (v2)

Use `stage1_finetune_v2.ipynb` in a fresh Colab T4 GPU runtime. Reuse the existing
processed CCC data and train both phases from ImageNet weights. V2 fixes geometric
augmentation border fill, shares a canonical 52-class label mapping, freezes
BatchNormalization during fine-tuning, and selects the best validation-loss
checkpoint across both phases. Class counts and training logs are saved for analysis;
class balancing remains off for this corrected baseline.

For the third run, v2 fully shuffles the training split before normalization, replacing
the 2,000-sample buffer. This is the only training-policy change from the second run
(66.23% test accuracy / 57.97% macro F1; the original reached 76.10% / 66.33%). Keep
the same processed data, split, seed, architecture, augmentation, learning rates and
frozen BatchNormalization. Start both phases from ImageNet weights in a fresh runtime.
The run configuration records `experiment: run3_full_shuffle`, the full shuffle-buffer
size and reshuffling policy. The raw shuffle payload is about 302 MiB for 34,344 images.

Each run writes to `checkpoints/stage1_v2/<run-id>/` in Drive, including
`stage1_best.keras`, `run_config.json`, phase histories, and training curves.
Run Sections 1–7.1 with `RUN_FINAL_TEST = False`. Section 7.1 reloads the selected saved
checkpoint and evaluates clean training and validation images without augmentation or
shuffling. It saves `diagnostics/validation_summary.json`, classification reports, and
confusion matrices (CSV/PNG) for both splits. The summary includes the clean accuracy
gap and lists absent classes; macro metrics always include all 52 canonical classes,
so classes absent from validation contribute zero.

The original notebook and previous checkpoints are preserved. Compare the validation
loss, accuracy, macro F1 and per-class reports on the unchanged split before selecting
the configuration. Set `RUN_FINAL_TEST = True` in a new cell and run Section 8 once;
its reports go to that run's `evaluation/` folder. Do not rerun setup to enable it,
because setup creates a new run directory. Improvements and the >=90% target must be
measured after retraining. Stage 2 still requires separate validation against teacher scores.

Notebook regression checks, from the repository root:

```powershell
& backend/.venv/Scripts/python.exe -m pytest training/tests/test_stage1_notebook.py -q --basetemp training/results/notebook_test_tmp
```

### Stage 1 matched BatchNormalization comparison (fourth experiment)

Run three reached 75.35% test accuracy / 65.16% macro F1. To test whether the BN
policy contributes to the remaining errors, use `stage1_bn_comparison.ipynb` in a
fresh Colab T4 runtime. Run Sections 1–7, then stop before Section 8.

The notebook defaults to run three's folder, `20261018T074232Z-e42906`; change
`SOURCE_RUN_DIR` in Section 1 if its Drive location differs. It requires that folder's
`stage1_phase_a_best.keras` and `run_config.json`, plus the same processed CCC data.
It reuses the saved Phase A weights and runs **two Phase B branches**:

- `frozen_bn`: all BatchNormalization layers frozen, matching v2's policy.
- `adaptive_bn`: BN in the upper ~30% of the backbone can update, matching v1's policy.

Both branches start from identical weights with fresh optimizers, the same full
shuffle, and matching explicit augmentation seeds. Augmentation runs serially to
preserve random-draw order. The frozen branch is a fresh control for this experiment;
its Phase B random sequence restarts, so it need not reproduce run three exactly.
Lower backbone layers stay frozen; the learning rate, augmentation strengths,
architecture, split, class mapping and class-weighting policy stay fixed.
Each branch keeps Phase A if its fine-tuning does not improve validation loss.

Outputs go to `checkpoints/stage1_bn_comparison/<run-id>/`, with separate branch
checkpoints, configurations, histories and clean diagnostics. Share the root
`comparison_summary.json` and both `diagnostics/val_classification_report.txt` files.
The recommendation uses validation loss first, then macro F1 and accuracy; exact
ties prefer frozen BN. The comparison does not guarantee the 90% target.

Only after selecting the policy on validation, set `FINAL_VARIANT` to `"frozen_bn"`
or `"adaptive_bn"` and `RUN_FINAL_TEST = True` in a new cell, then run Section 8 once.
Do not compare both test results to choose the policy. Retain the earlier runs and
their test-evaluation history when reporting results.

Run all three notebook regression suites (`test_stage1_notebook.py`, `test_bn_comparison_notebook.py`, `test_translation_comparison_notebook.py`) from the repository root:

```powershell
& backend/.venv/Scripts/python.exe -m pytest training/tests -q --basetemp training/results/notebook_comparison_test_tmp
```

### Stage 1 matched translation comparison (fifth experiment)

The adaptive-BN model reached 79.14% test accuracy / 69.78% macro F1. Preserve that
checkpoint. An input audit on 1,000 training images found that all touched a canvas
edge; under a maximum allowed shift toward the bottom-right, 21.6% lost more than
5% of their ink. This stress probe does not measure average random augmentation
damage or establish that removing translation improves recognition.

Use `stage1_translation_comparison.ipynb` in a fresh Colab T4 runtime. Run Sections
1–7, then stop before Section 8. It reuses the same run-three Phase A checkpoint and
metadata as the BN comparison (`SOURCE_RUN_DIR` defaults to `20261018T074232Z-e42906`),
with the existing processed dataset. It runs **two matched Phase B branches**:

- `translation_5pct`: the current ±5% translation along each axis.
- `no_translation`: translation factor zero, while rotation and zoom remain active.

Both branches use adaptive BN in the upper ~30% of the backbone, identical starting
weights, fresh optimizers and matching shuffle/augmentation seeds. The zero-factor
translation layer stays in the pipeline to preserve the other random generators.
All other training settings and clean validation preprocessing remain unchanged.
The fresh control need not exactly reproduce run four on different hardware.

Results go to `checkpoints/stage1_translation_comparison/<run-id>/` with separate
branch checkpoints and diagnostics. Share the root `comparison_summary.json` and
both branches' `diagnostics/val_classification_report.txt` files. Selection uses
validation loss, then macro F1 and accuracy; exact ties keep the current translation.
Compare the winner with the saved adaptive-BN run on validation before testing it.
The earlier 79.14% test score is historical and is not used for candidate selection.

**Completed Result (Experiment 5):** `no_translation` + `adaptive_bn` won on clean validation (`val_loss 0.4623` vs `0.4992`, `val_acc 86.11%` vs `84.49%`, `macro F1 79.00%` vs `74.05%`, best checkpoint Epoch 48). Final evaluation on the untouched `19,133`-character CCC test set (`training/results/stage1_app_backbone_evaluation/summary.json`) achieved **`79.96%` overall accuracy** (`15,298 / 19,133`), **`71.87%` macro precision / `70.27%` macro recall / `70.34%` macro F1**, and **`80.65%` weighted precision / `79.96%` weighted recall / `79.78%` weighted F1**.

### HTR Model (Target Text Verification)

Separate from the scoring CNN pipeline above — this trains the SimpleHTR model used to verify that uploaded handwriting matches the activity's target text (see ADR 0003).

1. **Open** `train_htr.ipynb` in Google Colab, connect to GPU runtime
2. **Train** — the notebook handles IAM Words dataset loading, preprocessing, and CTC model training
3. **Download** the resulting `.keras` artifact (e.g., `simplehtr_iam.keras`)
4. **Upload to Supabase Storage** — upload to the `model-artifacts` bucket:
   ```bash
   # Via upload script (syncs to Supabase and local cache):
   uv run --directory backend python ../training/upload_model.py simplehtr_iam.keras --dest-name simplehtr_iam.keras
   ```
   *(Or drag & drop via Supabase Web Dashboard -> Storage -> `model-artifacts`)*
5. **Set env var** — set `HTR_MODEL_ARTIFACT_PATH=simplehtr_iam.keras` in the backend `.env` / Railway dashboard

### Stage 2 *(Completed — Calibrated & Deployed)*

Stage 2 has been trained on `611` exported pilot word crops (`52` worksheets), exported to `training/artifacts/writewise-model.keras` (`2.34M` params), uploaded to Supabase Storage, and verified (`research/output/model_verification/verification_report.md`):
- **Static calibration crops (in-sample, `INTER_AREA`):** $\rho = 0.8595$, $\text{MAE} = 12.90$.
- **End-to-end re-capture (`N = 52`):** $\rho = +0.2931$ ($p = 0.0349$), `88.5%` within one rubric band.
- **Known caveats for future retraining:** `stage2_calibrate.py` currently uses crop-level 90/10 splitting (`seed=42`, so all `13` students appear in both train and val) and OpenCV default `INTER_LINEAR` resizing vs. production `backend/app/ml/inference.py` (`INTER_AREA`, ~`2.40` pt average shift); `--dropout` defaults to `0.0`.

**Re-running Baseline Export (from `training/`):**
```bash
python export_model.py \
    --stage1-checkpoint checkpoints/stage1_best.keras \
    --baseline \
    --output-path artifacts/writewise-model.keras
```

**Re-running Calibrated Export:**
1. *(From repo root)* Export paired data and run correlation analysis:
   ```bash
   uv run --project backend python research/export_dataset.py --output-dir research/output
   uv run --project backend python research/analyze_correlations.py --input research/output/paired_measurements.csv --output-dir research/output
   ```
2. *(From `training/`)* Train regression head & export combined artifact:
   ```bash
   python stage2_calibrate.py \
       --paired-data-path ../research/output/paired_crops.csv \
       --stage1-checkpoint checkpoints/stage1_best.keras \
       --output-path checkpoints/stage2_calibrated.keras
   python export_model.py \
       --model-path checkpoints/stage2_calibrated.keras \
       --output-path artifacts/writewise-model.keras
   ```
3. *(From repo root)* Upload artifact to Supabase Storage & sync local cache:
   ```bash
   uv run --directory backend python ../training/upload_model.py training/artifacts/writewise-model.keras --dest-name writewise-model.keras
   ```
4. Ensure `MODEL_ARTIFACT_PATH=writewise-model.keras` in `backend/.env` / Railway and restart the backend.

### Phase 3 returned samples

Stage 2 reads the lifecycle flags written by `research/export_dataset.py` to `paired_crops.csv`. It excludes wrong worksheet, blurry/cropped and wrong target text returns by default, while preserving legacy CSV compatibility and other retained scored attempts. `--include-invalid-returns` explicitly opts into those invalid-return samples for offline experiments. This changes input filtering only; it does not retrain, publish or replace a model automatically. Return notes and gradebook points are never training targets.
