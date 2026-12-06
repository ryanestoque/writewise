"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { BandBadge } from "@/components/shared/band-badge";
import { BandPositionBar } from "@/components/shared/band-position-bar";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  DIAGNOSTIC_NOTES,
  PARENT_CRITERIA_METADATA,
  type CriterionKey,
  type ScoreBand,
} from "@/lib/utils/scoring";
import { ChevronDown } from "lucide-react";

export interface CriterionFeedbackRowProps {
  criterionKey: CriterionKey;
  label?: string;
  score: number | null;
  band: ScoreBand | null;
  notApplicable?: boolean;
  onInspect?: () => void;
  showDiagnosticNote?: boolean;
  showPositionBar?: boolean;
  highlightBadge?: "top_strength" | "practice_focus" | null;
  /** Optional inline metadata shown beside or below the highlight tag (e.g., Teacher CV metric or alert count). */
  subtitleMeta?: ReactNode;
  /** Optional override for the main diagnostic description inside the expanded panel. */
  diagnosticNoteOverride?: string | null;
  /** Optional message shown when criterion is not applicable (e.g., single-word spacing). */
  notApplicableNote?: string | null;
  homePracticeTip?: string | null;
  tipLabel?: string;
  isActive?: boolean;
}

/**
 * Shared collapsible criterion row used across Parent and Teacher submission detail views.
 */
export function CriterionFeedbackRow({
  criterionKey,
  label,
  score,
  band,
  notApplicable,
  onInspect,
  showDiagnosticNote = true,
  showPositionBar = false,
  highlightBadge,
  subtitleMeta,
  diagnosticNoteOverride,
  notApplicableNote,
  homePracticeTip,
  tipLabel = "Writing tip:",
  isActive = false,
}: CriterionFeedbackRowProps) {
  const meta = PARENT_CRITERIA_METADATA[criterionKey];
  const displayLabel = label || meta?.label || criterionKey;
  const isNotApplicable = notApplicable ?? (score == null && band == null);
  const diagnosticNote =
    diagnosticNoteOverride !== undefined
      ? diagnosticNoteOverride
      : band
        ? DIAGNOSTIC_NOTES[criterionKey][band]
        : isNotApplicable && criterionKey === "spacing"
          ? "Not evaluated on a single-word sample because there are no spaces between words."
          : isNotApplicable && criterionKey === "slant"
            ? "Not evaluated because not enough clear vertical letter stems were detected to measure slant reliably."
            : null;
  const hasDetails = Boolean(notApplicableNote || diagnosticNote || homePracticeTip);
  const isExpanded = Boolean(showDiagnosticNote && hasDetails);
  const hasSubtitle = Boolean(highlightBadge || subtitleMeta);

  const headerContent = (
    <>
      <span className="min-w-0 flex-1 text-left flex flex-col gap-1">
        <span
          className={cn(
            "block text-sm font-semibold text-foreground group-hover:text-primary transition-colors",
            isActive && "text-primary"
          )}
        >
          {displayLabel}
        </span>
        <span
          className={cn(
            "flex items-center gap-x-2 gap-y-1 flex-wrap",
            !hasSubtitle && "@min-[440px]:hidden"
          )}
        >
          <span className="inline-flex @min-[440px]:hidden">
            <BandBadge band={band} score={score} notApplicable={isNotApplicable} size="sm" showDot />
          </span>
          {highlightBadge === "top_strength" && (
            <span className="text-xs font-medium text-band-4-text">
              Top strength
            </span>
          )}
          {highlightBadge === "practice_focus" && (
            <span className="text-xs font-medium text-primary">
              Practice focus
            </span>
          )}
          {subtitleMeta}
        </span>
      </span>

      <span className="shrink-0 flex items-center gap-2">
        <span className="hidden @min-[440px]:inline-flex">
          <BandBadge band={band} score={score} notApplicable={isNotApplicable} size="sm" showDot />
        </span>
        {score != null && (
          <span className="text-xs font-semibold font-sans tabular-nums text-muted-foreground min-w-9 text-right">
            {Math.round(score)}%
          </span>
        )}
        {onInspect && (
          <ChevronDown
            className={cn(
              "size-4 text-muted-foreground transition-transform duration-150 motion-reduce:transition-none",
              (isActive || isExpanded) && "text-foreground",
              isExpanded && "rotate-180"
            )}
            aria-hidden="true"
          />
        )}
      </span>
    </>
  );

  const positionBar = showPositionBar && (
    <div className="px-4 pb-2">
      <BandPositionBar
        score={score}
        height="sm"
        showBandLabels={false}
        showThresholds={true}
        ariaValueText={
          score != null
            ? `${Math.round(score)}%`
            : band
              ? band.replace("_", " ")
              : undefined
        }
      />
    </div>
  );

  const detailsBody = (
    <CriterionDiagnosticDetails
      notApplicableNote={notApplicableNote}
      diagnosticNote={diagnosticNote}
      homePracticeTip={homePracticeTip}
      tipLabel={tipLabel}
    />
  );

  const isHighlighted = isActive || isExpanded;

  if (onInspect) {
    return (
      <Collapsible
        open={isExpanded}
        onOpenChange={() => onInspect()}
        className={cn(
          "@container transition-colors",
          isHighlighted && "bg-secondary/35"
        )}
      >
        <CollapsibleTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              className="group h-auto w-full justify-between gap-3 rounded-none px-4 py-3 font-normal whitespace-normal hover:bg-muted/35 active:not-aria-[haspopup]:translate-y-0 focus-visible:border-transparent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/50 aria-expanded:bg-transparent aria-expanded:hover:bg-muted/35 aria-expanded:text-foreground min-h-11 md:min-h-10"
            />
          }
        >
          {headerContent}
        </CollapsibleTrigger>
        {positionBar}
        {hasDetails && (
          <CollapsibleContent
            id={`diagnostic-note-${criterionKey}`}
            className="px-4 pt-1 pb-4"
          >
            {detailsBody}
          </CollapsibleContent>
        )}
      </Collapsible>
    );
  }

  return (
    <div
      className={cn(
        "@container transition-colors",
        isHighlighted && "bg-secondary/35"
      )}
    >
      <div className="flex items-center justify-between gap-3 px-4 py-3">
        {headerContent}
      </div>
      {positionBar}
      {isExpanded && (
        <div
          id={`diagnostic-note-${criterionKey}`}
          className="px-4 pt-1 pb-4"
        >
          {detailsBody}
        </div>
      )}
    </div>
  );
}

export interface CriterionDiagnosticDetailsProps {
  notApplicableNote?: string | null;
  diagnosticNote?: string | null;
  homePracticeTip?: string | null;
  tipLabel?: string;
  className?: string;
}

/**
 * Structured diagnostic breakdown body pairing observation context
 * with a distinct inset well for the actionable writing tip.
 */
export function CriterionDiagnosticDetails({
  notApplicableNote,
  diagnosticNote,
  homePracticeTip,
  tipLabel = "Writing tip:",
  className,
}: CriterionDiagnosticDetailsProps) {
  const cleanTipLabel = tipLabel.replace(/:\s*$/, "");
  const hasContext = Boolean(notApplicableNote || diagnosticNote);

  if (!hasContext && !homePracticeTip) {
    return null;
  }

  return (
    <div className={cn("flex flex-col gap-3", className)}>
      {hasContext && (
        <div className="flex flex-col gap-2 max-w-[65ch]">
          {notApplicableNote && (
            <p className="text-xs sm:text-sm font-medium text-foreground/80 leading-relaxed">
              {notApplicableNote}
            </p>
          )}
          {diagnosticNote && (
            <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
              {diagnosticNote}
            </p>
          )}
        </div>
      )}

      {homePracticeTip && (
        <div className="flex flex-col gap-1 rounded-lg border border-primary/15 bg-card/90 p-3">
          <span className="text-xs font-semibold text-primary leading-snug">
            {cleanTipLabel}
          </span>
          <p className="text-xs sm:text-sm text-foreground leading-relaxed max-w-[65ch]">
            {homePracticeTip}
          </p>
        </div>
      )}
    </div>
  );
}
