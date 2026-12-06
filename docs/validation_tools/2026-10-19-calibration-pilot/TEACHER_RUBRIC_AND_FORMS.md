# Draft Analytic Rubric and Study Forms

Use with [PROTOCOL.md](PROTOCOL.md). Status: proposed rubric for two-teacher content review, practice, and revision before formal scoring. No completed expert review or empirical validation is implied.

Print separate independent scoring forms for T1 and T2. Store filled forms, actual images, and analytical records in controlled study storage, not in Git. The blanks here are intentional response fields.

## 1. How to apply the rubric

- Rate the visible handwriting, criterion by criterion, using the same expectations across available grades. Do not infer a score from the child's age, identity, language understanding, or previous work.
- Use one band per criterion: 1 Needs Improvement, 2 Developing, 3 Satisfactory, 4 Excellent. Choose the descriptor that best represents the page. “Occasional” and “frequent” are qualitative draft terms for teachers to clarify with approved examples; no empirical frequency thresholds have yet been established.
- Consider the whole page. A single weak word does not automatically determine every criterion. Formation, size, spacing, slant, and baseline can receive different bands.
- Accept legitimate cursive variants, necessary pen lifts for dots/crossbars and permitted joins, ordinary left-handed writing, and expected ascender/descender extensions. Agree on relevant school conventions during review and record them before use.
- Judge size using comparable letter bodies and appropriate tall/descending proportions. Judge baseline using the bodies/resting parts of letters, not the tips of legitimate descenders. Avoid counting the same feature as an automatic defect in every criterion.
- Use `U` if the image or amount of writing does not support a defensible criterion rating. Explain why. Readable weak handwriting can receive band 1; poor visibility or insufficient evidence must not automatically receive band 1.
- Record original ratings before any discussion. Assess original teacher agreement before adjudication. Pixel cutoffs, numeric slant targets, app badges, and CNN predictions are not grading instructions.

## 2. Analytic rubric (expert-validated 5×4 matrix)

| Criterion | 1 - Needs Improvement (< 25%) | 2 - Developing (25% – 49%) | 3 - Satisfactory (50% – 74%) | 4 - Excellent (75% – 100%) |
| --- | --- | --- | --- | --- |
| Letter Formation | Shapes or joins are frequently unclear, incomplete, or distorted, making words hard to read. | Forms are mostly recognizable, but repeated shape, closure, or join issues reduce clarity. | Shapes and joins are mostly clear, with minor defects that do not obscure words. | Forms and joins are consistently clear, controlled, and precise with minimal defects. |
| Size Consistency | Letter heights vary greatly, making proportions difficult to distinguish. | Inconsistencies in height and proportions are visible, but height groups are identifiable. | Letter heights and proportions are mostly consistent, with minor deviations. | Body heights and proportions remain consistently accurate across the page. |
| Spacing | Frequent crowding or large gaps obscure word boundaries and disrupt flow. | Word boundaries are identifiable, but uneven spacing or crowding interrupts flow. | Spacing between words and letters is mostly regular, with occasional uneven gaps. | Word boundaries and spacing remain consistently clear and regular throughout. |
| Slant Uniformity | Strokes change direction frequently, resulting in conflicting orientations. | A general slant is visible, but shifting stroke directions disrupt parallelism. | Strokes mostly share a coherent inclination, with minor local variations. | Strokes maintain a uniform slant and parallel orientation across all lines. |
| Baseline Alignment | Letters repeatedly float, sink, or drift substantially from the baseline. | Noticeable baseline drift occurs, though text generally follows the line. | Letters rest mostly on the baseline, with only minor local deviations. | Letters consistently maintain a stable relationship to the baseline throughout. |

Draft convention for slant: assess coherent inclination/parallelism, with the teachers documenting acceptable cursive orientations before use. A separate preference for an exact angle is not silently part of these bands. The current scoring implementation's mean-angle target does not by itself measure this construct; see SOFTWARE_READINESS.md.

These descriptors deliberately avoid unverified “±2 pixels,” angle intervals, or an assumption that every letter should touch the baseline. Teachers can revise the language and examples before the version is frozen. A major construct change also requires checking the corresponding CV feature and analysis recipe.

## 3. Numeric representation after rating

| Recorded band | Label | Existing application anchor |
| --- | --- | --- |
| 1 | Needs Improvement | 12.5 |
| 2 | Developing | 37.5 |
| 3 | Satisfactory | 62.5 |
| 4 | Excellent | 87.5 |
| U | Unscorable | No numeric value |

The anchors are generated representations of ordinal labels. Teachers select bands; they do not claim to have measured an exact percentage. Unresolved/U values are not converted to zero. No score averaging is used to resolve band disagreements.

## Form A — Individual content review

Complete separately before the teachers' joint discussion. Record profile details in the controlled review record; no child information belongs here.

Reviewer code: T1 / T2  
Date: ____________________  Draft rubric version: ____________________  
Teaching role, grades taught, cursive/penmanship experience, and years of experience: ____________________

| Review item | Accept / revise / not assessable | Specific comment or proposed wording |
| --- | --- | --- |
| Formation is observable and distinguishes accepted variants from defects | ____________________ | ____________________ |
| Size compares appropriate bodies/proportions rather than different letter types indiscriminately | ____________________ | ____________________ |
| Spacing distinguishes word separation and within-word rhythm | ____________________ | ____________________ |
| Slant assesses the intended construct and agreed style conventions | ____________________ | ____________________ |
| Baseline permits legitimate descenders and uses the correct ruling reference | ____________________ | ____________________ |
| Four descriptors per criterion are distinguishable and usable | ____________________ | ____________________ |
| Shared expectations are appropriate for task-quality ratings across the actual children | ____________________ | ____________________ |
| Language, tasks, and expected effort are appropriate | ____________________ | ____________________ |
| U/unresolved rules are clear | ____________________ | ____________________ |

Independent recommendation: accept for this pilot / accept after stated revisions / substantial revision required.  
Comments and limits of review: ____________________

This form records preliminary qualitative content evidence. Do not turn two reviewers' agreement into a claim of comprehensive validation or independent validation by a larger expert panel. If the existing EXPERT_RUBRIC_VALIDATION_INSTRUMENT.md is also used, attach the reviewed rubric and reconcile conflicting angle/pixel wording before issuing it.

## Form B — Joint revision and practice record

| Field | Entry |
| --- | --- |
| Draft version and date | ____________________ |
| Teacher comments incorporated / reason for any not incorporated | ____________________ |
| Accepted cursive forms, joins, slant conventions, and size relationships | ____________________ |
| Practice sample IDs; identify researcher-written examples | ____________________ |
| Differences in practice ratings and agreed interpretation | ____________________ |
| Actual minutes per practice page, T1 / T2 | ____________________ |
| Approved rubric and prompt versions/date | ____________________ |
| T1 / T2 approval for use after revisions | ____________________ |
| Any limitations or need for further review | ____________________ |

Keep both initial review forms, the change record, and the approved rubric. Practice ratings never enter the formal agreement table or model dataset.

## Form C — Independent scoring sheet

One copy per rater. Do not show the other rater's copy. Include every worksheet in that rater's assigned shuffled order; attach additional blank rows as needed. Raters see coded canonical photos and the frozen rubric only.

Rater: T1 / T2  
Rubric version: ____________________  Date/time started: ____________________  Date/time finished: ____________________

Write 1–4 or U in each criterion cell. Do not write app percentages.

| Worksheet code | Canonical capture ID | Formation | Size | Spacing | Slant | Baseline | Brief evidence or U reason |
| --- | --- | --- | --- | --- | --- | --- | --- |
| ____________________ | ____________________ | ____ | ____ | ____ | ____ | ____ | ____________________ |
| ____________________ | ____________________ | ____ | ____ | ____ | ____ | ____ | ____________________ |
| ____________________ | ____________________ | ____ | ____ | ____ | ____ | ____ | ____________________ |
| ____________________ | ____________________ | ____ | ____ | ____ | ____ | ____ | ____________________ |
| ____________________ | ____________________ | ____ | ____ | ____ | ____ | ____ | ____________________ |
| ____________________ | ____________________ | ____ | ____ | ____ | ____ | ____ | ____________________ |

Recorded without seeing system predictions or the other teacher's ratings: yes / deviation recorded here: ____________________  
Copy secured before discussion by: ____________________  Date/time: ____________________

## Form D — Adjudication record

One row per worksheet and criterion, including agreements. Enter the original values exactly; retain Form C unchanged. Write one agreed band 1–4 or `UNRESOLVED` in the final column. Agreement on a band may be reached after reviewing evidence even if an initial rating was U; preserve that fact and explain it.

Rubric version: ____________________  Discussion date/time: ____________________

| Worksheet / capture | Criterion | T1 original | T2 original | Final band / UNRESOLVED | Reason / confirmation |
| --- | --- | --- | --- | --- | --- |
| ____________________ | Formation | ____ | ____ | ____________________ | ____________________ |
| ____________________ | Size | ____ | ____ | ____________________ | ____________________ |
| ____________________ | Spacing | ____ | ____ | ____________________ | ____________________ |
| ____________________ | Slant | ____ | ____ | ____________________ | ____________________ |
| ____________________ | Baseline | ____ | ____ | ____________________ | ____________________ |

All five agreed and eligible for current app entry? yes / no  
Responsible teacher entry / app submission ID / date: ____________________  
If partial: keep in controlled records; do not insert a fabricated fifth band.

## Form E — Restricted participant and worksheet manifest

Keep this away from rater packets. No full name is required in the analytical manifest; the responsible teacher maintains any identifiable linkage separately.

| Participant code | Grade | Prior cursive instruction, as reported | Actual recruitment method | Assigned order | Notes on assistance/material deviations |
| --- | --- | --- | --- | --- | --- |
| ____________________ | ____ | ____________________ | ____________________ | ____________________ | ____________________ |

| Worksheet code | Activity / core or optional | Order / completion status | Prompt / rubric version | Physical sheet retained? | Canonical capture ID / submission ID |
| --- | --- | --- | --- | --- | --- |
| ____________________ | ____________________ | ____________________ | ____________________ | ____________________ | ____________________ |

Completion statuses: completed / partial / stopped / declined / not offered. Optional nonparticipation is recorded separately from core completion. Record actual assistance, including reading the prompt aloud.

## Form F — Capture attempts and coverage log

One row per capture attempt. Repeated captures do not become new worksheets. Do not delete rejected attempts after a successful retry.

| Worksheet | Capture ID / date-time | App submission ID | Accepted / rejected / not uploaded | Error code or capture defect | Same physical writing? | Retained source available? | Canonical? |
| --- | --- | --- | --- | --- | --- | --- | --- |
| ____________________ | ____________________ | ____________________ | ____________________ | ____________________ | ____________________ | ____________________ | ____________________ |

If no accepted capture: reason and teacher-readable photo/paper availability: ____________________  
Mode/artifact/pipeline version reference: ____________________

## End-of-day reconciliation

- [ ] Distinct participant count is separate from worksheet, capture, and crop counts.
- [ ] Every attempted core worksheet has a completion/capture outcome, including stopped or rejected cases.
- [ ] Core and optional pages are marked correctly; practice pages are excluded.
- [ ] Both teachers rated the same canonical image and both original form sets are retained.
- [ ] Missing/unscorable/unresolved entries have reasons and are not converted to zero or an invented band.
- [ ] All adjudicated bands are traceable to their worksheet, criterion, rubric version, and original ratings.
- [ ] App entry was checked against the final full five-band record; partial records remain separately identified.
- [ ] Filled forms/captures and the teacher-held linkage key have controlled storage; none are staged in Git.
