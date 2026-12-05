# Results and Discussions — Section 4 Flow

**Title:** *CNN Model Performance for Letter Formation Analysis*  
**Aligned Objective:** Objective 4 — *To evaluate the performance of the pretrained CNN model for letter formation analysis using Accuracy, Precision, Recall, and F1-Score.* ([objectives-of-the-study.md](../objectives-of-the-study.md))

---

## Paragraph-by-Paragraph Flow

### Paragraph 1 — Dataset, Backbone Architecture & Two-Phase Fine-Tuning *(Results)*
- Re-anchor to Objective 4: explain that WriteWise uses a two-stage CNN pipeline ([ML_PIPELINE.md](../../ML_PIPELINE.md)), where **Stage 1** fine-tunes an ImageNet-pretrained **MobileNetV2** backbone on the **CCC/C-Cube** cursive character dataset (`57,293` characters across `52` uppercase and lowercase classes) so the convolutional layers learn cursive stroke, loop, and join representations.
- State the predefined benchmark split: `38,160` characters for training/validation (~90% train / ~10% validation) and **19,133 untouched test characters**, converted from `.chr` bitmaps, padded to square, and resized to `96×96`.
- Summarize the two-phase training regimen: **Phase A** (frozen MobileNetV2 base, training only the classification head with Adam `1e-3`) followed by **Phase B** (unfreezing upper convolutional layers at `~1e-5` with constrained ±10–15° rotation augmentation and early stopping on validation loss).
- **Attach:** **Figure 4.1** (*Stage 1 Training and Validation Loss/Accuracy Curves*, from [training_curves.png](../../../training/results/stage1_evaluation/training_curves.png)).

### Paragraph 2 — Held-Out Test Performance (Accuracy, Precision, Recall, F1-Score) *(Results)*
- Report the quantitative evaluation on the `19,133`-character test split from [summary.json](../../../training/results/stage1_app_backbone_evaluation/summary.json) and [classification_report.txt](../../../training/results/stage1_app_backbone_evaluation/classification_report.txt):
  - **Overall Accuracy:** `79.96%` (against the `90.0%` PRD target).
  - **Macro Average:** Precision `71.87%`, Recall `70.27%`, F1-Score `70.34%`.
  - **Weighted Average:** Precision `81%`, Recall `80%`, F1-Score `80%`.
- Highlight key per-class patterns from the classification report and confusion matrix: strong performance on well-represented lowercase letters (e.g., `t` F1 = `0.88`, `y` F1 = `0.87`, `n` F1 = `0.85`, `r` F1 = `0.83`), contrasted against near-zero recall on ultra-rare classes in the test set (e.g., `p` with `n=4`, `z` with `n=9`, `j` with `n=12`).
- **Attach:** **Table 4.1** (*Stage 1 MobileNetV2 Test Performance Summary: Accuracy, Macro & Weighted Precision, Recall, F1-Score*) and **Figure 4.2** (*52-Class Confusion Matrix*, from [confusion_matrix.png](../../../training/results/stage1_app_backbone_evaluation/confusion_matrix.png)).

### Paragraph 3 — Discussion: Interpreting the 79.96% Result & Architectural Role *(Discussion)*
- **Why accuracy is 79.96% instead of 90%:**
  1. **Severe class imbalance in CCC/C-Cube:** Several classes have fewer than 15 test samples (`p`, `z`, `j`, `q`), pulling down macro-averaged Precision/Recall/F1 (`~0.70–0.72`) even though weighted F1 reaches `0.80`.
  2. **52-class isolated-character ambiguity:** Evaluating isolated cursive characters without surrounding word context creates inherent confusion between visually similar uppercase/lowercase pairs (e.g., *C/c*, *O/o*, *S/s*, *W/w*, *Z/z*) and cursive lookalikes (*a/o*, *e/l*, *u/v*).
- **Why Stage 1 still succeeds for WriteWise's letter-formation goal:** Clarify that Stage 1 is **not** deployed as a character-recognition OCR classifier—it exists to train a cursive-aware feature extractor. Its frozen convolutional backbone feeds Stage 2's regression head (`writewise-model.keras`), which maps word-crop embeddings directly to the 0–100 letter-formation score.
- **Future improvements:** Suggest class-weighted/focal loss, oversampling minority classes, or case-merged evaluation as straightforward ways to push Stage 1 classification accuracy higher.

---

## Attachments Checklist

| Label | Type | What It Shows | Source in Repo |
|---|---|---|---|
| **Figure 4.1** | Training Curves | Training vs. validation accuracy and loss across epochs | [training_curves.png](../../../training/results/stage1_evaluation/training_curves.png) |
| **Table 4.1** | Metrics Table | Overall Accuracy (`79.96%`), Macro & Weighted Precision, Recall, F1-Score on `N = 19,133` | [summary.json](../../../training/results/stage1_app_backbone_evaluation/summary.json) & [classification_report.txt](../../../training/results/stage1_app_backbone_evaluation/classification_report.txt) |
| **Figure 4.2** | Confusion Matrix | 52-class confusion matrix on the untouched CCC/C-Cube test split | [confusion_matrix.png](../../../training/results/stage1_app_backbone_evaluation/confusion_matrix.png) |
