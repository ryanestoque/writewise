# Dynamic Writing Tips System — Design Spec

**Date:** 2026-12-04  
**Status:** Approved for planning  
**Scope:** Frontend (`frontend/lib/utils/`, `frontend/lib/hooks/`, `frontend/components/`, `frontend/app/(parent)/`)  
**Related Docs:** `DESIGN.md`, `CV_PIPELINE.md`, `API_SPEC.md`, `2026-09-14-diagnostic-overlay-engine-design.md`, `2026-09-28-letter-formation-saliency-overlay-design.md`

---

## 1. Problem & Goal

Writing tips across WriteWise are currently static 1-per-criterion strings:
- Teacher submission surfaces read a fixed 5-entry map (`CRITERIA_GUIDE[name].coachingTip` in `frontend/components/submissions/manual-rubric-entry-form.tsx`).
- Parent surfaces read a fixed 5-entry map (`PARENT_CRITERIA_METADATA[key].homeTip` in `frontend/lib/utils/scoring.ts`).
- Teacher Student Drill-Down (`frontend/components/dashboard/student-drill-down.tsx`) shows only band-level `DIAGNOSTIC_NOTES` and no writing tip.

As a result, a student with **wide** word spacing sees *"prevent crowding"*, a student with **backward** slant gets the same generic line as **steep forward** or **mixed** slant, a student who scored **Excellent** still receives corrective coaching, and per-letter CNN/HTR `letter_zones` data goes unused.

**Goal:** Replace static writing tips on all live student and submission surfaces with a deterministic, explainable, data-driven synthesis engine grounded in actual CV measurements, diagnostic overlay annotations, score bands, and worksheet target text — tailored separately for **Teacher** (instructional classroom cues) and **Parent** (warm home-practice cues) audiences, with zero database migrations and zero external LLM dependencies.

---

## 2. Architectural Decision

**Chosen Approach: Pure Frontend Tip Synthesis Engine (`frontend/lib/utils/writing-tips.ts`).**

Why this architecture over backend-persisted tips in `measurement.overlay`:
1. **Immediate coverage on historical data:** All existing submissions already store `measurement.overlay` and scalar CV summary columns (`*_mean`, `*_std`). No DB migration or backfill script is required.
2. **Live reactivity to Phase 1 manual rubric edits:** Teachers can enter or revise manual rubric bands after upload without re-running the backend CV pipeline. Computing tips on the client ensures tips update immediately when bands change (e.g., from `developing` to `excellent`).
3. **Graceful degradation across surfaces:** Surfaces with full submission data (`overlay` + `measurement` + `band` + `targetText`) produce directional and letter-specific tips; summary surfaces with partial data still produce pattern- or band-calibrated tips.
4. **Privacy & determinism (RA 10173):** 100% deterministic in-browser synthesis with zero third-party API calls, zero latency, and zero student PII in generated tips or logs.

---

## 3. Core Module Contract (`frontend/lib/utils/writing-tips.ts`)

### 3.1 Input & Output Types

```ts
export type WritingTipAudience = "teacher" | "parent";
export type WritingTipTone = "coaching" | "reinforcement" | "neutral";

export interface WritingTipMeasurementInput {
  slant_mean?: number | null;
  slant_std?: number | null;
  word_spacing_mean?: number | null;
  word_spacing_std?: number | null;
  letter_spacing_mean?: number | null;
  letter_spacing_std?: number | null;
  baseline_deviation_mean?: number | null;
  baseline_deviation_std?: number | null;
  size_consistency_mean?: number | null;
  size_consistency_std?: number | null;
  letter_formation_mean?: number | null;
  letter_formation_std?: number | null;
}

export interface WritingTipContext {
  criterion: CriterionKey;
  audience: WritingTipAudience;
  band?: ScoreBand | null;
  score?: number | null;
  overlay?: DiagnosticOverlayData | null;
  measurement?: WritingTipMeasurementInput | null;
  targetText?: string | null;
  notApplicable?: boolean;
  /** Stable deterministic seed (e.g. submissionId or studentId) for phrasing variety */
  seed?: string | null;
}

export interface ResolvedWritingTip {
  /** Actionable coaching cue or positive reinforcement/stretch */
  tip: string;
  /** Optional concise data-backed finding for display or inspection */
  observation: string | null;
  /** Stable pattern identifier for unit tests and telemetry-free debugging */
  patternId: string;
  /** Controls label styling ("Writing tip:" vs. "Keep it up:") */
  tone: WritingTipTone;
}
```

Main exported helpers:
- `resolveWritingTip(ctx: WritingTipContext): ResolvedWritingTip | null`
- `resolveCriterionKeyFromLabel(label: string): CriterionKey | null` — normalizes UI labels (`"Letter Formation"`, `"Size Consistency"`, `"Spacing"`, `"Slant Angle"`, `"Slant"`, `"Baseline Alignment"`) to `CriterionKey`.
- `getWritingTipLabel(tone: WritingTipTone): string` — returns `"Keep it up:"` when `tone === "reinforcement"`, and `"Writing tip:"` otherwise.

**Node test compatibility:** `writing-tips.ts` must avoid `@/` path aliases for runtime imports (using relative imports and `import type` where needed) so it runs directly under Node 24's built-in `node --test` runner alongside `activity-review.test.mjs` and `attempt-selection.test.mjs`.

### 3.2 Signal Precedence Rules

`resolveWritingTip` evaluates signals in strict priority order:

1. **Not Applicable guard:** If `ctx.notApplicable === true` (or `criterion === "spacing"` and `overlay?.spacing?.not_applicable_reason` is non-empty with no spacing annotations), return `null`. The existing `notApplicableNote` stands alone without a misleading tip.
2. **Effective band resolution:** Determine `effectiveBand = ctx.band ?? getBandFromScore(ctx.score)`.
3. **Excellent / strong reinforcement override:**
   - If `effectiveBand === "excellent"`, return a `tone: "reinforcement"` tip (never corrective coaching — even if CV flagged minor overlay items, respecting the teacher's Phase 1 manual `excellent` rating or Phase 2 calibrated `excellent` score).
   - If `effectiveBand` is `null` (e.g., unscored CV Metrics view) and the criterion has `overlay` annotations with **0** `needs_attention` items and aggregate metric is within benchmark range, also return `tone: "reinforcement"`.
4. **Specific CV & Overlay pattern detection:** Inspect `overlay` annotations for the criterion first (word/gap/letter granularity), falling back to scalar `measurement` means/stds when overlay annotations are absent or empty.
5. **Band-calibrated fallback:** When no specific CV/overlay deviation pattern triggers (e.g., overlay missing, metrics within range despite a `needs_improvement`/`developing`/`satisfactory` teacher rating), emit a band-specific coaching tip (`needs_improvement`, `developing`, or `satisfactory`) — with `letter_formation` additionally scanning `targetText` for tricky cursive letters when available.
6. **Deterministic phrasing variety:** Where a pattern has 2–3 curated phrasings, pick `variants[hashString(seed + ":" + criterion + ":" + patternId) % variants.length]`. When `seed` is omitted/empty, deterministically pick index `0`. This keeps consecutive submissions fresh while remaining 100% reproducible across renders.

---

## 4. Per-Criterion Pattern Catalog

Thresholds mirror `backend/app/diagnostic/rules.py` and `frontend/lib/utils/scoring.ts` so UI tips never contradict overlay alerts or CV benchmark meters.

### 4.1 Baseline Alignment (`baseline_alignment`)

Signals inspected:
- `overlay.baseline.annotations` + `overlay.baseline.guide_lines.baseline_y`
  - Direction of each flagged word (`severity === "needs_attention"`):
    - Prefer `measured_y - baseline_y[line_index]` when available (`> 0` = below, `< 0` = above).
    - Fall back to checking `note` for `"above"` / `"below"`.
- Aggregate fallback: `measurement.baseline_deviation_mean` (`> 0.10` = high drift).

| `patternId` | Trigger Condition | Teacher Coaching Direction | Parent Coaching Direction |
|---|---|---|---|
| `baseline_excellent` | Reinforcement rule | Praise steady baseline grounding; stretch to multi-line fluency. | Celebrate neat alignment on the line; encourage keeping it steady on longer words. |
| `baseline_drifting_above` | Flagged words exist; `aboveCount > 0 && belowCount === 0` (or `aboveCount >= 2 * belowCount`) | Cite count (e.g., `"2 of 4 words float above the baseline"`). Cue landing every downstroke on the solid baseline before starting exit strokes. | Explain words floated slightly above the bottom line; suggest highlighting the baseline so the child can "park" each letter on it. |
| `baseline_drifting_below` | Flagged words exist; `belowCount > 0 && aboveCount === 0` (or `belowCount >= 2 * aboveCount`) | Cite count sagging below the baseline. Cue stopping short letter bases right on the line and distinguishing true descenders (`g, j, p, q, y, z`). | Explain some letters dipped beneath the bottom line; practice resting letter bottoms on the line while only "tail" letters dip underneath. |
| `baseline_drifting_mixed` | Both `aboveCount > 0` and `belowCount > 0` (roughly mixed) | Cite count drifting both above and below. Slow pacing and trace the baseline with a finger/ruler cue before writing each word. | Note words moved above and below the line; suggest slowing down and tracing along the bottom line before writing each word. |
| `baseline_high_drift` | No directional overlay breakdown, but flagged annotations or `baseline_deviation_mean > 0.10` | Reference mean drift (`Math.round(mean * 100)%`). Focus on consistent baseline touchdown on every word. | Encourage pausing at the start of each word to place the first letter right on the bottom line. |
| `baseline_band_{band}` | Band fallback (`needs_improvement` / `developing` / `satisfactory`) | Escalating support: guided bold baseline (`needs_improvement`) → steady word-to-word touchdown (`developing`) → minor drift polish at word endings (`satisfactory`). | Matching warm home cues calibrated to band. |

### 4.2 Spacing (`spacing`)

Signals inspected:
- `overlay.spacing.annotations` (`gap_ratio < 1.2` = tight, `gap_ratio > 3.0` = wide).
- Aggregate fallback: `measurement.word_spacing_mean` (`< 1.2` tight, `> 3.0` wide), `measurement.word_spacing_std` (`>= 0.8` uneven), `measurement.letter_spacing_mean` (`< 0.25` tight letter connectors, `> 0.65` overly stretched letter connectors).

| `patternId` | Trigger Condition | Teacher Coaching Direction | Parent Coaching Direction |
|---|---|---|---|
| `spacing_excellent` | Reinforcement rule | Praise even word and letter rhythm; stretch to maintaining spacing across full sentences. | Celebrate easy-to-read spacing; encourage keeping the same rhythm on longer practice lines. |
| `spacing_word_gaps_uneven` | Both tight and wide word gaps flagged, OR `word_spacing_std >= 0.8` with flagged gaps | Note mixed tight and wide gaps; model a consistent one-letter-width visual rhythm between every word. | Note spaces were small in some spots and wide in others; practice using one steady fingertip spacer between every word. |
| `spacing_word_gaps_tight` | Flagged tight gaps (`gap_ratio < 1.2`) OR `word_spacing_mean < 1.2` | Cite tight word gaps (and mean ratio if available); cue a clear one-finger / `"o"`-width pause before starting the next word. | Words sat a little close together; use the child's index finger as a spacer before starting each new word. |
| `spacing_word_gaps_wide` | Flagged wide gaps (`gap_ratio > 3.0`) OR `word_spacing_mean > 3.0` | Cite wide word gaps (and mean ratio if available); cue placing only one fingertip after the final exit stroke instead of leaving large breaks. | Spaces between words were a bit wide; place just one fingertip after a finished word to mark where the next word starts. |
| `spacing_letter_gaps_tight` | Word gaps normal/absent, `letter_spacing_mean < 0.25` | Note cramped inter-letter connectors; practice opening horizontal exit strokes slightly so adjacent letters breathe. | Letters inside words were squeezed close together; encourage slightly longer connecting tails between letters. |
| `spacing_letter_gaps_wide` | Word gaps normal/absent, `letter_spacing_mean > 0.65` | Note stretched inter-letter connectors; practice keeping cursive joins compact (~1 narrow `"o"` width). | Connecting lines between letters stretched a bit wide; practice keeping letters cozy inside each word while saving bigger spaces for between words. |
| `spacing_band_{band}` | Band fallback (`needs_improvement` / `developing` / `satisfactory`) | Escalating support by band. | Warm home cues calibrated to band. |

### 4.3 Size Consistency (`size_consistency`)

Signals inspected:
- `overlay.size.annotations` (`size_ratio > 1.25` = too tall / overshooting midline, `size_ratio < 0.75` = too small / under-reaching midline).
- Aggregate fallback: `measurement.size_consistency_mean` (`> 1.25` tall, `< 0.75` small), `measurement.size_consistency_std` (`>= 0.20` mixed/uneven).

| `patternId` | Trigger Condition | Teacher Coaching Direction | Parent Coaching Direction |
|---|---|---|---|
| `size_excellent` | Reinforcement rule | Praise uniform x-height across the 3-line ruling; stretch to preserving proportions at natural writing speed. | Celebrate even letter heights; encourage keeping short and tall letters just as clear on new words. |
| `size_mixed` | Both tall (`> 1.25`) and small (`< 0.75`) flagged words, OR `size_consistency_std >= 0.20` | Note fluctuating letter heights across words; drill lowercase bodies (`a, c, e, o, m, n`) inside the lower midline zone before mixing tall stems. | Note some letters grew tall while others stayed small; do a quick warm-up keeping short letters right up to the dotted middle line. |
| `size_too_tall` | Flagged tall words (`> 1.25`) OR `size_consistency_mean > 1.25` | Cite midline overshoot (and mean ratio if available); remind student that short lowercase bodies stop at the dotted midline so tall stems (`b, d, h, l`) stand out. | Letters rose a bit above the dotted middle line; gently remind your child that short letters stop at the dashed line and only tall letters reach the top. |
| `size_too_small` | Flagged small words (`< 0.75`) OR `size_consistency_mean < 0.75` | Cite undersized bodies (and mean ratio if available); encourage filling the full space from baseline up to the dotted midline to loosen tight finger grip. | Letters were a little small inside the lines; encourage relaxing the pencil grip and stretching short letters all the way up to kiss the dotted middle line. |
| `size_band_{band}` | Band fallback (`needs_improvement` / `developing` / `satisfactory`) | Escalating support by band. | Warm home cues calibrated to band. |

### 4.4 Slant (`slant`)

Signals inspected:
- `overlay.slant.annotations`:
  - `angle_deg < -5.0` → backward slant
  - `angle_deg > 30.0` → steep forward slant
  - `note` contains `"Mixed stem directions"` or `"Irregular slant"` → inconsistent slant
- Aggregate fallback: `measurement.slant_mean` (`< -5.0` backward, `> 30.0` steep, `[-5.0, 4.0)` upright/near-vertical), `measurement.slant_std` (`> 8.0` inconsistent).

| `patternId` | Trigger Condition | Teacher Coaching Direction | Parent Coaching Direction |
|---|---|---|---|
| `slant_excellent` | Reinforcement rule | Praise parallel forward stems; stretch to keeping slant steady when shifting wrist position across wider lines. | Celebrate the steady, smooth cursive lean; keep the same comfortable paper tilt on future sheets. |
| `slant_backward` | Flagged backward annotations (`angle_deg < -5.0`) OR `slant_mean < -5.0` | Cite backward angle; cue rotating paper ~20–30° (counterclockwise for right-handers, clockwise for left-handers) and pulling downstrokes toward the body. | Letters leaned slightly backward; gently angling the practice paper helps your child's hand glide into a natural forward lean. |
| `slant_steep_forward` | Flagged steep annotations (`angle_deg > 30.0`) OR `slant_mean > 30.0` | Cite steep forward angle; reduce paper tilt slightly and cue taller, more upright downstrokes toward the ~10–15° target range. | Letters leaned quite far forward; flatten the paper angle a little and try slightly slower, taller downstrokes. |
| `slant_inconsistent` | Flagged `"Mixed stem directions"` / `"Irregular slant"` annotations OR `slant_std > 8.0` | Note shifting stem angles within/between words; practice slow parallel downstroke warm-ups (`l-l-l-l`, `t-t-t-t`) and remind student to slide the paper left instead of pivoting the wrist. | Letter lean shifted from straight to tilted in spots; remind your child to gently slide the paper over as they write across the line. |
| `slant_too_upright` | No flagged extreme/inconsistent slant, `slant_mean` in `[-5.0, 4.0)` and band below `excellent` | Note nearly vertical stems (`angle°`); introduce a slight paper angle to unlock a comfortable forward cursive flow. | Letters are standing almost straight up; tilting the paper just a bit makes cursive connections smoother and easier on the wrist. |
| `slant_band_{band}` | Band fallback (`needs_improvement` / `developing` / `satisfactory`) | Escalating support by band. | Warm home cues calibrated to band. |

### 4.5 Letter Formation (`letter_formation`)

Signals inspected:
- `overlay.letter_formation.annotations`:
  - `letter_zones`: collect lowercase ASCII letters `[a-z]` with finite `confidence < 0.70`, deduplicate by keeping each letter's lowest confidence, and sort ascending (take top 2–3 weakest letters).
  - `casing_note`: non-empty string on any attention word.
- `cursive-guide-data.ts`: look up the weakest letter's specific stroke `coachingTip` from `CURSIVE_ALPHABET`.
- `targetText`: if no weak `letter_zones` are detected (e.g., stub mode or Phase 1 manual entry without letter zones), extract up to 3 unique cursive-priority letters present in `targetText` (prioritizing high-difficulty cursive loop/join letters: `f, g, b, r, s, k, z, q, d, l, o, v, w, e, a`).

| `patternId` | Trigger Condition | Teacher Coaching Direction | Parent Coaching Direction |
|---|---|---|---|
| `formation_excellent` | Reinforcement rule | Praise clean loop closures and smooth joins; stretch to maintaining legibility across longer connected words. | Celebrate clear, well-formed cursive letters! Ready to enjoy practicing longer words and sentences. |
| `formation_weak_letters` | ≥ 1 lowercase letter in `letter_zones` with `confidence < 0.70` | Name the 1–3 lowest-clarity letters (e.g., `'e'`, `'a'`) and append the top letter's specific stroke coaching cue from `CURSIVE_ALPHABET`. | Warmly suggest a quick warm-up on those 1–3 specific letters from this worksheet, including the plain-language stroke cue for the top letter. |
| `formation_casing_mismatch` | No weak `letter_zones`, but `casing_note` present on flagged word(s) | Note uppercase/lowercase form mismatch; review capital vs. lowercase starting height and cursive entry strokes for the target word. | Point out mixing capital and lowercase shapes; review which letters should be big capitals and which stay small on this worksheet. |
| `formation_target_letters` | No weak `letter_zones` / `casing_note`, band is `needs_improvement` or `developing`, and `targetText` contains ≥ 1 priority cursive letter | Name 2–3 tricky cursive letters actually in `targetText` and include the primary letter's stroke cue from `CURSIVE_ALPHABET`. | Warmly suggest practicing 2–3 tricky letters from this worksheet's target text, with a clear home tip for the first letter. |
| `formation_band_{band}` | Band fallback (`needs_improvement` / `developing` / `satisfactory`) | Escalating support: guided letter tracing (`needs_improvement`) → continuous loop strokes without lifting (`developing`) → crisp loop closures & exit joins (`satisfactory`). | Warm home cues calibrated to band. |

---

## 5. Surface Integration & Data Plumbing

### 5.1 Live Surfaces Updated

| Surface | File(s) | Audience | Inputs Passed | UI Detail |
|---|---|---|---|---|
| **Teacher Submission Detail — Calibrated Breakdown & Confirmed Manual Rubric** | `frontend/components/submissions/submission-detail-content.tsx` | `"teacher"` | `criterion`, `band`, `score`, `overlay: diagnosticOverlay`, `measurement: submission.measurement`, `targetText: submission.activity?.target_text`, `notApplicable`, `seed: submission.id` | Pass resolved `tip` to `CriterionFeedbackRow.homePracticeTip`, `getWritingTipLabel(tone)` to `tipLabel`, and `resolvedTip?.observation ?? guide?.rubricGoal ?? null` to `diagnosticNoteOverride`. |
| **Teacher Submission Detail — Desktop Diagnostic Guide Alert** | `frontend/components/submissions/submission-detail-content.tsx` (`#criterion-diagnostic-guide`) | `"teacher"` | Same submission context for `selectedCriterion` | Show `resolvedTip?.observation ?? activeCriterionInfo.rubricGoal` on the first line, and the resolved dynamic tip with `getWritingTipLabel(tone)` on the second line (omitted when `resolvedTip === null` for N/A). |
| **Teacher Raw CV Metrics — Mobile/Tablet Inline Guide** | `frontend/components/submissions/raw-measurements-table.tsx` | `"teacher"` | Accept optional `overlay`, `scores`/`bands`, `targetText`, `submissionId` props from `submission-detail-content.tsx` | Show `resolvedTip?.observation ?? activeCriterionInfo.rubricGoal` and the exact same resolved dynamic tip + label as the desktop guide instead of static `CRITERIA_GUIDE.coachingTip`. |
| **Parent Worksheet View Dialog** | `frontend/components/parent/worksheet-view-dialog.tsx` | `"parent"` | `criterion`, `band`, `score`, `overlay: resolvedOverlay`, `measurement: resolvedMeasurement`, `targetText`, `notApplicable`, `seed: submissionId` | Replace static `homeTip` with `resolveWritingTip(...)`. Pass `tipLabel={getWritingTipLabel(resolved.tone)}`. |
| **Parent Take-Home Practice Focus Strip** | `frontend/components/parent/take-home-activities.tsx`, `frontend/app/(parent)/progress/progress-content.tsx` | `"parent"` | `practiceFocusTip?: string \| null` computed in `progress-content.tsx` from `latestScores` (`practiceFocus`, `overlay`, `measurement`, `activityText`, `submissionId`) | Render `practiceFocusTip` in the Focus strip, falling back to `resolveWritingTip({ criterion: practiceFocusKey, audience: "parent" })` if absent. |
| **Teacher Student Drill-Down** | `frontend/components/dashboard/student-drill-down.tsx` | `"teacher"` | Lazy-load latest submission diagnostics via `useSubmissionDiagnostics(student.latestSubmissionId, open)` + `student.bands`, `student.scores`, `student.latestActivityText` | Add a compact `Writing tip:` / `Keep it up:` line below `diagnosticNote` inside each expanded criterion accordion item. |

### 5.2 Minimal Hook Plumbing (No DB Migrations)

1. **`frontend/lib/hooks/use-parent-data.ts`:**
   - Add scalar measurement columns (`slant_mean`, `slant_std`, `word_spacing_mean`, `word_spacing_std`, `letter_spacing_mean`, `letter_spacing_std`, `baseline_deviation_mean`, `baseline_deviation_std`, `size_consistency_mean`, `size_consistency_std`, `letter_formation_mean`, `letter_formation_std`) to the `measurement(...)` select in:
     - `useChildLatestScores` (expose `measurement: WritingTipMeasurementInput | null` on `ChildLatestScores`).
     - `useSubmissionDiagnostics` (return `{ guideLines, overlay, measurement }`).
2. **`frontend/components/parent/worksheet-view-dialog.tsx`:**
   - Accept optional `measurement?: WritingTipMeasurementInput | null` prop (passed when opened from `progress-content.tsx`, and automatically loaded via `lazyDiagnostics?.measurement` when opened from activity history).
3. **`frontend/components/dashboard/student-drill-down.tsx`:**
   - Reuse `useSubmissionDiagnostics(student?.latestSubmissionId, open && Boolean(student?.latestSubmissionId))` so class-roster dashboard loading stays lightweight and detailed CV/overlay tips hydrate immediately when a teacher opens a student's sheet.

### 5.3 Surfaces Intentionally Untouched

- Landing page (`frontend/components/landing/criteria-details.tsx`) — illustrative static specimen ledger.
- Onboarding preview (`frontend/components/parent/sample-report-preview.tsx`) — static demo report for parents before any worksheet exists.
- `CRITERIA_GUIDE` and `PARENT_CRITERIA_METADATA.homeTip` remain exported for backwards compatibility and static reference, with live surfaces migrating to `resolveWritingTip`.

---

## 6. Error Handling & Safety Guarantees

- **Safe numeric guards:** Helper `finiteNumber(v)` filters out `null`, `undefined`, `NaN`, and `Infinity` before any threshold check or string formatting — tips can never render `"NaN"`, `"undefined"`, or throw on partial/legacy DB rows.
- **Malformed overlay resilience:** Missing `annotations` arrays, missing `guide_lines.baseline_y` indices, or non-ASCII/empty `letter_zones` chars are safely ignored, falling through cleanly to aggregate measurement metrics or band fallback.
- **Zero PII:** `writing-tips.ts` never accepts or interpolates `full_name`, `student_id`, or raw image data; only criteria, geometric metrics, bands, and worksheet `targetText` letters are used.
- **UI component convention:** All UI surfaces keep existing shadcn primitives (`Alert`, `Collapsible`, `Accordion`, `Badge`); no raw HTML controls or styling regressions introduced.

---

## 7. Testing & Verification Plan

1. **Automated Unit Tests (`frontend/lib/utils/writing-tips.test.mjs`):**
   Run with `node --test frontend/lib/utils/writing-tips.test.mjs`, covering:
   - Every criterion × every directional/specific pattern (`baseline_drifting_above`, `baseline_drifting_below`, `baseline_drifting_mixed`, `baseline_high_drift`, `spacing_word_gaps_tight`, `spacing_word_gaps_wide`, `spacing_word_gaps_uneven`, `spacing_letter_gaps_tight`, `spacing_letter_gaps_wide`, `size_too_tall`, `size_too_small`, `size_mixed`, `slant_backward`, `slant_steep_forward`, `slant_inconsistent`, `slant_too_upright`, `formation_weak_letters`, `formation_casing_mismatch`, `formation_target_letters`).
   - `letter_zones` extraction: sorts lowest confidence first, deduplicates repeated letters, ignores non-`[a-z]` punctuation/uppercase-only noise, integrates `CURSIVE_ALPHABET` stroke cue.
   - `excellent` reinforcement override: returns `tone: "reinforcement"` and positive copy even when overlay contains minor alerts (Phase 1 teacher override protection).
   - `notApplicable` guard: returns `null` for single-word spacing or N/A slant.
   - Audience differentiation: verifies Teacher vs. Parent tips differ in voice for identical inputs.
   - Deterministic variety: same `seed` always produces identical tip; different `seed` values rotate across multi-variant patterns cleanly.
   - Resilience: empty `overlay`, `NaN` metrics, missing `guide_lines`, empty `targetText` never throw and never emit `"NaN"` or `"undefined"`.
2. **Type-check & Lint:**
   - `npx tsc --noEmit` in `frontend/`
   - `npx eslint .` in `frontend/`
   - Run existing utility tests (`node --test lib/utils/*.test.mjs`) to verify zero regressions.
3. **Manual QA Pass:**
   - Teacher Submission Detail (Calibrated mode, Confirmed Manual Rubric mode, CV Metrics desktop + mobile inline tip, N/A single-word spacing).
   - Teacher Student Drill-Down sheet (expanded criterion rows with dynamic tips).
   - Parent Progress page (Take-Home Focus strip + Worksheet View dialog expanded criterion rows for both corrective and `Excellent` bands).
