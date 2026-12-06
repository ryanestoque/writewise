import type { ScoreBand } from "@/lib/hooks/use-submissions";

export type { ScoreBand };

export const SCORE_BAND_THRESHOLDS = {
  EXCELLENT: 75,
  SATISFACTORY: 50,
  DEVELOPING: 25,
} as const;

export const CV_BENCHMARK_RANGES = {
  letterFormation: {
    minScore: 80,
    borderlineMinScore: 60,
    label: "≥80% (CNN)",
    shortLabel: "≥80%",
    description: "CNN cursive stroke formation accuracy.",
  },
  slant: {
    minDeg: 6.0,
    maxDeg: 15.0,
    borderlineMinDeg: 3.0,
    borderlineMaxDeg: 19.0,
    label: "6.0° – 15.0° (provisional)",
    shortLabel: "6°–15°",
    description: "Provisional forward stem lean from vertical.",
  },
  wordSpacing: {
    minRatio: 1.5,
    maxRatio: 2.5,
    borderlineMinRatio: 1.1,
    borderlineMaxRatio: 2.9,
    label: "1.5 – 2.5× guideline",
    shortLabel: "1.5–2.5×",
    description: "Word-to-word gap (~finger space).",
  },
  letterSpacing: {
    minRatio: 0.3,
    maxRatio: 0.5,
    label: "0.3 – 0.5× guideline",
    shortLabel: "0.3–0.5×",
    description: "Inter-letter connector gap (~1 letter 'o').",
  },
  sizeConsistency: {
    minRatio: 0.85,
    maxRatio: 1.05,
    borderlineMinRatio: 0.7,
    borderlineMaxRatio: 1.2,
    label: "0.85 – 1.05 ratio",
    shortLabel: "0.85–1.05×",
  },
  baselineDeviation: {
    maxRatio: 0.05,
    borderlineMaxRatio: 0.15,
    label: "≤ 0.05 drift ratio",
    shortLabel: "≤0.05",
  },
} as const;

export const PARENT_BAND_EXPLANATIONS: Record<ScoreBand, string> = {
  excellent: "Consistent letter shapes, spacing, and alignment on this worksheet.",
  satisfactory: "Solid cursive foundation with small areas to refine during practice.",
  developing: "Actively learning and building muscle memory, which is a normal, healthy stage in cursive.",
  needs_improvement: "Working on basic letter shapes and pencil control with guided practice.",
};

export interface RubricBandMeta {
  band: ScoreBand;
  label: string;
  shortLabel: string;
  shortcutKey: string;
  score: string;
  points: number;
  activeClass: string;
  badgeClass: string;
  dotColor: string;
}

export const RUBRIC_BANDS: RubricBandMeta[] = [
  {
    band: "needs_improvement",
    label: "Needs Improvement",
    shortLabel: "Needs Imp.",
    shortcutKey: "1",
    score: "12.5%",
    points: 1,
    activeClass:
      "bg-band-1/20 text-band-1-text border-band-1 ring-2 ring-band-1/40 shadow-warm-sm font-semibold",
    badgeClass:
      "bg-band-1/15 text-band-1-text border-band-1/35",
    dotColor: "bg-band-1",
  },
  {
    band: "developing",
    label: "Developing",
    shortLabel: "Developing",
    shortcutKey: "2",
    score: "37.5%",
    points: 2,
    activeClass:
      "bg-band-2/20 text-band-2-text border-band-2 ring-2 ring-band-2/40 shadow-warm-sm font-semibold",
    badgeClass:
      "bg-band-2/15 text-band-2-text border-band-2/35",
    dotColor: "bg-band-2",
  },
  {
    band: "satisfactory",
    label: "Satisfactory",
    shortLabel: "Satisfactory",
    shortcutKey: "3",
    score: "62.5%",
    points: 3,
    activeClass:
      "bg-band-3/20 text-band-3-text border-band-3 ring-2 ring-band-3/40 shadow-warm-sm font-semibold",
    badgeClass:
      "bg-band-3/15 text-band-3-text border-band-3/35",
    dotColor: "bg-band-3",
  },
  {
    band: "excellent",
    label: "Excellent",
    shortLabel: "Excellent",
    shortcutKey: "4",
    score: "87.5%",
    points: 4,
    activeClass:
      "bg-band-4/20 text-band-4-text border-band-4 ring-2 ring-band-4/40 shadow-warm-sm font-semibold",
    badgeClass:
      "bg-band-4/15 text-band-4-text border-band-4/35",
    dotColor: "bg-band-4",
  },
];

export const BAND_NUMERIC_SCORES: Record<ScoreBand, number> = {
  needs_improvement: 12.5,
  developing: 37.5,
  satisfactory: 62.5,
  excellent: 87.5,
};

export const BAND_POINTS: Record<ScoreBand, number> = {
  needs_improvement: 1,
  developing: 2,
  satisfactory: 3,
  excellent: 4,
};

export const RUBRIC_CRITERIA: Array<{
  key:
  | "letter_formation_band"
  | "size_consistency_band"
  | "spacing_band"
  | "slant_band"
  | "baseline_alignment_band";
  criterionKey:
  | "letter_formation"
  | "size_consistency"
  | "spacing"
  | "slant"
  | "baseline_alignment";
  bandKey:
  | "letter_formation_band"
  | "size_consistency_band"
  | "spacing_band"
  | "slant_band"
  | "baseline_alignment_band";
  scoreKey:
  | "letter_formation_score"
  | "size_consistency_score"
  | "spacing_score"
  | "slant_score"
  | "baseline_alignment_score";
  name: string;
  shortName: string;
  stepLabel: string;
  hint: string;
}> = [
    {
      key: "letter_formation_band",
      criterionKey: "letter_formation",
      bandKey: "letter_formation_band",
      scoreKey: "letter_formation_score",
      name: "1. Letter Formation",
      shortName: "Letter Formation",
      stepLabel: "Formation",
      hint: "Proper cursive loops and complete stroke closures",
    },
    {
      key: "size_consistency_band",
      criterionKey: "size_consistency",
      bandKey: "size_consistency_band",
      scoreKey: "size_consistency_score",
      name: "2. Size Consistency",
      shortName: "Size Consistency",
      stepLabel: "Size",
      hint: "Proportion and height across 3-line penmanship ruling",
    },
    {
      key: "spacing_band",
      criterionKey: "spacing",
      bandKey: "spacing_band",
      scoreKey: "spacing_score",
      name: "3. Spacing",
      shortName: "Spacing",
      stepLabel: "Spacing",
      hint: "Inter-word rhythm and character separation spacing",
    },
    {
      key: "slant_band",
      criterionKey: "slant",
      bandKey: "slant_band",
      scoreKey: "slant_score",
      name: "4. Slant Uniformity",
      shortName: "Slant Uniformity",
      stepLabel: "Slant",
      hint: "Uniform forward slant tilt across letter stems",
    },
    {
      key: "baseline_alignment_band",
      criterionKey: "baseline_alignment",
      bandKey: "baseline_alignment_band",
      scoreKey: "baseline_alignment_score",
      name: "5. Baseline Alignment",
      shortName: "Baseline Alignment",
      stepLabel: "Baseline",
      hint: "Letters resting stably along bottom ruling baseline",
    },
  ];

export const RUBRIC_DESCRIPTORS: Record<
  "letter_formation" | "size_consistency" | "spacing" | "slant" | "baseline_alignment",
  Record<ScoreBand, string>
> = {
  letter_formation: {
    needs_improvement:
      "Shapes or joins are frequently unclear, incomplete, or distorted, making words hard to read.",
    developing:
      "Forms are mostly recognizable, but repeated shape, closure, or join issues reduce clarity.",
    satisfactory:
      "Shapes and joins are mostly clear, with minor defects that do not obscure words.",
    excellent:
      "Forms and joins are consistently clear, controlled, and precise with minimal defects.",
  },
  size_consistency: {
    needs_improvement:
      "Letter heights vary greatly, making proportions difficult to distinguish.",
    developing:
      "Inconsistencies in height and proportions are visible, but height groups are identifiable.",
    satisfactory:
      "Letter heights and proportions are mostly consistent, with minor deviations.",
    excellent:
      "Body heights and proportions remain consistently accurate across the page.",
  },
  spacing: {
    needs_improvement:
      "Frequent crowding or large gaps obscure word boundaries and disrupt flow.",
    developing:
      "Word boundaries are identifiable, but uneven spacing or crowding interrupts flow.",
    satisfactory:
      "Spacing between words and letters is mostly regular, with occasional uneven gaps.",
    excellent:
      "Word boundaries and spacing remain consistently clear and regular throughout.",
  },
  slant: {
    needs_improvement:
      "Strokes change direction frequently, resulting in conflicting orientations.",
    developing:
      "A general slant is visible, but shifting stroke directions disrupt parallelism.",
    satisfactory:
      "Strokes mostly share a coherent inclination, with minor local variations.",
    excellent:
      "Strokes maintain a uniform slant and parallel orientation across all lines.",
  },
  baseline_alignment: {
    needs_improvement:
      "Letters repeatedly float, sink, or drift substantially from the baseline.",
    developing:
      "Noticeable baseline drift occurs, though text generally follows the line.",
    satisfactory:
      "Letters rest mostly on the baseline, with only minor local deviations.",
    excellent:
      "Letters consistently maintain a stable relationship to the baseline throughout.",
  },
};

export const DIAGNOSTIC_NOTES: Record<
  "letter_formation" | "size_consistency" | "spacing" | "slant" | "baseline_alignment",
  Record<ScoreBand, string>
> = {
  letter_formation: {
    needs_improvement:
      "Several letters aren't fully formed yet. Tracing practice on individual letters usually helps build this up.",
    developing:
      "Letter shapes are taking form but still inconsistent. Regular practice should smooth this out over the next few activities.",
    satisfactory:
      "Most letters are well-formed with only minor inconsistencies. Steady practice will sharpen the remaining details.",
    excellent:
      "Letters are consistently well-formed across the page, showing a strong, reliable foundation.",
  },
  spacing: {
    needs_improvement:
      "Spacing between letters and words varies a lot. Practicing with spacing guides can help build a steadier rhythm.",
    developing:
      "Spacing is becoming more even but still uneven in places. Continued practice should even this out.",
    satisfactory:
      "Spacing is mostly even and easy to read. Small refinements will make it even more consistent.",
    excellent:
      "Spacing is even and consistent throughout, which makes the writing easy to read at a glance.",
  },
  slant: {
    needs_improvement:
      "Letter slant varies noticeably across the page. Slower, more deliberate strokes often help even this out.",
    developing:
      "Slant is becoming more consistent but still shifts in places. This typically steadies with more practice.",
    satisfactory:
      "Slant is mostly consistent with only slight variation, which is a good sign of developing pen control.",
    excellent:
      "Slant is consistent throughout the page, a clear sign of strong pen control.",
  },
  baseline_alignment: {
    needs_improvement:
      "Letters drift above or below the line often. Practicing on lined paper with a visible baseline can help.",
    developing:
      "Letters are staying closer to the baseline but still drift in places. This usually improves with continued practice.",
    satisfactory:
      "Letters mostly sit on the baseline with only occasional drift, a solid sign of control.",
    excellent:
      "Letters consistently sit on the baseline throughout, showing strong control of line placement.",
  },
  size_consistency: {
    needs_improvement:
      "Letter sizes vary a lot across the page. Practicing within guided size boxes can help even this out.",
    developing:
      "Letter sizes are becoming more even but still vary in places. This typically steadies with more practice.",
    satisfactory:
      "Letter sizes are mostly consistent with minor variation. Small refinements will make this even steadier.",
    excellent:
      "Letter sizes are consistent throughout the page, showing a strong, steady hand.",
  },
};

export function getBandMeta(band?: ScoreBand | "not_applicable" | string | null): RubricBandMeta {
  if (band === "not_applicable") {
    return {
      band: "not_applicable" as unknown as ScoreBand,
      label: "N/A",
      shortLabel: "N/A",
      shortcutKey: "0",
      score: "N/A",
      points: 0,
      activeClass:
        "bg-muted text-foreground border-border ring-2 ring-border/60 shadow-xs font-semibold",
      badgeClass: "bg-muted/60 text-muted-foreground border-border",
      dotColor: "bg-muted-foreground",
    };
  }
  return (
    RUBRIC_BANDS.find((b) => b.band === band) ?? {
      band: "satisfactory",
      label: band || "Unrated",
      shortLabel: band || "Unrated",
      shortcutKey: "",
      score: "—",
      points: 0,
      activeClass: "",
      badgeClass: "bg-muted/60 text-muted-foreground border-border",
      dotColor: "bg-muted-foreground",
    }
  );
}

export function computeCompositeFromCriteria(
  scores: Record<string, unknown> | null | undefined
): number | null {
  if (!scores) return null;
  const values = [
    scores.letter_formation ?? scores.letter_formation_score,
    scores.size_consistency ?? scores.size_consistency_score,
    scores.spacing ?? scores.spacing_score,
    scores.slant ?? scores.slant_score,
    scores.baseline_alignment ?? scores.baseline_alignment_score,
  ]
    .filter((v): v is number => v !== null && v !== undefined && !Number.isNaN(Number(v)))
    .map(Number);

  if (values.length === 0) return null;
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

export function getBandFromScore(score: number | null | undefined): ScoreBand | null {
  if (score === null || score === undefined || Number.isNaN(Number(score))) return null;
  const num = Number(score);
  if (num >= SCORE_BAND_THRESHOLDS.EXCELLENT) return "excellent";
  if (num >= SCORE_BAND_THRESHOLDS.SATISFACTORY) return "satisfactory";
  if (num >= SCORE_BAND_THRESHOLDS.DEVELOPING) return "developing";
  return "needs_improvement";
}

export function getScoreBand(score: number | null | undefined): {
  label: string;
  className: string;
  dotColor: string;
  band: ScoreBand | null;
} {
  const band = getBandFromScore(score);
  if (!band) {
    return {
      label: "Pending",
      className: "bg-muted/60 text-muted-foreground border-border",
      dotColor: "bg-muted-foreground",
      band: null,
    };
  }

  const meta = getBandMeta(band);
  return {
    label: meta.label,
    className: meta.badgeClass,
    dotColor: meta.dotColor,
    band,
  };
}

export type CriterionKey =
  | "letter_formation"
  | "size_consistency"
  | "spacing"
  | "slant"
  | "baseline_alignment";

export interface ParentCriterionMeta {
  key: CriterionKey;
  label: string;
  shortDescription: string;
  homeTip: string;
}

export const PARENT_CRITERIA_METADATA: Record<CriterionKey, ParentCriterionMeta> = {
  letter_formation: {
    key: "letter_formation",
    label: "Letter Formation",
    shortDescription: "Proper cursive loops and complete stroke closures",
    homeTip: "Practice tracing tricky lowercase cursive loops (like f, g, and b) with smooth, continuous pencil strokes.",
  },
  size_consistency: {
    key: "size_consistency",
    label: "Size Consistency",
    shortDescription: "Consistent height across the 3-line penmanship ruling",
    homeTip: "Guide letters to reach the dotted midline without drifting over the top headline.",
  },
  spacing: {
    key: "spacing",
    label: "Spacing",
    shortDescription: "Even gaps between letters and words",
    homeTip: "Use the child's index finger as an easy visual spacer between separate cursive words.",
  },
  slant: {
    key: "slant",
    label: "Slant Uniformity",
    shortDescription: "Consistent, forward cursive angle",
    homeTip: "Slightly tilt the practice paper to help natural, comfortable cursive slant without straining the wrist.",
  },
  baseline_alignment: {
    key: "baseline_alignment",
    label: "Baseline Alignment",
    shortDescription: "Staying grounded along the writing line",
    homeTip: "Encourage resting every letter securely along the solid baseline before moving to the next word.",
  },
};

export const PARENT_CRITERIA_LIST: ParentCriterionMeta[] = [
  PARENT_CRITERIA_METADATA.letter_formation,
  PARENT_CRITERIA_METADATA.size_consistency,
  PARENT_CRITERIA_METADATA.spacing,
  PARENT_CRITERIA_METADATA.slant,
  PARENT_CRITERIA_METADATA.baseline_alignment,
];

export function getParentCriterionLabel(key: string): string {
  if (key in PARENT_CRITERIA_METADATA) {
    return PARENT_CRITERIA_METADATA[key as CriterionKey].label;
  }
  return key;
}

export function computeStrengthAndFocus(
  scores: Record<string, number | null> | undefined | null,
  bands: Record<string, ScoreBand | null> | undefined | null
) {
  if (!scores || !bands) return { topStrength: null, practiceFocus: null, isBalanced: false };

  const validCriteria = PARENT_CRITERIA_LIST.map((c) => {
    const score = scores[c.key];
    const band = bands[c.key];
    return {
      key: c.key as CriterionKey,
      score,
      band,
      meta: c,
    };
  }).filter((c) => c.score != null);

  if (validCriteria.length === 0) {
    return { topStrength: null, practiceFocus: null, isBalanced: false };
  }

  const sorted = [...validCriteria].sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  const top = sorted[0];
  const focus = sorted[sorted.length - 1];

  // If score difference between highest and lowest criterion is under 5 points,
  // treat development as balanced across skills rather than singling out an arbitrary deficit.
  const delta = (top.score ?? 0) - (focus.score ?? 0);
  const isBalanced = validCriteria.length >= 2 && delta < 5;

  return {
    topStrength: isBalanced ? null : top,
    practiceFocus: isBalanced ? null : (focus.key !== top.key ? focus : null),
    isBalanced,
  };
}
