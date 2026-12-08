# Results and Discussions — Section 4 Flow

**Title:** *CNN Model Performance for Letter Formation Analysis*  
**Aligned Objective:** Objective 4 — *To evaluate the performance of the pretrained CNN model for letter formation analysis using Accuracy, Precision, Recall, and F1-Score.* ([objectives-of-the-study.md](../objectives-of-the-study.md))

---

## Paragraph-by-Paragraph Flow

### Paragraph 1 — Dataset, Backbone Architecture & Controlled Fine-Tuning Selection *(Results)*
- Re-anchor to Objective 4: explain WriteWise's two-stage CNN pipeline ([ML_PIPELINE.md](../../ML_PIPELINE.md)), where **Stage 1** fine-tunes an ImageNet-pretrained **MobileNetV2** backbone (`2,324,596` total parameters with a 52-class classification head) on the **CCC/C-Cube** cursive character benchmark (`57,293` isolated cursive characters across `52` case-sensitive classes `A–Z` and `a–z`) to learn cursive stroke, loop, ascender/descender, and join representations prior to Stage 2 score calibration.
- State the predefined benchmark split and preprocessing: `38,160`-character training pool partitioned into `34,344` training (`90.0%`) and `3,816` validation (`10.0%`) samples, with the official **`19,133`-character test set** kept completely untouched; bitmaps converted to grayscale, square-padded on white, and resized to `96 × 96` (3-channel).
- Summarize the two-phase training regimen and validation-only configuration selection:
  - **Phase A:** Frozen MobileNetV2 base, head trained with Adam (`1e-3`), reaching validation loss `1.3836`.
  - **Phase B:** Upper ~30% unfrozen (`1e-5`, up to 50 epochs, `±15°` rotation and `±10%` zoom). Two controlled comparisons on the `3,816`-sample validation split (without peeking at the test set):
    1. **BN Policy:** `adaptive_bn` outperformed `frozen_bn` (clean val loss `0.4967` vs. `0.5683`; val acc `84.72%` vs. `83.36%`; macro F1 `74.55%` vs. `73.97%`).
    2. **Random Translation:** Removing `±5%` translation (`no_translation`) further improved performance (val loss `0.4623` vs. `0.4992`; val acc `86.11%` vs. `84.49%`; macro F1 `79.00%` vs. `74.05%`) after an input audit of `1,000` training images found all characters touched a canvas edge and `21.6%` lost >5% ink under a worst-case ±5% shift.
- **Attach:** **Table 4.1** (*Comparison of Stage 1 Training Configurations*).

### Paragraph 2 — Fine-Tuning Convergence & Best Checkpoint *(Results)*
- Report convergence of the selected `adaptive_bn` + `no_translation` configuration across 50 epochs without early-stopping degradation:
  - Training accuracy rose from `52.99%` (Epoch 1) to `96.66%` (Epoch 48); validation accuracy rose from `57.47%` to `86.11%` at minimum validation loss `0.4623` (best checkpoint saved).
  - On clean post-training evaluation without augmentation: `93.62%` training accuracy and `86.11%` validation accuracy (`79.00%` macro F1).
- **Attach:** **Figure 4.1** (*Stage 1 MobileNetV2 Fine-Tuning Training and Validation Accuracy and Loss Curves Across 50 Epochs (Best Checkpoint at Epoch 48)*).

### Paragraph 3 — Held-Out Test Performance (Accuracy, Precision, Recall, F1-Score) *(Results)*
- Report quantitative evaluation on the untouched `19,133`-character CCC test set ([summary.json](../../../training/results/stage1_app_backbone_evaluation/summary.json), [classification_report.txt](../../../training/results/stage1_app_backbone_evaluation/classification_report.txt)):
  - **Overall Accuracy:** `79.96%` (`15,298 / 19,133`, falling short of the `90.0%` benchmark).
  - **Macro Average (52 classes, unweighted):** Precision `71.87%`, Recall `70.27%`, F1-Score `70.34%`.
  - **Weighted Average (support-weighted):** Precision `80.65%`, Recall `79.96%`, F1-Score `79.78%`.
- Highlight per-class patterns from the classification report and 52-class confusion matrix:
  - High-performing distinctive letters: uppercase `B` (`0.94`), `T` (`0.93`), `S` (`0.92`) and common lowercase `t` (`0.88`), `y` (`0.87`), `a` (`0.86`), `n` (`0.85`).
  - Concentrated error sources: ultra-rare lowercase classes (`p` `n = 4`, `z` `n = 9`, `j` `n = 12`, scoring `0.00` F1) and visually similar isolated characters when scaled to `96 × 96` without word context (`o → O` `44.9%`, `x → X` `72.6%`, `W → w` `45.2%`, `C ↔ c` `~27%`, and loop lookalikes `l → e` `17.6%`, `l → i` `8.1%`).
- **Attach:** **Table 4.2** (*Summary of Stage 1 Classification Report*) and **Figure 4.2** (*52-Class Confusion Matrix on the Untouched CCC/C-Cube Test Set*).

### Paragraph 4 — Discussion: Interpreting the 79.96% Result, Stage 2 Bridge & Future Work *(Discussion)*
- **Why accuracy is 79.96% instead of 90.0%:**
  1. **Severe class imbalance in CCC/C-Cube:** Ultra-rare letters (`p, z, j, q` with only `4–12` test characters each) pull unweighted macro F1 (`70.34%`) nearly ten points below weighted F1 (`79.78%`).
  2. **Isolated-character ambiguity:** Padding and resizing isolated characters independently to `96 × 96` removes word context and relative size cues, causing confusion among case pairs (`O/o`, `C/c`, `M/m`, `X/x`, `K/k`, `W/w`) and cursive lookalikes (`l/e`, `l/i`, `i/r`, `a/o`, `n/m`).
- **Why Stage 1 still succeeds for WriteWise's letter-formation goal:** Clarify that Stage 1 is **not** deployed as an OCR text reader; its 52-letter classifier is removed and the frozen Stage 1 backbone feeds the **Stage 2 regression head** that scores whole `96 × 96` word crops from 0 to 100—demonstrating strong in-sample alignment on the static calibration word crops ($\rho = 0.8595$, $\text{MAE} = 12.90$) and a statistically significant positive correlation under full end-to-end worksheet re-capture ($\rho = 0.2931$, $p = 0.0349$; Section 3).
- **Future improvements to push Stage 1 above 90%:** (1) class-weighted loss or oversampling for rare letters (`p, z, j, q`); (2) merging visually identical uppercase and lowercase pairs into 26 classes when size cues are absent; and (3) preserving relative line-height proportions instead of resizing every character independently to `96 × 96`.

---

## Attachments Checklist

| Label | Type | What It Shows | Source in Repo |
|---|---|---|---|
| **Table 4.1** | Ablation Table | Controlled Phase B validation comparisons (`frozen_bn` vs. `adaptive_bn`; `±5% translation` vs. `no_translation`) | Stage 1 validation comparison runs (`stage1_bn_comparison.ipynb` & `stage1_translation_comparison.ipynb`) |
| **Figure 4.1** | Training Curves | Phase B training vs. validation accuracy and loss across 50 epochs (Best Checkpoint: Epoch 48, `86.11%` val acc, `0.4623` val loss) | [training_curves.png](../../../training/results/stage1_app_backbone_evaluation/training_curves.png) |
| **Table 4.2** | Metrics Table | Overall Accuracy (`79.96%`), Macro & Weighted Precision, Recall, F1-Score, and class-group breakdown on `N = 19,133` | [summary.json](../../../training/results/stage1_app_backbone_evaluation/summary.json) & [classification_report.txt](../../../training/results/stage1_app_backbone_evaluation/classification_report.txt) |
| **Figure 4.2** | Confusion Matrix | 52-class confusion matrix on the untouched CCC/C-Cube test set (`80.0%` rounded test acc) | [confusion_matrix.png](../../../training/results/stage1_app_backbone_evaluation/confusion_matrix.png) |
