# Dynamic Writing Tips Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace fixed 1-per-criterion writing tips across all live Teacher and Parent views with a deterministic, CV/overlay/score-driven writing tips synthesis engine tailored by audience and score band.

**Architecture:** A zero-runtime-dependency TypeScript synthesis module (`frontend/lib/utils/writing-tips.ts`) inspects each submission's diagnostic overlay annotations, aggregate CV measurements, score band, and worksheet target text to emit directional, letter-specific, or positive-reinforcement tips for `"teacher"` and `"parent"` audiences. Minimal column additions in `frontend/lib/hooks/use-parent-data.ts` expose existing scalar `measurement` stats (zero DB migrations), and five live UI surfaces wire directly into `resolveWritingTip()`.

**Tech Stack:** Next.js (App Router), TypeScript (`strict: true`), React 19, Tailwind CSS v4, shadcn/ui (`base-luma`), TanStack Query, Supabase JS client, Node 24 built-in test runner (`node --test`).

**Spec:** `docs/superpowers/specs/2026-12-04-dynamic-writing-tips-design.md`

## Global Constraints

- TypeScript `strict: true` — never relax types or introduce `any`.
- Zero DB migrations and zero backend changes — reuse existing `measurement.overlay` and scalar `measurement` columns.
- Zero runtime imports from other `.ts` files inside `frontend/lib/utils/writing-tips.ts` (only `import type`) so it runs directly under Node 24's `node --test` without bundler aliases or `allowImportingTsExtensions`.
- Never include student PII (`full_name`, `student_id`) in tips or logs.
- Use existing shadcn/ui primitives (`Alert`, `Collapsible`, `Accordion`, `Badge`); no raw HTML control regressions.
- Never show corrective advice when effective band is `"excellent"` (respects Phase 1 manual teacher ratings and Phase 2 calibrated scores).
- Never render `"NaN"` or `"undefined"` when metrics or overlay fields are missing/malformed.
- Static illustrative surfaces (`frontend/components/landing/criteria-details.tsx` and `frontend/components/parent/sample-report-preview.tsx`) stay untouched; `CRITERIA_GUIDE` and `PARENT_CRITERIA_METADATA.homeTip` remain exported as static fallbacks.

---

## File Structure

- **Create:** `frontend/lib/utils/writing-tips.ts` — Pure tip synthesis engine (`resolveWritingTip`, `resolveCriterionKeyFromLabel`, `getWritingTipLabel`, `extractWritingTipMeasurement`, and input/output types).
- **Create:** `frontend/lib/utils/writing-tips.test.mjs` — Comprehensive `node:test` suite covering all 5 criteria, every directional/letter pattern, reinforcement override, N/A guard, audience voice separation, deterministic seed variety, and malformed input resilience.
- **Modify:** `frontend/lib/hooks/use-parent-data.ts` — Extend `measurement(...)` selects in `useChildLatestScores` and `useSubmissionDiagnostics` to expose `measurement: WritingTipMeasurementInput | null`.
- **Modify:** `frontend/components/submissions/raw-measurements-table.tsx` — Accept optional `overlay`, `scores`, `bands`, `targetText`, `submissionId` props and render resolved dynamic teacher tips in the mobile/tablet inline guide.
- **Modify:** `frontend/components/submissions/submission-detail-content.tsx` — Wire `resolveWritingTip` + `getWritingTipLabel` into the desktop Diagnostic Guide alert, Calibrated Assessment breakdown rows, Confirmed Manual Rubric breakdown rows, and pass context props into `RawMeasurementsTable`.
- **Modify:** `frontend/components/parent/worksheet-view-dialog.tsx` — Accept optional `measurement` prop (or hydrate from `lazyDiagnostics`), replace static `homeTip` with `resolveWritingTip` (`audience: "parent"`), and pass `tipLabel={getWritingTipLabel(resolved.tone)}`.
- **Modify:** `frontend/components/parent/latest-submission-card.tsx` — Pass `measurement={latest.measurement}` to `WorksheetViewDialog`.
- **Modify:** `frontend/components/parent/take-home-activities.tsx` — Accept optional `practiceFocusTip?: string | null` and render it in the Practice Focus strip with `resolveWritingTip` fallback.
- **Modify:** `frontend/app/(parent)/progress/progress-content.tsx` — Compute dynamic `practiceFocusTip` from `latestScores` and pass to `TakeHomeActivities`.
- **Modify:** `frontend/components/dashboard/student-drill-down.tsx` — Lazy-load latest submission diagnostics via `useSubmissionDiagnostics` when drawer opens and render dynamic teacher writing tip inside each expanded criterion accordion item.

---

### Task 1: Core Dynamic Writing Tips Engine & Unit Tests (TDD)

**Files:**
- Create: `frontend/lib/utils/writing-tips.test.mjs`
- Create: `frontend/lib/utils/writing-tips.ts`

**Interfaces:**
- Consumes: `import type { CriterionKey, ScoreBand } from "./scoring"` and `import type { DiagnosticOverlayData } from "../../components/shared/diagnostic-overlay/types"` (type-only imports).
- Produces:
  - `export type WritingTipAudience = "teacher" | "parent"`
  - `export type WritingTipTone = "coaching" | "reinforcement" | "neutral"`
  - `export interface WritingTipMeasurementInput { slant_mean?: number | null; slant_std?: number | null; word_spacing_mean?: number | null; word_spacing_std?: number | null; letter_spacing_mean?: number | null; letter_spacing_std?: number | null; baseline_deviation_mean?: number | null; baseline_deviation_std?: number | null; size_consistency_mean?: number | null; size_consistency_std?: number | null; letter_formation_mean?: number | null; letter_formation_std?: number | null; }`
  - `export interface WritingTipContext { criterion: CriterionKey; audience: WritingTipAudience; band?: ScoreBand | null; score?: number | null; overlay?: DiagnosticOverlayData | null; measurement?: WritingTipMeasurementInput | null; targetText?: string | null; notApplicable?: boolean; seed?: string | null; }`
  - `export interface ResolvedWritingTip { tip: string; observation: string | null; patternId: string; tone: WritingTipTone; }`
  - `export function resolveWritingTip(ctx: WritingTipContext): ResolvedWritingTip | null`
  - `export function resolveCriterionKeyFromLabel(label: string | null | undefined): CriterionKey | null`
  - `export function getWritingTipLabel(tone: WritingTipTone): string`
  - `export function extractWritingTipMeasurement(raw: Record<string, unknown> | null | undefined): WritingTipMeasurementInput | null`

- [ ] **Step 1: Write the failing unit test suite (`frontend/lib/utils/writing-tips.test.mjs`)**

Create `frontend/lib/utils/writing-tips.test.mjs` covering all 5 criteria, every directional and letter-level pattern, reinforcement override, N/A suppression, teacher vs. parent voice separation, deterministic seed variety, helper utilities, and malformed input safety:

```js
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  resolveWritingTip,
  resolveCriterionKeyFromLabel,
  getWritingTipLabel,
  extractWritingTipMeasurement,
} from "./writing-tips.ts";

function makeOverlay(partial = {}) {
  return {
    summary: { weakest_criterion: "none", attention_item_count: 0 },
    baseline: {
      guide_lines: { baseline_y: [100], midline_y: [60], topline_y: [20] },
      annotations: [],
    },
    spacing: { annotations: [], not_applicable_reason: null },
    size: { annotations: [] },
    slant: { annotations: [] },
    letter_formation: { annotations: [] },
    ...partial,
  };
}

test("returns null when criterion is not applicable or single-word spacing", () => {
  assert.equal(
    resolveWritingTip({
      criterion: "spacing",
      audience: "teacher",
      notApplicable: true,
    }),
    null
  );

  const singleWordOverlay = makeOverlay({
    spacing: {
      annotations: [],
      not_applicable_reason: "Single-word sample: no word spacing to evaluate",
    },
  });
  assert.equal(
    resolveWritingTip({
      criterion: "spacing",
      audience: "parent",
      overlay: singleWordOverlay,
    }),
    null
  );
});

test("excellent band always returns reinforcement tone even if CV overlay has minor alerts", () => {
  const overlayWithAlerts = makeOverlay({
    baseline: {
      guide_lines: { baseline_y: [100], midline_y: [60], topline_y: [20] },
      annotations: [
        {
          line_index: 0,
          word_index: 0,
          bbox: [0, 0, 50, 40],
          deviation_ratio: 0.18,
          severity: "needs_attention",
          note: "Word drifts 18% above the baseline",
          measured_y: 82,
        },
      ],
    },
  });

  const teacher = resolveWritingTip({
    criterion: "baseline_alignment",
    audience: "teacher",
    band: "excellent",
    overlay: overlayWithAlerts,
    seed: "sub-1",
  });
  assert.ok(teacher);
  assert.equal(teacher.tone, "reinforcement");
  assert.equal(teacher.patternId, "baseline_excellent");
  assert.equal(getWritingTipLabel(teacher.tone), "Keep it up:");

  const parent = resolveWritingTip({
    criterion: "baseline_alignment",
    audience: "parent",
    score: 88,
    overlay: overlayWithAlerts,
    seed: "sub-1",
  });
  assert.ok(parent);
  assert.equal(parent.tone, "reinforcement");
  assert.notEqual(teacher.tip, parent.tip);
});

test("baseline detects drifting above, below, mixed, and aggregate high drift", () => {
  const aboveOverlay = makeOverlay({
    baseline: {
      guide_lines: { baseline_y: [100], midline_y: [60], topline_y: [20] },
      annotations: [
        {
          line_index: 0,
          word_index: 0,
          bbox: [0, 0, 40, 30],
          deviation_ratio: 0.16,
          severity: "needs_attention",
          note: "Word drifts 16% above the baseline",
          measured_y: 85,
        },
        {
          line_index: 0,
          word_index: 1,
          bbox: [50, 0, 40, 30],
          deviation_ratio: 0.04,
          severity: "normal",
          note: "Word baseline alignment is consistent (4% deviation)",
          measured_y: 99,
        },
      ],
    },
  });
  const above = resolveWritingTip({
    criterion: "baseline_alignment",
    audience: "teacher",
    band: "developing",
    overlay: aboveOverlay,
  });
  assert.equal(above?.patternId, "baseline_drifting_above");
  assert.match(above?.observation ?? "", /1 of 2/);

  const belowOverlay = makeOverlay({
    baseline: {
      guide_lines: { baseline_y: [100], midline_y: [60], topline_y: [20] },
      annotations: [
        {
          line_index: 0,
          word_index: 0,
          bbox: [0, 0, 40, 30],
          deviation_ratio: 0.2,
          severity: "needs_attention",
          note: "Word drifts 20% below the baseline",
          measured_y: 118,
        },
      ],
    },
  });
  const below = resolveWritingTip({
    criterion: "baseline_alignment",
    audience: "parent",
    band: "developing",
    overlay: belowOverlay,
  });
  assert.equal(below?.patternId, "baseline_drifting_below");

  const mixedOverlay = makeOverlay({
    baseline: {
      guide_lines: { baseline_y: [100], midline_y: [60], topline_y: [20] },
      annotations: [
        {
          line_index: 0,
          word_index: 0,
          bbox: [0, 0, 40, 30],
          deviation_ratio: 0.18,
          severity: "needs_attention",
          note: "Word drifts 18% above the baseline",
          measured_y: 82,
        },
        {
          line_index: 0,
          word_index: 1,
          bbox: [50, 0, 40, 30],
          deviation_ratio: 0.19,
          severity: "needs_attention",
          note: "Word drifts 19% below the baseline",
          measured_y: 119,
        },
      ],
    },
  });
  const mixed = resolveWritingTip({
    criterion: "baseline_alignment",
    audience: "teacher",
    band: "needs_improvement",
    overlay: mixedOverlay,
  });
  assert.equal(mixed?.patternId, "baseline_drifting_mixed");

  const metricOnly = resolveWritingTip({
    criterion: "baseline_alignment",
    audience: "teacher",
    band: "developing",
    measurement: { baseline_deviation_mean: 0.17 },
  });
  assert.equal(metricOnly?.patternId, "baseline_high_drift");
});

test("spacing detects tight, wide, uneven word gaps and tight/wide letter gaps", () => {
  const tight = resolveWritingTip({
    criterion: "spacing",
    audience: "teacher",
    band: "developing",
    overlay: makeOverlay({
      spacing: {
        annotations: [
          {
            line_index: 0,
            gap_index: 0,
            x1: 40,
            x2: 50,
            y: 50,
            gap_ratio: 0.85,
            severity: "needs_attention",
            note: "Word spacing is tight (0.9× midline height)",
          },
        ],
      },
    }),
  });
  assert.equal(tight?.patternId, "spacing_word_gaps_tight");

  const wide = resolveWritingTip({
    criterion: "spacing",
    audience: "parent",
    band: "developing",
    overlay: makeOverlay({
      spacing: {
        annotations: [
          {
            line_index: 0,
            gap_index: 0,
            x1: 40,
            x2: 180,
            y: 50,
            gap_ratio: 3.4,
            severity: "needs_attention",
            note: "Word spacing is noticeably wide (3.4× midline height)",
          },
        ],
      },
    }),
  });
  assert.equal(wide?.patternId, "spacing_word_gaps_wide");

  const uneven = resolveWritingTip({
    criterion: "spacing",
    audience: "teacher",
    band: "developing",
    overlay: makeOverlay({
      spacing: {
        annotations: [
          {
            line_index: 0,
            gap_index: 0,
            x1: 40,
            x2: 50,
            y: 50,
            gap_ratio: 0.9,
            severity: "needs_attention",
            note: "tight",
          },
          {
            line_index: 0,
            gap_index: 1,
            x1: 90,
            x2: 220,
            y: 50,
            gap_ratio: 3.5,
            severity: "needs_attention",
            note: "wide",
          },
        ],
      },
    }),
  });
  assert.equal(uneven?.patternId, "spacing_word_gaps_uneven");

  const tightLetters = resolveWritingTip({
    criterion: "spacing",
    audience: "teacher",
    band: "satisfactory",
    measurement: { word_spacing_mean: 1.8, letter_spacing_mean: 0.18 },
  });
  assert.equal(tightLetters?.patternId, "spacing_letter_gaps_tight");

  const wideLetters = resolveWritingTip({
    criterion: "spacing",
    audience: "parent",
    band: "satisfactory",
    measurement: { word_spacing_mean: 1.9, letter_spacing_mean: 0.72 },
  });
  assert.equal(wideLetters?.patternId, "spacing_letter_gaps_wide");
});

test("size consistency detects too tall, too small, and mixed sizes", () => {
  const tall = resolveWritingTip({
    criterion: "size_consistency",
    audience: "teacher",
    band: "developing",
    overlay: makeOverlay({
      size: {
        annotations: [
          {
            line_index: 0,
            word_index: 0,
            bbox: [0, 0, 40, 50],
            size_ratio: 1.38,
            severity: "needs_attention",
            note: "Letters exceed expected midline height (1.38×)",
          },
        ],
      },
    }),
  });
  assert.equal(tall?.patternId, "size_too_tall");

  const small = resolveWritingTip({
    criterion: "size_consistency",
    audience: "parent",
    band: "developing",
    measurement: { size_consistency_mean: 0.64, size_consistency_std: 0.08 },
  });
  assert.equal(small?.patternId, "size_too_small");

  const mixed = resolveWritingTip({
    criterion: "size_consistency",
    audience: "teacher",
    band: "developing",
    measurement: { size_consistency_mean: 0.96, size_consistency_std: 0.26 },
  });
  assert.equal(mixed?.patternId, "size_mixed");
});

test("slant detects backward, steep forward, inconsistent, and too upright", () => {
  const backward = resolveWritingTip({
    criterion: "slant",
    audience: "teacher",
    band: "developing",
    overlay: makeOverlay({
      slant: {
        annotations: [
          {
            line_index: 0,
            word_index: 0,
            bbox: [0, 0, 40, 40],
            angle_deg: -8.5,
            vector: [0, 0, 10, 10],
            severity: "needs_attention",
            note: "Backward slant (-8.5°)",
          },
        ],
      },
    }),
  });
  assert.equal(backward?.patternId, "slant_backward");

  const steep = resolveWritingTip({
    criterion: "slant",
    audience: "parent",
    band: "developing",
    measurement: { slant_mean: 33.2, slant_std: 3.1 },
  });
  assert.equal(steep?.patternId, "slant_steep_forward");

  const inconsistent = resolveWritingTip({
    criterion: "slant",
    audience: "teacher",
    band: "developing",
    overlay: makeOverlay({
      slant: {
        annotations: [
          {
            line_index: 0,
            word_index: 0,
            bbox: [0, 0, 40, 40],
            angle_deg: 12.0,
            vector: [0, 0, 10, 10],
            severity: "needs_attention",
            note: "Mixed stem directions (mean 12.0°; within-word variation 11.2°)",
          },
        ],
      },
    }),
  });
  assert.equal(inconsistent?.patternId, "slant_inconsistent");

  const upright = resolveWritingTip({
    criterion: "slant",
    audience: "teacher",
    band: "satisfactory",
    measurement: { slant_mean: 1.5, slant_std: 2.0 },
  });
  assert.equal(upright?.patternId, "slant_too_upright");
});

test("letter formation prioritizes weak letter_zones, casing_note, then targetText tricky letters", () => {
  const weakZones = resolveWritingTip({
    criterion: "letter_formation",
    audience: "teacher",
    band: "developing",
    overlay: makeOverlay({
      letter_formation: {
        annotations: [
          {
            line_index: 0,
            word_index: 0,
            bbox: [0, 0, 60, 40],
            score: 48,
            band: "developing",
            severity: "needs_attention",
            note: "Developing formation",
            letter_zones: [
              { char: "e", bbox: [0, 0, 10, 10], confidence: 0.41 },
              { char: "a", bbox: [10, 0, 10, 10], confidence: 0.58 },
              { char: "e", bbox: [20, 0, 10, 10], confidence: 0.62 },
              { char: "t", bbox: [30, 0, 10, 10], confidence: 0.91 },
              { char: "!", bbox: [40, 0, 10, 10], confidence: 0.1 },
            ],
          },
        ],
      },
    }),
  });
  assert.equal(weakZones?.patternId, "formation_weak_letters");
  assert.match(weakZones?.tip ?? "", /'e'/);
  assert.match(weakZones?.tip ?? "", /'a'/);
  assert.doesNotMatch(weakZones?.tip ?? "", /'!'/);

  const casing = resolveWritingTip({
    criterion: "letter_formation",
    audience: "parent",
    band: "developing",
    overlay: makeOverlay({
      letter_formation: {
        annotations: [
          {
            line_index: 0,
            word_index: 0,
            bbox: [0, 0, 60, 40],
            score: 52,
            band: "developing",
            severity: "needs_attention",
            note: "Developing formation",
            casing_note: "Uppercase detected where lowercase expected",
          },
        ],
      },
    }),
  });
  assert.equal(casing?.patternId, "formation_casing_mismatch");

  const targetFallback = resolveWritingTip({
    criterion: "letter_formation",
    audience: "parent",
    band: "developing",
    targetText: "friendly frog",
  });
  assert.equal(targetFallback?.patternId, "formation_target_letters");
  assert.match(targetFallback?.tip ?? "", /'f'/);
});

test("deterministic seed keeps output stable and varies across different seeds", () => {
  const first = resolveWritingTip({
    criterion: "spacing",
    audience: "teacher",
    band: "developing",
    seed: "sub-alpha",
  });
  const repeat = resolveWritingTip({
    criterion: "spacing",
    audience: "teacher",
    band: "developing",
    seed: "sub-alpha",
  });
  assert.deepEqual(first, repeat);

  const uniqueTips = new Set(
    ["s1", "s2", "s3", "s4", "s5", "s6", "s7", "s8", "s9", "s10"].map(
      (seed) =>
        resolveWritingTip({
          criterion: "spacing",
          audience: "teacher",
          band: "developing",
          seed,
        })?.tip
    )
  );
  assert.ok(uniqueTips.size >= 2, "Expected multiple phrasing variants across seeds");
});

test("resists NaN, undefined, malformed overlay, and resolves labels cleanly", () => {
  const safe = resolveWritingTip({
    criterion: "slant",
    audience: "teacher",
    band: "developing",
    measurement: { slant_mean: Number.NaN, slant_std: Number.POSITIVE_INFINITY },
    overlay: /** @type {any} */ ({ slant: { annotations: null } }),
  });
  assert.ok(safe);
  assert.doesNotMatch(safe.tip, /NaN|undefined/);

  assert.equal(resolveCriterionKeyFromLabel("Slant Angle"), "slant");
  assert.equal(resolveCriterionKeyFromLabel("Slant"), "slant");
  assert.equal(resolveCriterionKeyFromLabel("Letter Formation"), "letter_formation");
  assert.equal(resolveCriterionKeyFromLabel("Unknown"), null);

  assert.deepEqual(
    extractWritingTipMeasurement({
      slant_mean: 12.5,
      slant_std: null,
      word_spacing_mean: Number.NaN,
      size_consistency_mean: "0.95",
    }),
    {
      slant_mean: 12.5,
      slant_std: null,
      word_spacing_mean: null,
      word_spacing_std: null,
      letter_spacing_mean: null,
      letter_spacing_std: null,
      baseline_deviation_mean: null,
      baseline_deviation_std: null,
      size_consistency_mean: 0.95,
      size_consistency_std: null,
      letter_formation_mean: null,
      letter_formation_std: null,
    }
  );
  assert.equal(extractWritingTipMeasurement(null), null);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run (from `frontend/`): `node --test lib/utils/writing-tips.test.mjs`
Expected: FAIL with `ERR_MODULE_NOT_FOUND` for `./writing-tips.ts`.

- [ ] **Step 3: Implement `frontend/lib/utils/writing-tips.ts`**

Create `frontend/lib/utils/writing-tips.ts` with full zero-runtime-import implementation matching all patterns and thresholds in Spec §3–§4:

```ts
import type { CriterionKey, ScoreBand } from "./scoring";
import type {
  DiagnosticOverlayData,
  BaselineAnnotation,
  SpacingAnnotation,
  SizeAnnotation,
  SlantAnnotation,
  FormationAnnotation,
} from "../../components/shared/diagnostic-overlay/types";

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
  seed?: string | null;
}

export interface ResolvedWritingTip {
  tip: string;
  observation: string | null;
  patternId: string;
  tone: WritingTipTone;
}

// Thresholds aligned with backend/app/diagnostic/rules.py and frontend/lib/utils/scoring.ts
const BASELINE_DRIFT_THRESHOLD = 0.1;
const WORD_GAP_MIN_RATIO = 1.2;
const WORD_GAP_MAX_RATIO = 3.0;
const WORD_GAP_STD_UNEVEN = 0.8;
const LETTER_GAP_MIN_RATIO = 0.25;
const LETTER_GAP_MAX_RATIO = 0.65;
const SIZE_RATIO_MIN = 0.75;
const SIZE_RATIO_MAX = 1.25;
const SIZE_STD_MIXED = 0.2;
const SLANT_MIN_DEG = -5.0;
const SLANT_MAX_DEG = 30.0;
const SLANT_UPRIGHT_MAX_DEG = 4.0;
const SLANT_STD_INCONSISTENT = 8.0;
const LETTER_ZONE_WEAK_CONFIDENCE = 0.7;

const LABEL_TO_CRITERION_KEY: Record<string, CriterionKey> = {
  "letter formation": "letter_formation",
  letter_formation: "letter_formation",
  "size consistency": "size_consistency",
  size_consistency: "size_consistency",
  spacing: "spacing",
  "slant angle": "slant",
  slant: "slant",
  "baseline alignment": "baseline_alignment",
  baseline_alignment: "baseline_alignment",
};

const PRIORITY_CURSIVE_LETTERS = [
  "f",
  "g",
  "b",
  "r",
  "s",
  "k",
  "z",
  "q",
  "d",
  "l",
  "o",
  "v",
  "w",
  "e",
  "a",
] as const;

const CURSIVE_LETTER_CUES: Record<string, { teacher: string; parent: string }> = {
  a: {
    teacher: "close the lowercase 'a' oval completely before pulling down the right stem.",
    parent: "close the little oval on 'a' all the way before coming back down to the line.",
  },
  b: {
    teacher: "round the bottom of 'b', rise to the dotted midline, and finish with a crisp high checkstroke.",
    parent: "round the bottom of 'b' up to the dotted middle line, then add a small flick to join the next letter.",
  },
  c: {
    teacher: "keep the back curve of 'c' rounded and slanted forward without flattening the side.",
    parent: "give 'c' a smooth, rounded curve instead of a flat or pointy back.",
  },
  d: {
    teacher: "close the oval on 'd', retrace cleanly up to the headline, and pull straight back down on the same slant.",
    parent: "close the round belly of 'd' first, then trace straight up tall and back down the same track.",
  },
  e: {
    teacher: "keep the eye of lowercase 'e' open and clearly visible so it does not collapse into a closed stroke.",
    parent: "keep the little loop inside 'e' open so it doesn't squeeze shut into a single line.",
  },
  f: {
    teacher: "turn the lower loop of 'f' to the right of the downstroke and tie back at the baseline before exiting.",
    parent: "bring the bottom loop of 'f' forward to meet the line cleanly before moving into the next letter.",
  },
  g: {
    teacher: "cross the lower loop of 'g' precisely at the baseline so the exit stroke joins smoothly.",
    parent: "make the tail of 'g' cross back right on the bottom line so the next letter connects neatly.",
  },
  h: {
    teacher: "hit the dotted midline with a rounded arch after the tall stem, matching the rhythm of 'm' and 'n'.",
    parent: "after the tall loop of 'h', make a cozy rounded hump that touches the dotted middle line.",
  },
  i: {
    teacher: "keep the pencil down through the word and add the dot on 'i' only after completing the connected strokes.",
    parent: "finish writing the whole word first, then go back to add the dot on 'i'.",
  },
  j: {
    teacher: "keep the descender loop of 'j' slender and parallel to the main forward slant.",
    parent: "keep the tail of 'j' slim and tilted at the same angle as the other letters.",
  },
  k: {
    teacher: "keep the small tuck loop of 'k' compact right beneath the dotted midline before kicking down to the baseline.",
    parent: "tuck the little loop of 'k' neatly under the dotted middle line before sliding down to the bottom line.",
  },
  l: {
    teacher: "extend lowercase 'l' all the way to the top headline so it stays distinct from 'e'.",
    parent: "stretch 'l' tall up to the top line so it's easy to tell apart from a short 'e'.",
  },
  m: {
    teacher: "pace three even, rounded humps on 'm' that all touch the dotted midline.",
    parent: "count three smooth, even humps on 'm' that each kiss the dotted middle line.",
  },
  n: {
    teacher: "keep both peaks of 'n' softly rounded at the dotted midline with equal width.",
    parent: "make two smooth, equal humps on 'n' right up to the dotted middle line.",
  },
  o: {
    teacher: "join lowercase 'o' from the top midline with a small checkstroke instead of dropping back to the baseline.",
    parent: "connect 'o' from the top near the dotted line rather than dropping down to the bottom line.",
  },
  p: {
    teacher: "loop the stem of 'p' smoothly below the baseline before rising into a rounded midline bowl.",
    parent: "let the stem of 'p' dip under the line, then come back up to form a tidy round belly.",
  },
  q: {
    teacher: "turn the lower loop of 'q' to the right of the stem and finish with an upward baseline exit.",
    parent: "curve the bottom tail of 'q' forward to the right before lifting into the next letter.",
  },
  r: {
    teacher: "give lowercase 'r' a short, distinct shoulder at the dotted midline before dipping down to the baseline.",
    parent: "give 'r' a tiny flat shoulder at the dotted middle line before sliding down to the bottom line.",
  },
  s: {
    teacher: "curve the belly of 's' out clearly and touch back at the baseline before extending the exit stroke.",
    parent: "give 's' a nice rounded belly that touches the bottom line before moving on.",
  },
  t: {
    teacher: "cross 't' cleanly just above the dotted midline after finishing the connected word.",
    parent: "write the whole word smoothly first, then come back to cross 't' just above the dotted line.",
  },
  u: {
    teacher: "keep the base of 'u' a rounded cup along the baseline so it stays distinct from 'v'.",
    parent: "make the bottom of 'u' look like a rounded cup resting on the line.",
  },
  v: {
    teacher: "come up from the baseline to the midline on 'v' and finish with a small high checkstroke.",
    parent: "bring 'v' up to the dotted middle line and add a tiny flick at the top to connect.",
  },
  w: {
    teacher: "keep both valleys of 'w' even along the baseline before finishing with a high midline join.",
    parent: "make the two cups of 'w' the same size before adding the little top connector.",
  },
  x: {
    teacher: "cross lowercase 'x' cleanly at the midpoint between the dotted midline and baseline after completing the word.",
    parent: "add the crossing line on 'x' right through its middle once the word is finished.",
  },
  y: {
    teacher: "rise back up to the dotted midline on 'y' before slanting under the baseline into the lower loop.",
    parent: "bring the cup of 'y' up to the dotted middle line before dipping down into its tail.",
  },
  z: {
    teacher: "keep the pen down from the midline shoulder of 'z' through the lower loop and sweep back across the baseline.",
    parent: "keep the pencil moving smoothly from the top hump of 'z' right into its bottom loop.",
  },
};

function finiteNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

function deriveBandFromScore(score: number | null | undefined): ScoreBand | null {
  const num = finiteNumber(score);
  if (num === null) return null;
  if (num >= 75) return "excellent";
  if (num >= 50) return "satisfactory";
  if (num >= 25) return "developing";
  return "needs_improvement";
}

function hashString(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function pickVariant(variants: readonly string[], seed: string | null | undefined, salt: string): string {
  if (variants.length === 0) return "";
  if (!seed || variants.length === 1) return variants[0];
  const idx = hashString(`${seed}:${salt}`) % variants.length;
  return variants[idx];
}

function formatLetterList(letters: string[]): string {
  const quoted = letters.map((ch) => `'${ch}'`);
  if (quoted.length === 0) return "";
  if (quoted.length === 1) return quoted[0];
  if (quoted.length === 2) return `${quoted[0]} and ${quoted[1]}`;
  return `${quoted.slice(0, -1).join(", ")}, and ${quoted[quoted.length - 1]}`;
}

function isArray<T>(val: unknown): val is T[] {
  return Array.isArray(val);
}

export function resolveCriterionKeyFromLabel(label: string | null | undefined): CriterionKey | null {
  if (!label) return null;
  return LABEL_TO_CRITERION_KEY[label.trim().toLowerCase()] ?? null;
}

export function getWritingTipLabel(tone: WritingTipTone): string {
  return tone === "reinforcement" ? "Keep it up:" : "Writing tip:";
}

export function extractWritingTipMeasurement(
  raw: Record<string, unknown> | null | undefined
): WritingTipMeasurementInput | null {
  if (!raw || typeof raw !== "object") return null;
  const parsed: WritingTipMeasurementInput = {
    slant_mean: finiteNumber(raw.slant_mean),
    slant_std: finiteNumber(raw.slant_std),
    word_spacing_mean: finiteNumber(raw.word_spacing_mean),
    word_spacing_std: finiteNumber(raw.word_spacing_std),
    letter_spacing_mean: finiteNumber(raw.letter_spacing_mean),
    letter_spacing_std: finiteNumber(raw.letter_spacing_std),
    baseline_deviation_mean: finiteNumber(raw.baseline_deviation_mean),
    baseline_deviation_std: finiteNumber(raw.baseline_deviation_std),
    size_consistency_mean: finiteNumber(raw.size_consistency_mean),
    size_consistency_std: finiteNumber(raw.size_consistency_std),
    letter_formation_mean: finiteNumber(raw.letter_formation_mean),
    letter_formation_std: finiteNumber(raw.letter_formation_std),
  };
  const hasAny = Object.values(parsed).some((v) => v !== null);
  return hasAny ? parsed : null;
}

function resolveBaselineTip(
  ctx: WritingTipContext,
  effectiveBand: ScoreBand | null
): ResolvedWritingTip {
  const { audience, overlay, measurement, seed } = ctx;
  const annotations: BaselineAnnotation[] = isArray<BaselineAnnotation>(overlay?.baseline?.annotations)
    ? overlay.baseline.annotations
    : [];
  const baselineYs = isArray<number>(overlay?.baseline?.guide_lines?.baseline_y)
    ? overlay.baseline.guide_lines.baseline_y
    : [];
  const flagged = annotations.filter((a) => a && a.severity === "needs_attention");
  const devMean = finiteNumber(measurement?.baseline_deviation_mean);

  const isUnscoredOnTarget =
    effectiveBand === null &&
    annotations.length > 0 &&
    flagged.length === 0 &&
    (devMean === null || devMean <= BASELINE_DRIFT_THRESHOLD);

  if (effectiveBand === "excellent" || isUnscoredOnTarget) {
    const tip = pickVariant(
      audience === "teacher"
        ? [
            "Letters sit steadily along the baseline — ready to maintain this control across longer multi-line sentences.",
            "Strong baseline grounding throughout — encourage keeping the same anchor as writing speed increases.",
          ]
        : [
            "Great job keeping letters neatly parked on the bottom line! Celebrate this steady control on longer words.",
            "Letters rested smoothly along the line — keep encouraging this relaxed, steady pace on new sheets.",
          ],
      seed,
      "baseline_excellent"
    );
    return {
      tip,
      observation:
        annotations.length > 0 && flagged.length === 0
          ? `All ${annotations.length} measured ${annotations.length === 1 ? "word sits" : "words sit"} steadily on the baseline.`
          : null,
      patternId: "baseline_excellent",
      tone: "reinforcement",
    };
  }

  let aboveCount = 0;
  let belowCount = 0;
  for (const item of flagged) {
    const lineBaseline =
      typeof item.line_index === "number" && item.line_index >= 0 && item.line_index < baselineYs.length
        ? finiteNumber(baselineYs[item.line_index])
        : null;
    const measuredY = finiteNumber(item.measured_y);
    if (lineBaseline !== null && measuredY !== null && measuredY !== lineBaseline) {
      if (measuredY < lineBaseline) aboveCount += 1;
      else belowCount += 1;
    } else if (typeof item.note === "string") {
      const lower = item.note.toLowerCase();
      if (lower.includes("above")) aboveCount += 1;
      else if (lower.includes("below")) belowCount += 1;
    }
  }

  const totalWords = annotations.length;
  const flaggedCount = flagged.length;

  if (aboveCount > 0 && (belowCount === 0 || aboveCount >= belowCount * 2)) {
    const obs =
      totalWords > 0
        ? `${aboveCount} of ${totalWords} ${totalWords === 1 ? "word floats" : "words float"} above the baseline.`
        : null;
    const tip = pickVariant(
      audience === "teacher"
        ? [
            "Cue the student to land every downstroke on the solid baseline before lifting into the exit stroke.",
            "Highlight the baseline with a colored marker and prompt a brief touchdown on the line at the bottom of each letter.",
          ]
        : [
            "A few words floated slightly above the bottom line. Try tracing the baseline with a bright highlighter so your child can 'park' every letter right on it.",
            "Some letters hovered above the line — encourage bringing each letter's bottom all the way down to touch the solid line before moving on.",
          ],
      seed,
      "baseline_drifting_above"
    );
    return { tip, observation: obs, patternId: "baseline_drifting_above", tone: "coaching" };
  }

  if (belowCount > 0 && (aboveCount === 0 || belowCount >= aboveCount * 2)) {
    const obs =
      totalWords > 0
        ? `${belowCount} of ${totalWords} ${totalWords === 1 ? "word dips" : "words dip"} below the baseline.`
        : null;
    const tip = pickVariant(
      audience === "teacher"
        ? [
            "Cue stopping short letter bases firmly on the baseline so only true descenders (g, j, p, q, y, z) drop underneath.",
            "Use a folded index card right under the baseline during warm-ups to give a tactile stop against sagging letters.",
          ]
        : [
            "A few letters dipped beneath the bottom line. Practice resting letter bottoms right on the line so only 'tail' letters (like g, y, and p) drop under.",
            "Some words sagged below the line — try placing a straight bookmark just under the line during warm-up so your child can feel where letters stop.",
          ],
      seed,
      "baseline_drifting_below"
    );
    return { tip, observation: obs, patternId: "baseline_drifting_below", tone: "coaching" };
  }

  if (aboveCount > 0 && belowCount > 0) {
    const obs =
      totalWords > 0
        ? `${flaggedCount} of ${totalWords} words drift both above and below the baseline.`
        : null;
    const tip = pickVariant(
      audience === "teacher"
        ? [
            "Slow writing pace slightly and have the student trace the baseline visually before starting each new word.",
            "Break practice into single words, checking that both the first and final letters stay anchored to the solid ruling.",
          ]
        : [
            "Words moved a bit above and below the line. Slow down together and trace along the bottom line with a finger before writing each word.",
            "Letters wandered off the line in a few spots — pause at the start of each word to place the very first letter right on the bottom line.",
          ],
      seed,
      "baseline_drifting_mixed"
    );
    return { tip, observation: obs, patternId: "baseline_drifting_mixed", tone: "coaching" };
  }

  if (flaggedCount > 0 || (devMean !== null && devMean > BASELINE_DRIFT_THRESHOLD)) {
    const pct = devMean !== null ? Math.round(Math.abs(devMean) * 100) : null;
    const obs =
      pct !== null
        ? `Average baseline drift is ${pct}% of midline height.`
        : flaggedCount > 0
          ? `${flaggedCount} ${flaggedCount === 1 ? "word drifts" : "words drift"} from the baseline.`
          : null;
    const tip = pickVariant(
      audience === "teacher"
        ? [
            "Focus on landing the first and last letters of every word squarely on the bottom ruling line.",
            "Reinforce steady baseline touchdown with bold-ruled warm-up lines before full-sentence practice.",
          ]
        : [
            "Encourage pausing briefly at the start of each word to place the first letter squarely on the bottom line.",
            "Practice on paper with a bold bottom line so your child can easily spot where each letter should rest.",
          ],
      seed,
      "baseline_high_drift"
    );
    return { tip, observation: obs, patternId: "baseline_high_drift", tone: "coaching" };
  }

  const bandKey = effectiveBand ?? "developing";
  const bandTips: Record<Exclude<ScoreBand, "excellent">, Record<WritingTipAudience, readonly string[]>> = {
    needs_improvement: {
      teacher: [
        "Start with highlighted baseline strips and slow letter-by-letter landings before writing connected words.",
        "Model resting each cursive downstroke on a bold bottom guideline before moving across the page.",
      ],
      parent: [
        "Highlight the bottom line with a bright marker so your child has a clear target to rest every letter on.",
        "Take it one short word at a time, cheering whenever letters sit right on the bottom line.",
      ],
    },
    developing: {
      teacher: [
        "Watch for words that drift at the ends of strokes — cue a quick check on the baseline before each new word.",
        "Have the student slide their non-writing hand across the page to keep the baseline anchored as words get longer.",
      ],
      parent: [
        "Encourage resting every letter securely along the solid baseline before moving to the next word.",
        "Have your child gently slide the paper as they write so their hand stays lined up with the bottom line.",
      ],
    },
    satisfactory: {
      teacher: [
        "Baseline control is mostly steady — polish small drifts on final exit strokes and multi-syllable words.",
        "Prompt a quick scan at the end of each line to spot any single letter that floated or dipped.",
      ],
      parent: [
        "Letters stay on the line most of the time! A gentle reminder to land the last letter of each word will make it even neater.",
        "Nice steady line control — keep practicing keeping longer words just as grounded as short ones.",
      ],
    },
  };

  return {
    tip: pickVariant(bandTips[bandKey][audience], seed, `baseline_band_${bandKey}`),
    observation: null,
    patternId: `baseline_band_${bandKey}`,
    tone: "coaching",
  };
}

function resolveSpacingTip(
  ctx: WritingTipContext,
  effectiveBand: ScoreBand | null
): ResolvedWritingTip | null {
  const { audience, overlay, measurement, seed } = ctx;
  const spacingOverlay = overlay?.spacing;
  const annotations: SpacingAnnotation[] = isArray<SpacingAnnotation>(spacingOverlay?.annotations)
    ? spacingOverlay.annotations
    : [];

  if (spacingOverlay?.not_applicable_reason && annotations.length === 0) {
    return null;
  }

  const flagged = annotations.filter((a) => a && a.severity === "needs_attention");
  const wordMean = finiteNumber(measurement?.word_spacing_mean);
  const wordStd = finiteNumber(measurement?.word_spacing_std);
  const letterMean = finiteNumber(measurement?.letter_spacing_mean);

  const isUnscoredOnTarget =
    effectiveBand === null &&
    annotations.length > 0 &&
    flagged.length === 0 &&
    (wordMean === null || (wordMean >= WORD_GAP_MIN_RATIO && wordMean <= WORD_GAP_MAX_RATIO)) &&
    (letterMean === null || (letterMean >= LETTER_GAP_MIN_RATIO && letterMean <= LETTER_GAP_MAX_RATIO));

  if (effectiveBand === "excellent" || isUnscoredOnTarget) {
    const tip = pickVariant(
      audience === "teacher"
        ? [
            "Word and letter spacing is balanced and easy to read — ready to maintain this rhythm across full paragraphs.",
            "Consistent inter-word pacing throughout — encourage sustaining this flow during independent writing.",
          ]
        : [
            "Spaces between words are neat and easy to read! Keep celebrating this comfortable writing rhythm.",
            "Wonderful, even spacing — your child is ready to keep this same flow on longer sentences.",
          ],
      seed,
      "spacing_excellent"
    );
    return {
      tip,
      observation:
        annotations.length > 0 && flagged.length === 0
          ? `All ${annotations.length} measured word ${annotations.length === 1 ? "gap is" : "gaps are"} well-proportioned.`
          : null,
      patternId: "spacing_excellent",
      tone: "reinforcement",
    };
  }

  const tightGaps = flagged.filter((a) => {
    const r = finiteNumber(a.gap_ratio);
    return r !== null && r < WORD_GAP_MIN_RATIO;
  });
  const wideGaps = flagged.filter((a) => {
    const r = finiteNumber(a.gap_ratio);
    return r !== null && r > WORD_GAP_MAX_RATIO;
  });

  if (
    (tightGaps.length > 0 && wideGaps.length > 0) ||
    (flagged.length > 0 && wordStd !== null && wordStd >= WORD_GAP_STD_UNEVEN)
  ) {
    const obs = `Word gaps vary between tight and wide across the line (${flagged.length} uneven ${flagged.length === 1 ? "gap" : "gaps"}).`;
    const tip = pickVariant(
      audience === "teacher"
        ? [
            "Model one consistent letter-'o' or fingertip visual spacer after every word so gaps stay uniform from start to finish.",
            "Have the student lightly dot where each new word starts before writing to build a steady inter-word rhythm.",
          ]
        : [
            "Spaces between words were small in some places and wide in others. Practice placing one fingertip right after each finished word for a steady rhythm.",
            "Word gaps varied across the line — using a small popsicle stick or fingertip spacer between every word helps even them out.",
          ],
      seed,
      "spacing_word_gaps_uneven"
    );
    return { tip, observation: obs, patternId: "spacing_word_gaps_uneven", tone: "coaching" };
  }

  if (tightGaps.length > 0 || (wordMean !== null && wordMean < WORD_GAP_MIN_RATIO)) {
    const ratioLabel = wordMean !== null ? `${wordMean.toFixed(1)}× midline height` : null;
    const obs =
      tightGaps.length > 0
        ? `${tightGaps.length} word ${tightGaps.length === 1 ? "gap is" : "gaps are"} crowded${ratioLabel ? ` (avg ${ratioLabel})` : ""}.`
        : `Word spacing averages ${ratioLabel}, below the target range.`;
    const tip = pickVariant(
      audience === "teacher"
        ? [
            "Cue a clear one-finger or one-letter-'o' pause after finishing each word to prevent words from running together.",
            "Have the student lift the pencil briefly and place a fingertip spacer before starting the next word.",
          ]
        : [
            "Words sat a little close together on this sheet. Use your child's index finger as an easy visual spacer between separate words.",
            "Try leaving enough room for one finger between each word so every cursive word stands out clearly.",
          ],
      seed,
      "spacing_word_gaps_tight"
    );
    return { tip, observation: obs, patternId: "spacing_word_gaps_tight", tone: "coaching" };
  }

  if (wideGaps.length > 0 || (wordMean !== null && wordMean > WORD_GAP_MAX_RATIO)) {
    const ratioLabel = wordMean !== null ? `${wordMean.toFixed(1)}× midline height` : null;
    const obs =
      wideGaps.length > 0
        ? `${wideGaps.length} word ${wideGaps.length === 1 ? "gap is" : "gaps are"} noticeably wide${ratioLabel ? ` (avg ${ratioLabel})` : ""}.`
        : `Word spacing averages ${ratioLabel}, wider than target.`;
    const tip = pickVariant(
      audience === "teacher"
        ? [
            "Have the student place just one fingertip right after the final exit stroke instead of leaving wide breaks between words.",
            "Cue starting the next word roughly one lowercase-'o' width after the previous word's tail to keep sentences cohesive.",
          ]
        : [
            "Spaces between words were a bit wide this time. Place just one fingertip right after a finished word to show where the next word begins.",
            "Words drifted far apart — a quick one-finger check right next to the last letter helps keep sentences cozy and easy to read.",
          ],
      seed,
      "spacing_word_gaps_wide"
    );
    return { tip, observation: obs, patternId: "spacing_word_gaps_wide", tone: "coaching" };
  }

  if (letterMean !== null && letterMean < LETTER_GAP_MIN_RATIO) {
    const obs = `Inter-letter connectors average ${letterMean.toFixed(2)}× midline height (slightly cramped).`;
    const tip = pickVariant(
      audience === "teacher"
        ? [
            "Practice slightly longer, relaxed horizontal exit strokes so adjacent letters inside words have room to breathe.",
            "Slow down inside connected words and cue a smooth swing between letters rather than stacking stems tightly.",
          ]
        : [
            "Letters inside words were squeezed a bit close together. Encourage slightly longer connecting tails between letters so each shape stays clear.",
            "Remind your child to give each letter a little breathing room inside a word by stretching the connecting stroke gently.",
          ],
      seed,
      "spacing_letter_gaps_tight"
    );
    return { tip, observation: obs, patternId: "spacing_letter_gaps_tight", tone: "coaching" };
  }

  if (letterMean !== null && letterMean > LETTER_GAP_MAX_RATIO) {
    const obs = `Inter-letter connectors average ${letterMean.toFixed(2)}× midline height (stretched).`;
    const tip = pickVariant(
      audience === "teacher"
        ? [
            "Keep cursive connector strokes compact (roughly one narrow letter width) so letters stay visually grouped inside each word.",
            "Cue shorter exit tails between letters while reserving wider pauses strictly for gaps between words.",
          ]
        : [
            "Connecting lines between letters stretched a bit wide. Practice keeping letters cozy inside each word and saving bigger spaces for between words.",
            "Help your child make shorter connecting tails between letters so each word stays neatly grouped together.",
          ],
      seed,
      "spacing_letter_gaps_wide"
    );
    return { tip, observation: obs, patternId: "spacing_letter_gaps_wide", tone: "coaching" };
  }

  const bandKey = effectiveBand ?? "developing";
  const bandTips: Record<Exclude<ScoreBand, "excellent">, Record<WritingTipAudience, readonly string[]>> = {
    needs_improvement: {
      teacher: [
        "Use a physical finger spacer or spacing strip after every word until the visual gap becomes automatic.",
        "Practice writing short two-word pairs with a small pencil dot marking each new word's starting point.",
      ],
      parent: [
        "Use your child's index finger or a craft stick between words so spacing feels simple and concrete.",
        "Practice two short words at a time, leaving a cozy finger space right between them.",
      ],
    },
    developing: {
      teacher: [
        "Aim for roughly one letter width between words and compact, steady connectors inside each word.",
        "Cue a quick visual check after each finished word so spacing stays even across the entire line.",
      ],
      parent: [
        "Use a quick one-finger check between words to build an even, comfortable writing rhythm.",
        "Remind your child to keep letters cozy inside words and leave a clear little space before the next word.",
      ],
    },
    satisfactory: {
      teacher: [
        "Spacing is mostly even — refine minor rhythm changes near the right margin of the page.",
        "Encourage keeping the same inter-word gap on the last two words of a line without squeezing.",
      ],
      parent: [
        "Spacing looks mostly even! Remind your child not to squish words when getting close to the edge of the page.",
        "Nice readable rhythm — keeping the same steady space on longer sentences will make it shine.",
      ],
    },
  };

  return {
    tip: pickVariant(bandTips[bandKey][audience], seed, `spacing_band_${bandKey}`),
    observation: null,
    patternId: `spacing_band_${bandKey}`,
    tone: "coaching",
  };
}

function resolveSizeTip(
  ctx: WritingTipContext,
  effectiveBand: ScoreBand | null
): ResolvedWritingTip {
  const { audience, overlay, measurement, seed } = ctx;
  const annotations: SizeAnnotation[] = isArray<SizeAnnotation>(overlay?.size?.annotations)
    ? overlay.size.annotations
    : [];
  const flagged = annotations.filter((a) => a && a.severity === "needs_attention");
  const sizeMean = finiteNumber(measurement?.size_consistency_mean);
  const sizeStd = finiteNumber(measurement?.size_consistency_std);

  const isUnscoredOnTarget =
    effectiveBand === null &&
    annotations.length > 0 &&
    flagged.length === 0 &&
    (sizeMean === null || (sizeMean >= SIZE_RATIO_MIN && sizeMean <= SIZE_RATIO_MAX)) &&
    (sizeStd === null || sizeStd < SIZE_STD_MIXED);

  if (effectiveBand === "excellent" || isUnscoredOnTarget) {
    const tip = pickVariant(
      audience === "teacher"
        ? [
            "Letter x-height stays uniform across the 3-line ruling — ready to keep these proportions steady at natural writing speed.",
            "Strong size distinction between short and tall letters — encourage carrying this consistency onto narrower-ruled paper.",
          ]
        : [
            "Letter sizes are neat and consistent across the guidelines! Celebrate how clearly short and tall letters stand apart.",
            "Wonderful control of letter height — your child is ready to keep this steady proportion on new words.",
          ],
      seed,
      "size_excellent"
    );
    return {
      tip,
      observation:
        annotations.length > 0 && flagged.length === 0
          ? `All ${annotations.length} measured ${annotations.length === 1 ? "word matches" : "words match"} guideline height.`
          : null,
      patternId: "size_excellent",
      tone: "reinforcement",
    };
  }

  const tallWords = flagged.filter((a) => {
    const r = finiteNumber(a.size_ratio);
    return r !== null && r > SIZE_RATIO_MAX;
  });
  const smallWords = flagged.filter((a) => {
    const r = finiteNumber(a.size_ratio);
    return r !== null && r < SIZE_RATIO_MIN;
  });

  if (
    (tallWords.length > 0 && smallWords.length > 0) ||
    (sizeStd !== null && sizeStd >= SIZE_STD_MIXED)
  ) {
    const obs =
      sizeStd !== null
        ? `Letter height varies noticeably across words (±${sizeStd.toFixed(2)}× midline height).`
        : "Some words overshoot the dotted midline while others fall short.";
    const tip = pickVariant(
      audience === "teacher"
        ? [
            "Drill short lowercase bodies (a, c, e, o, m, n) strictly between the baseline and dotted midline before mixing tall stems.",
            "Have the student trace a row of uniform lowercase 'e' and 'o' shapes to lock in a consistent midline ceiling.",
          ]
        : [
            "Some letters grew tall while others stayed small. Do a quick warm-up keeping short letters (like a, c, e, o) right up to the dotted middle line.",
            "Letter sizes shifted across the page — remind your child that short letters stop at the dashed middle line while tall letters reach the top.",
          ],
      seed,
      "size_mixed"
    );
    return { tip, observation: obs, patternId: "size_mixed", tone: "coaching" };
  }

  if (tallWords.length > 0 || (sizeMean !== null && sizeMean > SIZE_RATIO_MAX)) {
    const ratioLabel = sizeMean !== null ? `${sizeMean.toFixed(2)}×` : null;
    const obs =
      tallWords.length > 0
        ? `${tallWords.length} ${tallWords.length === 1 ? "word exceeds" : "words exceed"} the dotted midline${ratioLabel ? ` (avg ${ratioLabel})` : ""}.`
        : `Short letter bodies average ${ratioLabel} of midline height.`;
    const tip = pickVariant(
      audience === "teacher"
        ? [
            "Remind the student to cap short lowercase bodies (a, c, e, o, m, n) at the dotted midline so tall stems (b, d, h, l) stay clearly distinct.",
            "Highlight the lower zone between baseline and dotted midline so short letters stay tucked beneath the dashed line.",
          ]
        : [
            "Letters rose a bit above the dotted middle line. Gently remind your child that short letters stop at the dashed line and only tall letters reach the top.",
            "Try shading the bottom half of one practice line lightly so your child can see where short lowercase letters belong.",
          ],
      seed,
      "size_too_tall"
    );
    return { tip, observation: obs, patternId: "size_too_tall", tone: "coaching" };
  }

  if (smallWords.length > 0 || (sizeMean !== null && sizeMean < SIZE_RATIO_MIN)) {
    const ratioLabel = sizeMean !== null ? `${sizeMean.toFixed(2)}×` : null;
    const obs =
      smallWords.length > 0
        ? `${smallWords.length} ${smallWords.length === 1 ? "word falls" : "words fall"} short of the dotted midline${ratioLabel ? ` (avg ${ratioLabel})` : ""}.`
        : `Letter bodies average ${ratioLabel} of midline height.`;
    const tip = pickVariant(
      audience === "teacher"
        ? [
            "Encourage filling the full space from baseline up to the dotted midline and check for an overly tight pencil grip.",
            "Have the student practice larger, relaxed arm-guided loops that clearly touch both the baseline and dotted midline.",
          ]
        : [
            "Letters were a little smaller than the guidelines. Encourage relaxing the pencil grip and stretching short letters all the way up to kiss the dotted middle line.",
            "Help your child 'fill the lane' by bringing lowercase letters up to touch the dashed middle line.",
          ],
      seed,
      "size_too_small"
    );
    return { tip, observation: obs, patternId: "size_too_small", tone: "coaching" };
  }

  const bandKey = effectiveBand ?? "developing";
  const bandTips: Record<Exclude<ScoreBand, "excellent">, Record<WritingTipAudience, readonly string[]>> = {
    needs_improvement: {
      teacher: [
        "Practice inside clearly highlighted 3-line zones so short bodies stop at the dotted midline and tall stems reach the headline.",
        "Start with single short letters (a, c, e, o) touching both baseline and dotted midline before combining tall letters.",
      ],
      parent: [
        "Point out the three lines together: short letters reach the dotted middle line, and tall letters stretch up to the top line.",
        "Practice a few short letters in a row, aiming for every one to kiss the dotted middle line.",
      ],
    },
    developing: {
      teacher: [
        "Remind the student that lowercase bodies (a, c, e, o) should touch — not cross — the dotted midline consistently.",
        "Compare tall stems (b, d, h, l) against short bodies side-by-side to sharpen height contrast.",
      ],
      parent: [
        "Guide short letters to reach the dotted middle line without drifting up toward the top line.",
        "Encourage taking a breath between words so letter heights stay even from start to finish.",
      ],
    },
    satisfactory: {
      teacher: [
        "Proportions are mostly steady — refine height matching on mid-word vowels (a, e, o, u) so they stay uniform.",
        "Prompt a quick glance at tall ascenders (l, h, k) to ensure they reach full headline height consistently.",
      ],
      parent: [
        "Letter sizes are mostly even! A quick reminder to stretch tall letters like 'l' and 'h' up to the top line will polish it further.",
        "Great progress on even heights — keep practicing keeping short letters the same size inside longer words.",
      ],
    },
  };

  return {
    tip: pickVariant(bandTips[bandKey][audience], seed, `size_band_${bandKey}`),
    observation: null,
    patternId: `size_band_${bandKey}`,
    tone: "coaching",
  };
}

function resolveSlantTip(
  ctx: WritingTipContext,
  effectiveBand: ScoreBand | null
): ResolvedWritingTip {
  const { audience, overlay, measurement, seed } = ctx;
  const annotations: SlantAnnotation[] = isArray<SlantAnnotation>(overlay?.slant?.annotations)
    ? overlay.slant.annotations
    : [];
  const flagged = annotations.filter((a) => a && a.severity === "needs_attention");
  const slantMean = finiteNumber(measurement?.slant_mean);
  const slantStd = finiteNumber(measurement?.slant_std);

  const isUnscoredOnTarget =
    effectiveBand === null &&
    annotations.length > 0 &&
    flagged.length === 0 &&
    (slantMean === null || (slantMean >= SLANT_UPRIGHT_MAX_DEG && slantMean <= SLANT_MAX_DEG)) &&
    (slantStd === null || slantStd <= SLANT_STD_INCONSISTENT);

  if (effectiveBand === "excellent" || isUnscoredOnTarget) {
    const tip = pickVariant(
      audience === "teacher"
        ? [
            "Letter stems lean parallel at a smooth forward angle — ready to keep this slant steady when shifting wrist position across wider lines.",
            "Consistent forward slant throughout — reinforce keeping the same paper angle during independent writing.",
          ]
        : [
            "Wonderful, steady cursive slant! Keep using that same comfortable paper tilt on future worksheets.",
            "Letters lean smoothly in the same direction — great pen control to celebrate!",
          ],
      seed,
      "slant_excellent"
    );
    return {
      tip,
      observation:
        annotations.length > 0 && flagged.length === 0
          ? `All ${annotations.length} measured ${annotations.length === 1 ? "word maintains" : "words maintain"} a steady slant.`
          : null,
      patternId: "slant_excellent",
      tone: "reinforcement",
    };
  }

  const backwardWords = flagged.filter((a) => {
    const deg = finiteNumber(a.angle_deg);
    return deg !== null && deg < SLANT_MIN_DEG;
  });
  const steepWords = flagged.filter((a) => {
    const deg = finiteNumber(a.angle_deg);
    return deg !== null && deg > SLANT_MAX_DEG;
  });
  const inconsistentWords = flagged.filter(
    (a) =>
      typeof a.note === "string" &&
      (a.note.includes("Mixed stem directions") || a.note.includes("Irregular slant"))
  );

  if (backwardWords.length > 0 || (slantMean !== null && slantMean < SLANT_MIN_DEG)) {
    const degLabel = slantMean !== null ? `${slantMean.toFixed(1)}°` : null;
    const obs =
      backwardWords.length > 0
        ? `${backwardWords.length} ${backwardWords.length === 1 ? "word leans" : "words lean"} backward${degLabel ? ` (avg ${degLabel})` : ""}.`
        : `Stems lean backward at ${degLabel}.`;
    const tip = pickVariant(
      audience === "teacher"
        ? [
            "Rotate the worksheet ~20–30° on the desk (counterclockwise for right-handers, clockwise for left-handers) and cue pulling downstrokes straight toward the body.",
            "Check desk posture and paper tilt — angling the page slightly forward helps eliminate backhand pull without forcing the wrist.",
          ]
        : [
            "Letters are leaning slightly backward. Gently angling the practice paper on the table helps your child's wrist glide into a natural forward lean.",
            "Try tilting the bottom corner of the worksheet slightly so downstrokes naturally pull gently forward instead of tipping backward.",
          ],
      seed,
      "slant_backward"
    );
    return { tip, observation: obs, patternId: "slant_backward", tone: "coaching" };
  }

  if (steepWords.length > 0 || (slantMean !== null && slantMean > SLANT_MAX_DEG)) {
    const degLabel = slantMean !== null ? `${slantMean.toFixed(1)}°` : null;
    const obs =
      steepWords.length > 0
        ? `${steepWords.length} ${steepWords.length === 1 ? "word leans" : "words lean"} steeply forward${degLabel ? ` (avg ${degLabel})` : ""}.`
        : `Stems lean steeply forward at ${degLabel}.`;
    const tip = pickVariant(
      audience === "teacher"
        ? [
            "Reduce the paper tilt slightly and cue taller, more relaxed downstrokes aimed toward the ~10–15° cursive target.",
            "Slow writing speed briefly so downstrokes stay open and upright instead of collapsing sharply to the right.",
          ]
        : [
            "Letters leaned quite far forward this time. Straighten the paper angle just a little and try slightly slower, taller downstrokes.",
            "Encourage a relaxed pace — reducing the paper tilt a bit helps letters stand taller and easier to read.",
          ],
      seed,
      "slant_steep_forward"
    );
    return { tip, observation: obs, patternId: "slant_steep_forward", tone: "coaching" };
  }

  if (inconsistentWords.length > 0 || (slantStd !== null && slantStd > SLANT_STD_INCONSISTENT)) {
    const obs =
      inconsistentWords.length > 0
        ? `Stem angles shift within or across ${inconsistentWords.length} ${inconsistentWords.length === 1 ? "word" : "words"}.`
        : `Slant varies across the page (±${slantStd?.toFixed(1)}°).`;
    const tip = pickVariant(
      audience === "teacher"
        ? [
            "Practice slow parallel downstroke warm-ups (l-l-l-l, t-t-t-t) and cue sliding the paper left as the hand moves rather than pivoting the wrist.",
            "Draw two light parallel slant guide lines at the start of the row so the student can match stem direction across the whole word.",
          ]
        : [
            "Letter lean shifted from straight to tilted in spots. Remind your child to gently slide the paper over as they write across the line instead of twisting their wrist.",
            "Try a quick warm-up drawing a few parallel slanted lines together so the hand feels one steady rhythm before writing words.",
          ],
      seed,
      "slant_inconsistent"
    );
    return { tip, observation: obs, patternId: "slant_inconsistent", tone: "coaching" };
  }

  if (slantMean !== null && slantMean >= SLANT_MIN_DEG && slantMean < SLANT_UPRIGHT_MAX_DEG) {
    const obs = `Stems are nearly upright (${slantMean.toFixed(1)}°).`;
    const tip = pickVariant(
      audience === "teacher"
        ? [
            "Stems are nearly vertical — introduce a gentle paper tilt (~20°) to unlock a comfortable, flowing forward cursive slant.",
            "Model pulling downstrokes at a light forward angle (6°–15°) to make continuous letter joins feel smoother.",
          ]
        : [
            "Letters are standing almost straight up. Tilting the paper just a little on the table makes cursive connections smoother and gentler on the wrist.",
            "A small paper angle helps letters lean slightly forward, which makes cursive feel faster and easier to flow.",
          ],
      seed,
      "slant_too_upright"
    );
    return { tip, observation: obs, patternId: "slant_too_upright", tone: "coaching" };
  }

  const bandKey = effectiveBand ?? "developing";
  const bandTips: Record<Exclude<ScoreBand, "excellent">, Record<WritingTipAudience, readonly string[]>> = {
    needs_improvement: {
      teacher: [
        "Set a consistent paper tilt before writing and warm up with rows of parallel slanted downstrokes.",
        "Check wrist placement and remind the student to slide the page rather than twisting the hand mid-line.",
      ],
      parent: [
        "Slightly tilt the practice paper before starting so your child's wrist stays comfortable and relaxed.",
        "Warm up with a few gentle slanted strokes together so letters lean the same way.",
      ],
    },
    developing: {
      teacher: [
        "Angling the paper consistently on the desk helps keep downstrokes parallel across every word.",
        "Prompt slower, parallel pulls on tall letters (l, t, h, d) to anchor the rest of each word's slant.",
      ],
      parent: [
        "Keep the paper tilted at the same cozy angle and remind your child to slide the sheet gently across the line.",
        "Encourage smooth, steady strokes on tall letters like 'l' and 't' to guide the rest of the word's lean.",
      ],
    },
    satisfactory: {
      teacher: [
        "Slant is mostly uniform — watch for slight angle drift at the end of longer words as the wrist extends.",
        "Cue a brief paper slide halfway across the line to preserve the same forward lean to the right margin.",
      ],
      parent: [
        "Slant looks mostly steady! Sliding the paper slightly halfway across the line keeps the end of the row just as neat.",
        "Nice forward flow — keeping that same comfortable hand angle on longer words will polish it even more.",
      ],
    },
  };

  return {
    tip: pickVariant(bandTips[bandKey][audience], seed, `slant_band_${bandKey}`),
    observation: null,
    patternId: `slant_band_${bandKey}`,
    tone: "coaching",
  };
}

function extractWeakZoneLetters(annotations: FormationAnnotation[]): string[] {
  const lowestByChar = new Map<string, number>();
  for (const ann of annotations) {
    const zones = isArray(ann?.letter_zones) ? ann.letter_zones : [];
    for (const z of zones) {
      if (!z || typeof z.char !== "string") continue;
      const ch = z.char.trim().toLowerCase();
      if (!/^[a-z]$/.test(ch)) continue;
      const conf = finiteNumber(z.confidence);
      if (conf === null || conf >= LETTER_ZONE_WEAK_CONFIDENCE) continue;
      const existing = lowestByChar.get(ch);
      if (existing === undefined || conf < existing) {
        lowestByChar.set(ch, conf);
      }
    }
  }
  return [...lowestByChar.entries()]
    .sort((a, b) => a[1] - b[1])
    .slice(0, 3)
    .map(([ch]) => ch);
}

function extractTargetPriorityLetters(targetText: string | null | undefined): string[] {
  if (!targetText) return [];
  const lower = targetText.toLowerCase();
  const found: string[] = [];
  for (const ch of PRIORITY_CURSIVE_LETTERS) {
    if (lower.includes(ch) && !found.includes(ch)) {
      found.push(ch);
      if (found.length === 3) break;
    }
  }
  return found;
}

function resolveFormationTip(
  ctx: WritingTipContext,
  effectiveBand: ScoreBand | null
): ResolvedWritingTip {
  const { audience, overlay, targetText, seed } = ctx;
  const annotations: FormationAnnotation[] = isArray<FormationAnnotation>(
    overlay?.letter_formation?.annotations
  )
    ? overlay.letter_formation.annotations
    : [];
  const flagged = annotations.filter((a) => a && a.severity === "needs_attention");

  const isUnscoredOnTarget =
    effectiveBand === null && annotations.length > 0 && flagged.length === 0;

  if (effectiveBand === "excellent" || isUnscoredOnTarget) {
    const tip = pickVariant(
      audience === "teacher"
        ? [
            "Letter loops and cursive joins are clear and consistent — ready to build fluency across longer connected words.",
            "Strong stroke closure and letter clarity — encourage maintaining this form as sentence length grows.",
          ]
        : [
            "Clear, well-formed cursive letters across the page! Celebrate this great work and enjoy practicing longer words next.",
            "Lovely letter shapes and smooth connections — your child is building strong cursive confidence!",
          ],
      seed,
      "formation_excellent"
    );
    return {
      tip,
      observation:
        annotations.length > 0 && flagged.length === 0
          ? `All ${annotations.length} measured ${annotations.length === 1 ? "word shows" : "words show"} clear letter formation.`
          : null,
      patternId: "formation_excellent",
      tone: "reinforcement",
    };
  }

  const weakLetters = extractWeakZoneLetters(annotations);
  if (weakLetters.length > 0) {
    const list = formatLetterList(weakLetters);
    const primaryCue = CURSIVE_LETTER_CUES[weakLetters[0]]?.[audience];
    const obs = `Lowest stroke clarity detected on ${list}.`;
    const tip =
      audience === "teacher"
        ? primaryCue
          ? `Focus guided practice on ${list} — ${primaryCue}`
          : `Focus guided stroke practice on ${list} before writing full connected words.`
        : primaryCue
          ? `Try a quick warm-up on ${list} from this worksheet — ${primaryCue}`
          : `Try a quick, fun warm-up tracing ${list} together before writing the full word.`;
    return {
      tip,
      observation: obs,
      patternId: "formation_weak_letters",
      tone: "coaching",
    };
  }

  const casingFlag = annotations.find(
    (a) => typeof a?.casing_note === "string" && a.casing_note.trim().length > 0
  );
  if (casingFlag) {
    const obs = casingFlag.casing_note!.trim();
    const tip = pickVariant(
      audience === "teacher"
        ? [
            "Review capital vs. lowercase entry strokes and starting heights for the target words before re-practicing.",
            "Model where uppercase letters start at the headline versus lowercase cursive entry strokes from the baseline.",
          ]
        : [
            "Take a quick look together at which letters should be big capitals and which stay lowercase on this worksheet.",
            "Practice spotting capital letters at the start of words and keeping the rest lowercase.",
          ],
      seed,
      "formation_casing_mismatch"
    );
    return { tip, observation: obs, patternId: "formation_casing_mismatch", tone: "coaching" };
  }

  const bandKey = effectiveBand ?? "developing";
  if (bandKey === "needs_improvement" || bandKey === "developing") {
    const targetLetters = extractTargetPriorityLetters(targetText);
    if (targetLetters.length > 0) {
      const list = formatLetterList(targetLetters);
      const primaryCue = CURSIVE_LETTER_CUES[targetLetters[0]]?.[audience];
      const tip =
        audience === "teacher"
          ? primaryCue
            ? `Warm up on tricky cursive letters in this prompt (${list}) — ${primaryCue}`
            : `Warm up on tricky cursive letters in this prompt (${list}) using continuous strokes.`
          : primaryCue
            ? `Warm up with a few tricky letters from this worksheet (${list}) — ${primaryCue}`
            : `Practice tracing ${list} from this worksheet slowly with smooth, continuous strokes.`;
      return {
        tip,
        observation: null,
        patternId: "formation_target_letters",
        tone: "coaching",
      };
    }
  }

  const bandTips: Record<Exclude<ScoreBand, "excellent">, Record<WritingTipAudience, readonly string[]>> = {
    needs_improvement: {
      teacher: [
        "Start with large guided tracing of single cursive letters before joining full words, focusing on smooth continuous strokes.",
        "Model each letter's entry and exit stroke slowly without lifting the pencil inside loops.",
      ],
      parent: [
        "Spend a couple of calm minutes tracing individual cursive letters together before trying full words.",
        "Encourage slow, smooth strokes without rushing — muscle memory builds one letter at a time!",
      ],
    },
    developing: {
      teacher: [
        "Encourage continuous strokes without lifting the pencil inside letter loops and check full oval closures on a, d, g, and o.",
        "Have the student pause slightly at tricky connectors (b, o, v, w) to keep joins crisp and legible.",
      ],
      parent: [
        "Practice tracing tricky cursive loops with smooth, continuous pencil strokes before writing the full word.",
        "Encourage keeping the pencil moving smoothly through each word, then going back to dot 'i' and cross 't'.",
      ],
    },
    satisfactory: {
      teacher: [
        "Most letters are clearly formed — sharpen loop openings on 'e' and 'l' and crisp closures on 'a' and 'd'.",
        "Refine high-join exit strokes (b, o, v, w) so neighboring letters keep their distinct shapes.",
      ],
      parent: [
        "Most letters are clear and readable! Practicing tidy loops on 'e' and tall 'l' will make them look even sharper.",
        "Great foundation — taking an extra moment on tricky letter joins will make the writing shine.",
      ],
    },
  };

  return {
    tip: pickVariant(bandTips[bandKey][audience], seed, `formation_band_${bandKey}`),
    observation: null,
    patternId: `formation_band_${bandKey}`,
    tone: "coaching",
  };
}

export function resolveWritingTip(ctx: WritingTipContext): ResolvedWritingTip | null {
  if (ctx.notApplicable) return null;

  const effectiveBand = ctx.band ?? deriveBandFromScore(ctx.score);

  switch (ctx.criterion) {
    case "baseline_alignment":
      return resolveBaselineTip(ctx, effectiveBand);
    case "spacing":
      return resolveSpacingTip(ctx, effectiveBand);
    case "size_consistency":
      return resolveSizeTip(ctx, effectiveBand);
    case "slant":
      return resolveSlantTip(ctx, effectiveBand);
    case "letter_formation":
      return resolveFormationTip(ctx, effectiveBand);
  }
}
```

- [ ] **Step 4: Run unit tests and type-check**

Run (from `frontend/`):
```powershell
node --test lib/utils/writing-tips.test.mjs
npx tsc --noEmit
npx eslint lib/utils/writing-tips.ts
```
Expected: All tests PASS, `tsc --noEmit` exits 0, `eslint` exits 0.

- [ ] **Step 5: Commit**

```powershell
git add frontend/lib/utils/writing-tips.ts frontend/lib/utils/writing-tips.test.mjs
git commit -m "feat: add deterministic dynamic writing tips synthesis engine"
```

---

### Task 2: Parent & Diagnostics Hook Plumbing

**Files:**
- Modify: `frontend/lib/hooks/use-parent-data.ts:33-58,194-204,277-289,337-359`

**Interfaces:**
- Consumes: `extractWritingTipMeasurement`, `WritingTipMeasurementInput` from `../utils/writing-tips`.
- Produces:
  - `ChildLatestScores.measurement: WritingTipMeasurementInput | null`
  - `useSubmissionDiagnostics()` returns `{ guideLines: GuideLines | null; overlay: DiagnosticOverlayData | null; measurement: WritingTipMeasurementInput | null } | null`.

- [ ] **Step 1: Add import and extend `ChildLatestScores` interface in `frontend/lib/hooks/use-parent-data.ts`**

Add import near top of `frontend/lib/hooks/use-parent-data.ts`:
```ts
import {
  extractWritingTipMeasurement,
  type WritingTipMeasurementInput,
} from "../utils/writing-tips";
```
Add `measurement: WritingTipMeasurementInput | null;` to `ChildLatestScores`:
```ts
  guideLines: GuideLines | null;
  overlay: DiagnosticOverlayData | null;
  measurement: WritingTipMeasurementInput | null;
  canDelete?: boolean;
```

- [ ] **Step 2: Extend `measurement(...)` selects in `useChildLatestScores` and `useSubmissionDiagnostics`**

In `useChildLatestScores` (`frontend/lib/hooks/use-parent-data.ts:194-204`), update the `measurement(...)` select to:
```ts
          measurement(
            letter_formation_score,
            size_consistency_score,
            spacing_score,
            slant_score,
            baseline_alignment_score,
            composite_score,
            slant_mean,
            slant_std,
            word_spacing_mean,
            word_spacing_std,
            letter_spacing_mean,
            letter_spacing_std,
            baseline_deviation_mean,
            baseline_deviation_std,
            size_consistency_mean,
            size_consistency_std,
            letter_formation_mean,
            letter_formation_std,
            raw_output,
            overlay
          )
```
And include `measurement: extractWritingTipMeasurement(m as Record<string, unknown> | null),` in the returned `ChildLatestScores` object (around line 286).

In `useSubmissionDiagnostics` (`frontend/lib/hooks/use-parent-data.ts:345-357`), update the select and return value:
```ts
      const { data, error } = await supabase
        .from("measurement")
        .select(
          "raw_output, overlay, slant_mean, slant_std, word_spacing_mean, word_spacing_std, letter_spacing_mean, letter_spacing_std, baseline_deviation_mean, baseline_deviation_std, size_consistency_mean, size_consistency_std, letter_formation_mean, letter_formation_std"
        )
        .eq("submission_id", submissionId)
        .abortSignal(signal)
        .maybeSingle();
      if (error) throw new Error(error.message);
      if (!data) return { guideLines: null, overlay: null, measurement: null };
      return {
        guideLines: extractGuideLines(data),
        overlay: extractDiagnosticOverlay(data),
        measurement: extractWritingTipMeasurement(data as Record<string, unknown>),
      };
```

- [ ] **Step 3: Verify type-check and lint**

Run (from `frontend/`):
```powershell
npx tsc --noEmit
npx eslint lib/hooks/use-parent-data.ts
```
Expected: Both exit 0.

- [ ] **Step 4: Commit**

```powershell
git add frontend/lib/hooks/use-parent-data.ts
git commit -m "feat: include scalar CV measurements in parent and diagnostics hooks"
```

---

### Task 3: Teacher Submission Detail & Raw CV Metrics Integration

**Files:**
- Modify: `frontend/components/submissions/raw-measurements-table.tsx:1-76,395-526`
- Modify: `frontend/components/submissions/submission-detail-content.tsx:90-110,874-886,1310-1341,1495-1545,1623-1695,1750-1766`

**Interfaces:**
- Consumes: `resolveWritingTip`, `resolveCriterionKeyFromLabel`, `getWritingTipLabel` from `@/lib/utils/writing-tips`; `CriterionKey`, `ScoreBand` from `@/lib/utils/scoring`; `DiagnosticOverlayData` from `@/components/shared/diagnostic-overlay`.
- Produces: Dynamic teacher tips on `#criterion-diagnostic-guide`, Calibrated Assessment rows, Confirmed Manual Rubric rows, and `RawMeasurementsTable` mobile/tablet inline guide.

- [ ] **Step 1: Extend `RawMeasurementsTableProps` and wire dynamic tips in `frontend/components/submissions/raw-measurements-table.tsx`**

Import types and helpers at top of `frontend/components/submissions/raw-measurements-table.tsx`:
```ts
import type { DiagnosticOverlayData } from "@/components/shared/diagnostic-overlay";
import type { CriterionKey, ScoreBand } from "@/lib/utils/scoring";
import {
  getWritingTipLabel,
  resolveCriterionKeyFromLabel,
  resolveWritingTip,
} from "@/lib/utils/writing-tips";
```

Update `RawMeasurementsTableProps` and component signature:
```ts
export interface RawMeasurementsTableProps {
  measurement: Submission["measurement"];
  selectedCriterion: string | null;
  onSelectCriterion: (criterionName: string) => void;
  overlay?: DiagnosticOverlayData | null;
  bands?: Partial<Record<CriterionKey, ScoreBand | null>> | null;
  scores?: Partial<Record<CriterionKey, number | null>> | null;
  targetText?: string | null;
  submissionId?: string | null;
}

export function RawMeasurementsTable({
  measurement,
  selectedCriterion,
  onSelectCriterion,
  overlay,
  bands,
  scores,
  targetText,
  submissionId,
}: RawMeasurementsTableProps) {
```

Inside the `rawCriteria.map((c) => ...)` block (around lines 397-524), resolve the dynamic tip for the selected criterion:
```ts
          const criterionKey = resolveCriterionKeyFromLabel(c.name);
          const isUnavailable =
            (criterionKey === "spacing" && Boolean(overlay?.spacing?.not_applicable_reason)) ||
            (criterionKey === "slant" && measurement?.slant_mean == null && measurement?.raw_output != null);
          const dynamicTip =
            isSelected && criterionKey
              ? resolveWritingTip({
                  criterion: criterionKey,
                  audience: "teacher",
                  band: bands?.[criterionKey] ?? null,
                  score: scores?.[criterionKey] ?? null,
                  overlay: overlay ?? null,
                  measurement: measurement ?? null,
                  targetText: targetText ?? null,
                  notApplicable: isUnavailable,
                  seed: submissionId ?? null,
                })
              : null;
```
And render the mobile/tablet inline alert body (lines 506-523):
```tsx
              {isSelected && (activeCriterionInfo || dynamicTip) && (
                <Alert
                  id={inlineId}
                  role="region"
                  aria-label={`${c.name} writing tip`}
                  className="lg:hidden rounded-lg bg-primary/5 border-primary/25 p-2.5 text-xs animate-in fade-in-50 duration-150 motion-reduce:animate-none text-left"
                >
                  <AlertDescription className="flex flex-col gap-1 text-xs text-left [&>p:not(:last-child)]:mb-0">
                    <p className="text-foreground/85 leading-snug">
                      <strong className="font-semibold text-foreground">{c.name}:</strong>{" "}
                      {dynamicTip?.observation ?? activeCriterionInfo?.rubricGoal}
                    </p>
                    {dynamicTip && (
                      <p className="text-primary leading-snug">
                        <strong>{getWritingTipLabel(dynamicTip.tone)}</strong> {dynamicTip.tip}
                      </p>
                    )}
                  </AlertDescription>
                </Alert>
              )}
```

- [ ] **Step 2: Wire dynamic tips in `frontend/components/submissions/submission-detail-content.tsx`**

Import helpers at top of `frontend/components/submissions/submission-detail-content.tsx`:
```ts
import {
  getWritingTipLabel,
  resolveCriterionKeyFromLabel,
  resolveWritingTip,
} from "@/lib/utils/writing-tips";
```

Build a memoized helper right below `activeCriterionInfo` (around lines 875-885) for the active bands/scores and the selected desktop guide tip:
```ts
  const submissionBandsByKey = useMemo(
    () => ({
      letter_formation:
        hasCalibratedScores
          ? getBandFromScore(measurement?.letter_formation_score)
          : (submission.manual_score?.letter_formation_band ?? null),
      size_consistency:
        hasCalibratedScores
          ? getBandFromScore(measurement?.size_consistency_score)
          : (submission.manual_score?.size_consistency_band ?? null),
      spacing:
        hasCalibratedScores
          ? getBandFromScore(measurement?.spacing_score)
          : (submission.manual_score?.spacing_band ?? null),
      slant:
        hasCalibratedScores
          ? getBandFromScore(measurement?.slant_score)
          : (submission.manual_score?.slant_band ?? null),
      baseline_alignment:
        hasCalibratedScores
          ? getBandFromScore(measurement?.baseline_alignment_score)
          : (submission.manual_score?.baseline_alignment_band ?? null),
    }),
    [hasCalibratedScores, measurement, submission.manual_score]
  );

  const submissionScoresByKey = useMemo(
    () => ({
      letter_formation: measurement?.letter_formation_score ?? null,
      size_consistency: measurement?.size_consistency_score ?? null,
      spacing: measurement?.spacing_score ?? null,
      slant: measurement?.slant_score ?? null,
      baseline_alignment: measurement?.baseline_alignment_score ?? null,
    }),
    [measurement]
  );

  const activeCriterionDynamicTip = useMemo(() => {
    const key = resolveCriterionKeyFromLabel(selectedCriterion);
    if (!key) return null;
    const isNA =
      (key === "spacing" && Boolean(spacingNotApplicableReason)) ||
      (key === "slant" && Boolean(slantNotApplicableReason));
    return resolveWritingTip({
      criterion: key,
      audience: "teacher",
      band: submissionBandsByKey[key],
      score: submissionScoresByKey[key],
      overlay: diagnosticOverlay,
      measurement,
      targetText: submission.activity?.target_text ?? null,
      notApplicable: isNA,
      seed: submission.id,
    });
  }, [
    selectedCriterion,
    spacingNotApplicableReason,
    slantNotApplicableReason,
    submissionBandsByKey,
    submissionScoresByKey,
    diagnosticOverlay,
    measurement,
    submission.activity?.target_text,
    submission.id,
  ]);
```

Update `desktopGuideCard` (lines 1311-1339):
```tsx
                const desktopGuideCard =
                  isDesktopGuideRendered && activeCriterionInfo ? (
                    <Alert
                      id="criterion-diagnostic-guide"
                      className="hidden lg:grid border-primary/25 bg-primary/5 text-xs sm:text-sm animate-in fade-in-50 duration-200 motion-reduce:animate-none"
                    >
                      <Info aria-hidden="true" />
                      <AlertTitle className="text-xs sm:text-sm font-semibold text-foreground">
                        {selectedCriterion}
                      </AlertTitle>
                      <AlertDescription className="flex flex-col gap-1 text-xs sm:text-sm text-foreground/85 [&>p:not(:last-child)]:mb-0">
                        {selectedCriterion === "Spacing" && spacingNotApplicableReason && (
                          <p className="text-muted-foreground font-medium leading-relaxed">
                            {spacingNotApplicableReason}
                          </p>
                        )}
                        {(selectedCriterion === "Slant" || selectedCriterion === "Slant Angle") &&
                          slantNotApplicableReason && (
                            <p className="text-muted-foreground font-medium leading-relaxed">
                              {slantNotApplicableReason}
                            </p>
                          )}
                        <p className="leading-relaxed">
                          {activeCriterionDynamicTip?.observation ?? activeCriterionInfo.rubricGoal}
                        </p>
                        {activeCriterionDynamicTip && (
                          <p className="text-primary leading-relaxed">
                            <strong>{getWritingTipLabel(activeCriterionDynamicTip.tone)}</strong>{" "}
                            {activeCriterionDynamicTip.tip}
                          </p>
                        )}
                      </AlertDescription>
                    </Alert>
                  ) : null;
```

Update **Calibrated Assessment** `CriterionFeedbackRow` mapping (lines 1506-1540):
```tsx
                                    const guide = CRITERIA_GUIDE[c.name];
                                    const resolvedTip = resolveWritingTip({
                                      criterion: c.key,
                                      audience: "teacher",
                                      band: c.band,
                                      score: c.score ?? null,
                                      overlay: diagnosticOverlay,
                                      measurement,
                                      targetText: submission.activity?.target_text ?? null,
                                      notApplicable: isCriterionNA,
                                      seed: submission.id,
                                    });
```
And pass:
```tsx
                                        diagnosticNoteOverride={
                                          resolvedTip?.observation ?? guide?.rubricGoal ?? null
                                        }
                                        homePracticeTip={resolvedTip?.tip ?? null}
                                        tipLabel={
                                          resolvedTip
                                            ? getWritingTipLabel(resolvedTip.tone)
                                            : "Writing tip:"
                                        }
```

Update **Confirmed Manual Rubric** `CriterionFeedbackRow` mapping (lines 1639-1691):
```tsx
                                        const guide = CRITERIA_GUIDE[criterion.shortName];
                                        const criterionKey = criterion.key.replace(/_band$/, "") as CriterionKey;
                                        const resolvedTip = resolveWritingTip({
                                          criterion: criterionKey,
                                          audience: "teacher",
                                          band: isSpacingNA ? null : bandValue,
                                          score: null,
                                          overlay: diagnosticOverlay,
                                          measurement,
                                          targetText: submission.activity?.target_text ?? null,
                                          notApplicable: isSpacingNA,
                                          seed: submission.id,
                                        });
```
And pass:
```tsx
                                            diagnosticNoteOverride={
                                              resolvedTip?.observation ?? guide?.rubricGoal ?? null
                                            }
                                            homePracticeTip={resolvedTip?.tip ?? null}
                                            tipLabel={
                                              resolvedTip
                                                ? getWritingTipLabel(resolvedTip.tone)
                                                : "Writing tip:"
                                            }
```

Update `<RawMeasurementsTable ... />` call (lines 1756-1760) to pass context props:
```tsx
                        <RawMeasurementsTable
                          measurement={measurement}
                          selectedCriterion={selectedCriterion}
                          onSelectCriterion={handleSelectCriterion}
                          overlay={diagnosticOverlay}
                          bands={submissionBandsByKey}
                          scores={submissionScoresByKey}
                          targetText={submission.activity?.target_text ?? null}
                          submissionId={submission.id}
                        />
```

- [ ] **Step 3: Verify type-check and lint**

Run (from `frontend/`):
```powershell
npx tsc --noEmit
npx eslint components/submissions/raw-measurements-table.tsx components/submissions/submission-detail-content.tsx
```
Expected: Both exit 0.

- [ ] **Step 4: Commit**

```powershell
git add frontend/components/submissions/raw-measurements-table.tsx frontend/components/submissions/submission-detail-content.tsx
git commit -m "feat: wire dynamic teacher writing tips into submission detail and CV metrics"
```

---

### Task 4: Parent Worksheet View & Take-Home Practice Focus Integration

**Files:**
- Modify: `frontend/components/parent/worksheet-view-dialog.tsx:40-52,95-128,168-176,434-472`
- Modify: `frontend/components/parent/latest-submission-card.tsx:433-453`
- Modify: `frontend/components/parent/take-home-activities.tsx:94-123,278-298`
- Modify: `frontend/app/(parent)/progress/progress-content.tsx:350-362,744-755`

**Interfaces:**
- Consumes: `resolveWritingTip`, `getWritingTipLabel`, `WritingTipMeasurementInput` from `@/lib/utils/writing-tips`; `ChildLatestScores.measurement` and `useSubmissionDiagnostics().measurement` from `@/lib/hooks/use-parent-data`.
- Produces: Dynamic parent tips in `WorksheetViewDialog` (with `"Keep it up:"` label for reinforcement) and `TakeHomeActivities` Practice Focus strip.

- [ ] **Step 1: Wire dynamic parent tips in `frontend/components/parent/worksheet-view-dialog.tsx`**

Import helpers and type at top:
```ts
import {
  getWritingTipLabel,
  resolveWritingTip,
  type WritingTipMeasurementInput,
} from "@/lib/utils/writing-tips";
```

Add `measurement?: WritingTipMeasurementInput | null;` to `WorksheetViewDialogProps` and destructure `measurement` in `WorksheetViewDialog`.

Resolve `resolvedMeasurement` right below `resolvedGuideLines` (around line 174):
```ts
  const resolvedMeasurement =
    measurement !== undefined ? measurement : lazyDiagnostics?.measurement ?? null;
```

Replace lines 446-461 inside `PARENT_CRITERIA_LIST.map(...)`:
```tsx
                            const isCriterionNA = score == null && band == null;
                            const resolvedTip = isRowActive
                              ? resolveWritingTip({
                                  criterion: criterion.key,
                                  audience: "parent",
                                  band,
                                  score,
                                  overlay: resolvedOverlay,
                                  measurement: resolvedMeasurement,
                                  targetText,
                                  notApplicable: isCriterionNA,
                                  seed: submissionId ?? null,
                                })
                              : null;

                            return (
                              <CriterionFeedbackRow
                                key={criterion.key}
                                criterionKey={criterion.key}
                                label={criterion.label}
                                score={score}
                                band={band}
                                notApplicable={isCriterionNA}
                                highlightBadge={highlightBadge}
                                isActive={isRowActive}
                                showDiagnosticNote={isRowActive}
                                showPositionBar={false}
                                homePracticeTip={resolvedTip?.tip ?? null}
                                tipLabel={
                                  resolvedTip ? getWritingTipLabel(resolvedTip.tone) : "Writing tip:"
                                }
                                onInspect={() => {
```
*(Also remove the unused `PARENT_CRITERIA_METADATA` import if no longer referenced in `worksheet-view-dialog.tsx`.)*

- [ ] **Step 2: Pass `measurement={latest.measurement}` in `frontend/components/parent/latest-submission-card.tsx`**

In `frontend/components/parent/latest-submission-card.tsx` (lines 449-452), pass `measurement={latest.measurement}` to `<WorksheetViewDialog>`:
```tsx
          guideLines={latest.guideLines}
          overlay={latest.overlay}
          measurement={latest.measurement}
          onPracticeNow={showPracticeLink ? navigateToTakeHome : undefined}
```

- [ ] **Step 3: Wire `practiceFocusTip` in `frontend/components/parent/take-home-activities.tsx` and `frontend/app/(parent)/progress/progress-content.tsx`**

In `frontend/components/parent/take-home-activities.tsx`:
- Import `resolveWritingTip` from `@/lib/utils/writing-tips`.
- Add `practiceFocusTip?: string | null;` to `TakeHomeActivitiesProps` and destructure it in `TakeHomeActivities`.
- Replace lines 280-297:
```tsx
  const focusMeta = practiceFocusKey ? PARENT_CRITERIA_METADATA[practiceFocusKey] : null;
  const resolvedFocusTip =
    practiceFocusTip ??
    (practiceFocusKey
      ? resolveWritingTip({
          criterion: practiceFocusKey,
          audience: "parent",
          seed: childId ?? null,
        })?.tip ?? focusMeta?.homeTip ?? null
      : null);

  return (
    <div className="flex flex-col gap-4">
      {recovery}

      {/* Compact Practice Focus Strip */}
      {focusMeta && resolvedFocusTip && toDoActivities.length > 0 && (
        <Alert
          role="note"
          className="border-primary/20 bg-primary/5 px-4 py-3 text-xs sm:text-sm"
        >
          <AlertDescription className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
            <span className="font-semibold text-foreground">Focus · {focusMeta.label}:</span>{" "}
            {resolvedFocusTip}
          </AlertDescription>
        </Alert>
      )}
```

In `frontend/app/(parent)/progress/progress-content.tsx`:
- Import `resolveWritingTip` from `@/lib/utils/writing-tips`.
- Right below `const { practiceFocus } = useMemo(...)` (around line 359), compute:
```ts
  const practiceFocusTip = useMemo(() => {
    if (!practiceFocus || !latestScores) return null;
    const key = practiceFocus.key;
    return (
      resolveWritingTip({
        criterion: key,
        audience: "parent",
        band: latestScores.bands[key],
        score: latestScores.scores[key],
        overlay: latestScores.overlay,
        measurement: latestScores.measurement,
        targetText: latestScores.activityText,
        seed: latestScores.submissionId,
      })?.tip ?? null
    );
  }, [practiceFocus, latestScores]);
```
- Pass `practiceFocusTip={practiceFocusTip}` to `<TakeHomeActivities ... />` (around line 752).

- [ ] **Step 4: Verify type-check and lint**

Run (from `frontend/`):
```powershell
npx tsc --noEmit
npx eslint components/parent/worksheet-view-dialog.tsx components/parent/latest-submission-card.tsx components/parent/take-home-activities.tsx app/(parent)/progress/progress-content.tsx
```
Expected: Both exit 0.

- [ ] **Step 5: Commit**

```powershell
git add frontend/components/parent/worksheet-view-dialog.tsx frontend/components/parent/latest-submission-card.tsx frontend/components/parent/take-home-activities.tsx frontend/app/(parent)/progress/progress-content.tsx
git commit -m "feat: wire dynamic parent writing tips into worksheet view and take-home focus"
```

---

### Task 5: Teacher Student Drill-Down Dynamic Writing Tips

**Files:**
- Modify: `frontend/components/dashboard/student-drill-down.tsx:50-65,100-115,585-630`

**Interfaces:**
- Consumes: `useSubmissionDiagnostics` from `@/lib/hooks/use-parent-data`; `resolveWritingTip`, `getWritingTipLabel` from `@/lib/utils/writing-tips`.
- Produces: Dynamic teacher `Writing tip:` / `Keep it up:` line inside each expanded criterion accordion item in `StudentDrillDownDrawer`.

- [ ] **Step 1: Lazy-load latest submission diagnostics and render dynamic writing tips in `frontend/components/dashboard/student-drill-down.tsx`**

Add imports near line 55:
```ts
import { useSubmissionDiagnostics } from "@/lib/hooks/use-parent-data";
import { getWritingTipLabel, resolveWritingTip } from "@/lib/utils/writing-tips";
```

Inside `StudentDrillDownDrawer` (near `const studentId = student?.studentId ?? null;`), add:
```ts
  const { data: latestDiagnostics } = useSubmissionDiagnostics(
    student?.latestSubmissionId ?? undefined,
    open && Boolean(student?.latestSubmissionId)
  );
```

Inside `RUBRIC_CRITERIA.map((criterion) => ...)` (around lines 587-628), resolve the dynamic teacher tip and render it below `diagnosticNote`:
```tsx
                    const score = student.scores[criterion.criterionKey];
                    const band =
                      student.bands[criterion.criterionKey] ??
                      (score !== null ? getBandFromScore(score) : null);
                    const isCriterionNA = score === null && band === null;
                    const resolvedTip = resolveWritingTip({
                      criterion: criterion.criterionKey,
                      audience: "teacher",
                      band,
                      score,
                      overlay: latestDiagnostics?.overlay ?? null,
                      measurement: latestDiagnostics?.measurement ?? null,
                      targetText: student.latestActivityText,
                      notApplicable: isCriterionNA,
                      seed: student.latestSubmissionId ?? student.studentId,
                    });
                    const diagnosticNote =
                      resolvedTip?.observation ??
                      (band ? DIAGNOSTIC_NOTES[criterion.criterionKey]?.[band] : null);
```
And inside `<AccordionContent ...>`:
```tsx
                        <AccordionContent className="px-3.5 sm:px-4 pb-4 flex flex-col gap-2.5 border-0">
                          <BandPositionBar score={score} showLabel={false} height="sm" />
                          {diagnosticNote && (
                            <p className="text-xs text-muted-foreground leading-relaxed">
                              {diagnosticNote}
                            </p>
                          )}
                          {resolvedTip && (
                            <p className="text-xs text-foreground leading-relaxed">
                              <strong className="font-semibold text-primary">
                                {getWritingTipLabel(resolvedTip.tone)}
                              </strong>{" "}
                              {resolvedTip.tip}
                            </p>
                          )}
                        </AccordionContent>
```

- [ ] **Step 2: Verify type-check and lint**

Run (from `frontend/`):
```powershell
npx tsc --noEmit
npx eslint components/dashboard/student-drill-down.tsx
```
Expected: Both exit 0.

- [ ] **Step 3: Commit**

```powershell
git add frontend/components/dashboard/student-drill-down.tsx
git commit -m "feat: add dynamic teacher writing tips to student drill-down drawer"
```

---

### Task 6: Full Verification Pass

**Files:**
- Verify all touched files + full frontend checks.

- [ ] **Step 1: Run all frontend utility unit tests**

Run (from `frontend/`):
```powershell
node --test lib/utils/writing-tips.test.mjs lib/utils/activity-review.test.mjs lib/utils/attempt-selection.test.mjs
```
Expected: All test suites PASS with 0 failures.

- [ ] **Step 2: Run full TypeScript check and ESLint**

Run (from `frontend/`):
```powershell
npx tsc --noEmit
npx eslint .
```
Expected: Both exit 0 with 0 errors and 0 warnings introduced.

- [ ] **Step 3: Review git log and working tree**

Run:
```powershell
git status --short
git log -n 6 --oneline
```
Expected: Clean working tree with conventional commits for each task.
