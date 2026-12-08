"use client";

import React, { useState } from "react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  ResponsiveRichOverlay,
  ResponsiveRichOverlayContent,
  ResponsiveRichOverlayDescription,
  ResponsiveRichOverlayHeader,
  ResponsiveRichOverlayTitle,
} from "@/components/shared/responsive-rich-overlay";
import { Separator } from "@/components/ui/separator";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { AssistiveNotice } from "@/components/shared/assistive-notice";
import { ChevronsUpDownIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  RUBRIC_BANDS,
  RUBRIC_CRITERIA,
  RUBRIC_DESCRIPTORS,
} from "@/lib/utils/scoring";

interface RubricReferenceDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  variant?: "teacher" | "parent";
}

interface CriterionItem {
  id: string;
  name: string;
  category: string;
  target: string;
  targetLabel: string;
  parentTargetLabel: string;
  classroomStandard: string;
  description: string;
  parentDescription: string;
  diagnosticFocus: string;
  parentFocus: string;
  keywords: string[];
}

const criteria: CriterionItem[] = [
  {
    id: "formation",
    name: "Letter Formation",
    category: "Shape & Joins",
    target: "Clear loops, proper cursive joins, legible character structure",
    targetLabel: "Loop Closures & Joins",
    parentTargetLabel: "Smooth Loops & Joins",
    classroomStandard: "Proper cursive loops and joining strokes without print breaks",
    description:
      "Evaluates letter shape, loop closure, and proper cursive connections between characters.",
    parentDescription:
      "Checks that letters have clear cursive shapes, closed loops, and smooth connecting strokes from letter to letter.",
    diagnosticFocus:
      "Malformed loops, disconnected joins, ambiguous letterforms, and irregular stroke transitions.",
    parentFocus:
      "Open or pinched loops, broken joins between letters, or mixing print and cursive letters.",
    keywords: ["formation", "letter", "loops", "joins", "morphology", "cursive"],
  },
  {
    id: "slant",
    name: "Slant Uniformity",
    category: "Forward Lean",
    target: "Consistent, comfortable forward lean across all tall stems and joins",
    targetLabel: "Steady Forward Slant",
    parentTargetLabel: "Steady Forward Tilt",
    classroomStandard: "Consistent, comfortable forward lean across all tall letters",
    description:
      "Measures stroke angle and forward lean across letters relative to the writing baseline.",
    parentDescription:
      "Checks that letters lean forward in the same direction across the word instead of tipping back and forth.",
    diagnosticFocus:
      "Erratic tilt shifts, conflicting stroke directions, or backwards-leaning stems.",
    parentFocus:
      "Letters leaning in different directions within the same word or line.",
    keywords: ["slant", "angle", "degree", "tilt", "inclination", "lean"],
  },
  {
    id: "spacing",
    name: "Spacing",
    category: "Gaps & Rhythm",
    target: "Uniform letter gaps & ~1 letter width between words",
    targetLabel: "Uniform 1-Letter Gaps",
    parentTargetLabel: "Even Finger Spacing",
    classroomStandard: "Even space between letters and about one finger-width between words",
    description:
      "Measures horizontal spacing between letters within words and consistent finger spacing between words.",
    parentDescription:
      "Checks that letters aren't crowded together and that words have an even, readable gap between them.",
    diagnosticFocus:
      "Cramped letter joins, irregular word gaps, or disjointed stroke gaps within words.",
    parentFocus:
      "Words bunched too close together or stretched too far apart.",
    keywords: ["spacing", "rhythm", "gap", "distance", "margin", "finger space"],
  },
  {
    id: "baseline",
    name: "Baseline Alignment",
    category: "Staying on the Line",
    target: "Letters resting evenly on the baseline without floating or sagging",
    targetLabel: "Disciplined Baseline Grounding",
    parentTargetLabel: "Rests on the Bottom Line",
    classroomStandard:
      "Letters maintaining a stable relationship to the bottom writing line without floating or dipping",
    description:
      "Evaluates vertical placement of letters along the bottom writing guideline.",
    parentDescription:
      "Checks that the bottoms of letters sit steadily along the solid bottom writing line.",
    diagnosticFocus:
      "Undulating words, sagging letters, or floating text drifting off the bottom guide line.",
    parentFocus:
      "Words floating above the bottom line or dipping below it.",
    keywords: ["baseline", "alignment", "guideline", "variance", "drift", "undulating"],
  },
  {
    id: "size",
    name: "Size Consistency",
    category: "Letter Height",
    target: "Proportional letter heights aligned to headline, midline, and baseline",
    targetLabel: "Proportional Guideline Heights",
    parentTargetLabel: "Even Letter Height",
    classroomStandard: "Tall letters (l, b, h) reach the top line; small letters (a, c, e) reach the dotted middle line",
    description:
      "Calculates the height ratio of lowercase letter bodies relative to tall ascenders and descenders.",
    parentDescription:
      "Checks that small letters stay neatly under the dotted middle line while tall letters reach the top line.",
    diagnosticFocus:
      "Disproportionate lowercase letters, stunted ascender loops, or uneven vertical scale.",
    parentFocus:
      "Letters shrinking or growing unevenly across a word.",
    keywords: ["size", "consistency", "ratio", "ascender", "descender", "x-height", "scale"],
  },
];

interface ScoringBandItem {
  band: string;
  level: string;
  range: string;
  dotColor: string;
  containerClass: string;
  badgeClass: string;
  desc: string;
  parentDesc: string;
}

const scoringBands: ScoringBandItem[] = [
  {
    band: "Excellent",
    level: "Band 4",
    range: "75–100%",
    dotColor: "bg-band-4",
    containerClass: "border-band-4/30 bg-band-4/10",
    badgeClass: "border-band-4/30 text-band-4-text",
    desc: "Exemplary cursive discipline with fluid loop closures, uniform forward slant, and consistent baseline adherence.",
    parentDesc: "Smooth, steady cursive handwriting with consistent letter shapes, spacing, and alignment across the worksheet.",
  },
  {
    band: "Satisfactory",
    level: "Band 3",
    range: "50–74%",
    dotColor: "bg-band-3",
    containerClass: "border-band-3/30 bg-band-3/10",
    badgeClass: "border-band-3/30 text-band-3-text",
    desc: "Strong cursive legibility with minor spacing or slant variations on complex letter joins (b, k, f, z).",
    parentDesc: "Easy-to-read cursive with a solid foundation and only small spots to polish on trickier letters.",
  },
  {
    band: "Developing",
    level: "Band 2",
    range: "25–49%",
    dotColor: "bg-band-2",
    containerClass: "border-band-2/30 bg-band-2/10",
    badgeClass: "border-band-2/30 text-band-2-text",
    desc: "Recognizable cursive structure with noticeable letterform irregularities, midline drift, or fluctuating slant.",
    parentDesc: "Actively building cursive muscle memory. Letter shapes are coming together and will steady with practice.",
  },
  {
    band: "Needs Improvement",
    level: "Band 1",
    range: "0–24%",
    dotColor: "bg-band-1",
    containerClass: "border-band-1/30 bg-band-1/10",
    badgeClass: "border-band-1/30 text-band-1-text",
    desc: "Frequent print-cursive hybrid strokes, disconnected joins, erratic slant angles, or significant baseline drift.",
    parentDesc: "Starting out with basic cursive strokes and letter joins. Guided tracing and slow practice help most here.",
  },
];

const CriterionVisualGuide = React.memo(function CriterionVisualGuide({
  criterionId,
  isParent,
}: {
  criterionId: string;
  isParent: boolean;
}) {
  return (
    <div
      className="relative rounded-lg border border-border/70 bg-surface/90 p-2.5 overflow-hidden select-none"
      aria-hidden="true"
    >
      <div className="mb-1.5">
        <span className="text-xs font-sans font-semibold text-primary">
          {isParent ? "On 3-Line Paper" : "Penmanship Geometry"}
        </span>
      </div>

      <Card size="sm" className="bg-muted/20 py-0">
        <CardContent className="w-full flex items-center justify-center py-1.5 px-3">
        {criterionId === "formation" && (
          <svg
            viewBox="0 0 240 50"
            className="w-full h-12 max-w-xs overflow-visible text-primary"
            aria-label="Cursive letter formation loop diagram"
          >
            <line x1="10" y1="10" x2="230" y2="10" stroke="currentColor" strokeOpacity="0.45" strokeWidth="1" />
            <line x1="10" y1="25" x2="230" y2="25" stroke="currentColor" strokeOpacity="0.55" strokeWidth="1" strokeDasharray="3 3" />
            <line x1="10" y1="40" x2="230" y2="40" stroke="currentColor" strokeOpacity="0.85" strokeWidth="1.5" />

            <text x="12" y="8" fontSize="8" fill="currentColor" fillOpacity="0.8" fontFamily="sans-serif">Top</text>
            <text x="12" y="23" fontSize="8" fill="currentColor" fillOpacity="0.8" fontFamily="sans-serif">Middle</text>
            <text x="12" y="47" fontSize="8" fill="currentColor" fillOpacity="0.8" fontFamily="sans-serif">Bottom</text>

            <path
              d="M 60 40 C 75 40, 85 10, 95 10 C 102 10, 96 30, 92 40 C 95 40, 105 25, 118 25 C 126 25, 126 38, 120 40 C 125 40, 135 40, 145 35"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx="92" cy="40" r="3" fill="currentColor" />
            <circle cx="120" cy="40" r="3" fill="currentColor" />
            <text x="100" y="8" fontSize="8" fill="currentColor" fontWeight="700" fontFamily="sans-serif">Closed Loop</text>
            <text x="130" y="16" fontSize="8" fill="currentColor" fontWeight="700" fontFamily="sans-serif">Smooth Join</text>
          </svg>
        )}

        {criterionId === "slant" && (
          <svg
            viewBox="0 0 240 50"
            className="w-full h-12 max-w-xs overflow-visible text-primary"
            aria-label="Cursive slant diagram"
          >
            <line x1="10" y1="10" x2="230" y2="10" stroke="currentColor" strokeOpacity="0.45" strokeWidth="1" />
            <line x1="10" y1="25" x2="230" y2="25" stroke="currentColor" strokeOpacity="0.55" strokeWidth="1" strokeDasharray="3 3" />
            <line x1="10" y1="40" x2="230" y2="40" stroke="currentColor" strokeOpacity="0.85" strokeWidth="1.5" />

            <line x1="90" y1="5" x2="90" y2="45" stroke="currentColor" strokeOpacity="0.4" strokeWidth="1" strokeDasharray="2 2" />

            <polygon points="90,40 102,10 115,10" fill="currentColor" fillOpacity="0.15" />
            <line x1="90" y1="40" x2="108" y2="7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />

            <path
              d="M 65 40 L 77 10 M 130 40 L 142 10 M 165 40 L 177 10"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              opacity="0.85"
            />
            <rect x="116" y="15" width="108" height="17" rx="4" fill="currentColor" fillOpacity="0.12" stroke="currentColor" strokeOpacity="0.3" />
            <text x="122" y="27" fontSize="8" fill="currentColor" fontWeight="700" fontFamily="sans-serif">
              {isParent ? "Same Forward Tilt" : "Uniform Forward Lean"}
            </text>
          </svg>
        )}

        {criterionId === "spacing" && (
          <svg
            viewBox="0 0 240 50"
            className="w-full h-12 max-w-xs overflow-visible text-primary"
            aria-label="Cursive spacing diagram"
          >
            <line x1="10" y1="10" x2="230" y2="10" stroke="currentColor" strokeOpacity="0.45" strokeWidth="1" />
            <line x1="10" y1="25" x2="230" y2="25" stroke="currentColor" strokeOpacity="0.55" strokeWidth="1" strokeDasharray="3 3" />
            <line x1="10" y1="40" x2="230" y2="40" stroke="currentColor" strokeOpacity="0.85" strokeWidth="1.5" />

            <path
              d="M 40 40 C 45 40, 50 25, 53 25 L 53 40 C 56 40, 60 25, 66 25 C 72 25, 72 40, 77 40"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
            <circle cx="53" cy="20" r="1.5" fill="currentColor" />

            <line x1="78" y1="32" x2="114" y2="32" stroke="currentColor" strokeWidth="1.2" strokeDasharray="2 2" />
            <line x1="78" y1="28" x2="78" y2="36" stroke="currentColor" strokeWidth="1.2" />
            <line x1="114" y1="28" x2="114" y2="36" stroke="currentColor" strokeWidth="1.2" />
            <text x="80" y="27" fontSize="8" fill="currentColor" fontWeight="700" fontFamily="sans-serif">1 Finger</text>

            <path
              d="M 115 40 C 120 40, 125 15, 128 15 L 128 40 C 132 40, 138 25, 144 25 C 150 25, 150 40, 144 40 C 138 40, 138 25, 144 25 L 155 25"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
            <line x1="123" y1="23" x2="133" y2="23" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            <text x="160" y="30" fontSize="8" fill="currentColor" fontWeight="700" fontFamily="sans-serif">
              Even Space
            </text>
          </svg>
        )}

        {criterionId === "baseline" && (
          <svg
            viewBox="0 0 240 50"
            className="w-full h-12 max-w-xs overflow-visible text-primary"
            aria-label="Cursive baseline alignment diagram"
          >
            <line x1="10" y1="10" x2="230" y2="10" stroke="currentColor" strokeOpacity="0.45" strokeWidth="1" />
            <line x1="10" y1="25" x2="230" y2="25" stroke="currentColor" strokeOpacity="0.55" strokeWidth="1" strokeDasharray="3 3" />

            <rect x="10" y="38" width="220" height="4" fill="currentColor" fillOpacity="0.2" />
            <line x1="10" y1="40" x2="230" y2="40" stroke="currentColor" strokeWidth="1.8" />

            <path
              d="M 45 40 C 48 25, 54 25, 58 40 C 62 25, 68 25, 72 40 M 72 40 C 76 25, 82 25, 85 40 M 85 40 C 90 25, 96 25, 99 40"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
            <circle cx="58" cy="40" r="2.2" fill="currentColor" />
            <circle cx="72" cy="40" r="2.2" fill="currentColor" />
            <circle cx="85" cy="40" r="2.2" fill="currentColor" />
            <circle cx="99" cy="40" r="2.2" fill="currentColor" />

            <text x="120" y="37" fontSize="8" fill="currentColor" fontWeight="700" fontFamily="sans-serif">
              {isParent ? "Sits on Bottom Line" : "Rests on Baseline"}
            </text>
          </svg>
        )}

        {criterionId === "size" && (
          <svg
            viewBox="0 0 240 50"
            className="w-full h-12 max-w-xs overflow-visible text-primary"
            aria-label="Cursive size consistency diagram"
          >
            <line x1="10" y1="10" x2="230" y2="10" stroke="currentColor" strokeOpacity="0.45" strokeWidth="1" />
            <line x1="10" y1="25" x2="230" y2="25" stroke="currentColor" strokeOpacity="0.55" strokeWidth="1" strokeDasharray="3 3" />
            <line x1="10" y1="40" x2="230" y2="40" stroke="currentColor" strokeOpacity="0.85" strokeWidth="1.5" />

            <path
              d="M 50 40 C 60 40, 68 10, 74 10 C 80 10, 74 30, 72 40 C 78 40, 84 25, 84 32 C 84 40, 74 40, 72 40 L 92 40"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
            <path
              d="M 95 40 C 100 40, 106 25, 112 25 C 118 25, 118 40, 112 40 C 106 40, 106 25, 112 25 L 118 40"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />

            <rect x="130" y="15" width="102" height="17" rx="4" fill="currentColor" fillOpacity="0.12" stroke="currentColor" strokeOpacity="0.3" />
            <text x="136" y="27" fontSize="8" fill="currentColor" fontWeight="700" fontFamily="sans-serif">
              {isParent ? "Tall vs. Small Height" : "Headline & Midline"}
            </text>
          </svg>
        )}
        </CardContent>
      </Card>
    </div>
  );
});

export function RubricReferenceDialog({
  open,
  onOpenChange,
  variant = "teacher",
}: RubricReferenceDialogProps) {
  const isParent = variant === "parent";

  const [expandedCriteria, setExpandedCriteria] = useState<string[]>([]);

  const allExpanded =
    criteria.length > 0 && criteria.every((c) => expandedCriteria.includes(c.id));

  const toggleAll = () => {
    setExpandedCriteria(allExpanded ? [] : criteria.map((c) => c.id));
  };

  return (
    <ResponsiveRichOverlay open={open} onOpenChange={onOpenChange}>
      <ResponsiveRichOverlayContent
        id="rubric-reference-dialog"
        overlayClassName="bg-foreground/25 supports-backdrop-filter:backdrop-blur-xs"
        className="p-0 overflow-hidden flex flex-col gap-0 shadow-warm w-[calc(100%-1.5rem)] sm:max-w-2xl max-h-[min(90dvh,calc(100dvh-2rem))] rounded-2xl"
      >
        <ResponsiveRichOverlayHeader className="p-4 sm:p-5 pb-3 sm:pb-3.5 border-b border-border/80 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2 min-w-0 pr-12 sm:pr-10">
            <ResponsiveRichOverlayTitle className="text-base sm:text-lg font-heading font-semibold text-foreground tracking-tight">
              {isParent ? "Score Guide" : "Scoring Rubric"}
            </ResponsiveRichOverlayTitle>
          </div>

          <ResponsiveRichOverlayDescription className="sr-only">
            Handwriting skills and developmental score levels used in WriteWise.
          </ResponsiveRichOverlayDescription>
        </ResponsiveRichOverlayHeader>

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain focus-visible:outline-none">
          <div className="p-4 sm:p-5 flex flex-col gap-6">
            {/* Section 1: 5 Handwriting Skills */}
            <section aria-labelledby="criteria-heading" className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <h3
                  id="criteria-heading"
                  className="text-sm font-heading font-semibold text-foreground"
                >
                  {isParent ? "Handwriting Skills" : "Diagnostic Criteria"}
                </h3>

                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={toggleAll}
                  aria-expanded={allExpanded}
                  className="h-11 sm:h-6 -mr-1.5 px-2.5 sm:px-1.5 text-primary hover:bg-primary/5 hover:text-primary/80 aria-expanded:bg-transparent aria-expanded:text-primary cursor-pointer"
                >
                  <ChevronsUpDownIcon data-icon="inline-start" aria-hidden="true" />
                  <span>{allExpanded ? "Collapse all" : "Expand all"}</span>
                </Button>
              </div>

              <Accordion
                multiple
                value={expandedCriteria}
                onValueChange={(val) =>
                  setExpandedCriteria(
                    Array.isArray(val) ? (val as string[]) : val ? [val as string] : []
                  )
                }
                className="gap-2 rounded-none border-0 overflow-visible"
              >
                {criteria.map((item) => {
                  const isExpanded = expandedCriteria.includes(item.id);

                  return (
                    <AccordionItem
                      key={item.id}
                      value={item.id}
                      className={cn(
                        "rounded-xl border transition-[border-color,background-color,box-shadow] duration-150 overflow-hidden",
                        isExpanded
                          ? "border-primary/30 bg-card data-open:bg-card shadow-xs"
                          : "border-border/70 bg-card/60 hover:bg-card hover:border-border"
                      )}
                    >
                      <AccordionTrigger className="items-center gap-3 p-3.5 text-left rounded-xl hover:no-underline cursor-pointer focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-inset">
                        <span className="flex items-center gap-2.5 min-w-0">
                          <span className="block min-w-0">
                            <span className="text-sm font-semibold text-foreground tracking-tight block">
                              {item.name}
                            </span>
                            <span className="block text-xs sm:text-sm font-normal text-muted-foreground line-clamp-1 mt-0.5">
                              {item.classroomStandard}
                            </span>
                          </span>
                        </span>
                      </AccordionTrigger>

                      <AccordionContent className="pt-3.5 pb-4 border-t border-border/50 flex flex-col gap-3 [&_p:not(:last-child)]:mb-0">
                        <CriterionVisualGuide criterionId={item.id} isParent={isParent} />

                        <Card size="sm" className="bg-muted/30 py-0">
                          <CardContent className="text-sm text-muted-foreground leading-relaxed flex flex-col gap-1.5 p-3">
                            <p>
                              <span className="font-semibold text-foreground">
                                {isParent ? "What we check: " : "Technical: "}
                              </span>
                              {isParent ? item.parentDescription : item.description}
                            </p>
                            <p>
                              <span className="font-semibold text-foreground">
                                {isParent ? "Common things to practice: " : "Detects: "}
                              </span>
                              {isParent ? item.parentFocus : item.diagnosticFocus}
                            </p>
                          </CardContent>
                        </Card>
                      </AccordionContent>
                    </AccordionItem>
                  );
                })}
              </Accordion>
            </section>

            <Separator />

            {/* Section 2: Score Levels */}
            <section aria-labelledby="bands-heading" className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <h3
                  id="bands-heading"
                  className="text-sm font-heading font-semibold text-foreground"
                >
                  {isParent ? "Score Levels" : "Scoring Bands"}
                </h3>
              </div>

              <div
                role="list"
                aria-label="Handwriting score levels"
                className="grid gap-2.5 grid-cols-1 sm:grid-cols-2"
              >
                {scoringBands.map((band) => (
                  <Card
                    key={band.band}
                    size="sm"
                    role="listitem"
                    className={cn(
                      "gap-2 shadow-none transition-colors",
                      band.containerClass
                    )}
                  >
                    <CardHeader className="items-center">
                      <CardTitle as="div" className="flex items-center gap-2 text-sm font-semibold text-foreground">
                        <span
                          className={cn("size-2.5 rounded-full shrink-0", band.dotColor)}
                          aria-hidden="true"
                        />
                        <span>{band.band}</span>
                      </CardTitle>
                      <CardAction>
                        <Badge
                          variant="outline"
                          className={cn("font-sans tabular-nums", band.badgeClass)}
                        >
                          {band.range}
                        </Badge>
                      </CardAction>
                    </CardHeader>
                    <CardContent>
                      <p className="text-sm text-muted-foreground leading-relaxed">
                        {isParent ? band.parentDesc : band.desc}
                      </p>
                    </CardContent>
                  </Card>
                ))}
              </div>
            </section>

            {!isParent && (
              <>
                <Separator />

                {/* Section 3: Expert-Validated 5x4 Analytic Rubric Matrix */}
                <section aria-labelledby="analytic-matrix-heading" className="flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3
                      id="analytic-matrix-heading"
                      className="text-sm font-heading font-semibold text-foreground"
                    >
                      Analytic Rubric Descriptors
                    </h3>
                  </div>

                  <div className="rounded-xl border border-border/70 bg-card overflow-hidden">
                    <div className="overflow-x-auto">
                      <Table className="min-w-[680px] text-xs">
                        <TableHeader className="bg-muted/40">
                          <TableRow>
                            <TableHead className="w-[132px] font-semibold text-foreground align-top py-2.5 px-3">
                              Criterion
                            </TableHead>
                            {RUBRIC_BANDS.map((band) => {
                              const rangeLabel =
                                band.band === "needs_improvement"
                                  ? "< 25%"
                                  : band.band === "developing"
                                    ? "25% – 49%"
                                    : band.band === "satisfactory"
                                      ? "50% – 74%"
                                      : "75% – 100%";

                              return (
                                <TableHead
                                  key={band.band}
                                  className="font-semibold text-foreground align-top py-2.5 px-3"
                                >
                                  <span className="flex items-center gap-1.5">
                                    <span
                                      className={cn("size-2 rounded-full shrink-0", band.dotColor)}
                                      aria-hidden="true"
                                    />
                                    <span>
                                      {band.points} - {band.label}
                                    </span>
                                  </span>
                                  <span className="block text-[11px] font-normal text-muted-foreground mt-0.5">
                                    ({rangeLabel})
                                  </span>
                                </TableHead>
                              );
                            })}
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {RUBRIC_CRITERIA.map((criterion) => (
                            <TableRow key={criterion.criterionKey} className="hover:bg-muted/20">
                              <TableCell className="font-semibold text-foreground align-top py-2.5 px-3 whitespace-normal">
                                {criterion.shortName}
                              </TableCell>
                              {RUBRIC_BANDS.map((band) => (
                                <TableCell
                                  key={band.band}
                                  className="text-muted-foreground leading-relaxed align-top py-2.5 px-3 whitespace-normal"
                                >
                                  {RUBRIC_DESCRIPTORS[criterion.criterionKey][band.band]}
                                </TableCell>
                              ))}
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  </div>
                </section>
              </>
            )}

            <Separator />

            <AssistiveNotice
              audience={isParent ? "parent" : "teacher"}
              variant="rubric"
            />
          </div>
        </div>
      </ResponsiveRichOverlayContent>
    </ResponsiveRichOverlay>
  );
}
