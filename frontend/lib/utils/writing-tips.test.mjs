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
