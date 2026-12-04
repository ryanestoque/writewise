"use client";

import type { RefObject } from "react";
import { Eye, FileText, Info } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Toggle } from "@/components/ui/toggle";
import { WorksheetImageInspector } from "@/components/shared/worksheet-image-inspector";
import { GuideLineOverlay, type GuideLines, type LineBounds } from "@/components/shared/guide-line-overlay";
import {
  CalmOverlayToolbar,
  DiagnosticFallbackBanner,
  DiagnosticOverlay,
  type ActiveAnnotationHover,
  type CriterionFilter,
  type DiagnosticOverlayData,
} from "@/components/shared/diagnostic-overlay";
import type { Submission } from "@/lib/hooks/use-submissions";
import { cn } from "@/lib/utils";

export interface SubmissionMobileStickyBarProps {
  visible: boolean;
  variant: "page" | "modal";
  imageUrl?: string | null;
  studentName?: string | null;
  isRejected: boolean;
  selectedCriterion: string | null;
  onScrollToImage: () => void;
}

export function SubmissionMobileStickyBar({
  visible,
  variant,
  imageUrl,
  studentName,
  isRejected,
  selectedCriterion,
  onScrollToImage,
}: SubmissionMobileStickyBarProps) {
  if (!visible) return null;

  return (
    <div
      className={cn(
        "sticky z-20 lg:hidden h-0 overflow-visible pointer-events-none",
        variant === "page" ? "top-14" : "top-0"
      )}
    >
      <Card
        size="sm"
        className="pointer-events-auto py-0 bg-card shadow-warm-sm animate-in fade-in slide-in-from-top-2 duration-150 motion-reduce:animate-none"
      >
        <CardContent className="flex items-center justify-between gap-3 py-2 px-3 sm:px-4">
          <div className="flex items-center gap-2 min-w-0">
            <div className="size-7 rounded-md bg-muted overflow-hidden border border-border shrink-0">
              {imageUrl ? (
                // Reuse the same URL as WorksheetImageInspector so browser cache satisfies the thumbnail with zero extra fetch.
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={imageUrl}
                  alt={`Worksheet preview for ${studentName ?? "student"}`}
                  width={28}
                  height={28}
                  loading="lazy"
                  decoding="async"
                  className="size-full object-cover"
                />
              ) : (
                <FileText className="size-full p-1 text-muted-foreground" aria-hidden="true" />
              )}
            </div>
            <div className="min-w-0 flex items-center gap-1.5">
              <span className="text-xs font-semibold text-foreground truncate">
                {studentName ?? "Student"}
              </span>
              {isRejected ? (
                <Badge
                  variant="destructive"
                  className="text-xs px-2 py-0.5 shrink-0 font-semibold"
                >
                  Photo Rejected
                </Badge>
              ) : selectedCriterion ? (
                <Badge variant="secondary" className="text-xs px-1.5 py-0 truncate">
                  {selectedCriterion}
                </Badge>
              ) : null}
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onScrollToImage}
            className="min-h-11 h-11 md:h-9 md:min-h-0 px-3 text-xs rounded-lg shrink-0 font-medium"
          >
            <Eye data-icon="inline-start" aria-hidden="true" />
            <span>View Image</span>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}

export interface SubmissionWorksheetPaneProps {
  worksheetColumnRef: RefObject<HTMLDivElement | null>;
  variant: "page" | "modal";
  submission: Submission;
  imageUrl?: string | null;
  isImageLoading: boolean;
  isImageError: boolean;
  onRetryImage: () => void;
  isSubmissionRejected: boolean;
  hasCalibratedScores: boolean;
  diagnosticOverlay: DiagnosticOverlayData | null;
  activeOverlayCriterion: CriterionFilter;
  onChangeOverlayCriterion: (criterion: CriterionFilter) => void;
  showOverlay: boolean;
  onToggleOverlay: (visible: boolean) => void;
  selectedAttentionItem: ActiveAnnotationHover | null;
  onSelectAttentionItem: (item: ActiveAnnotationHover | null) => void;
  showGuideLines: boolean;
  onToggleGuideLines: () => void;
  guideLines: GuideLines | null;
  fallbackLineBounds?: Record<number, LineBounds>;
  resolvedTargetText: string | null;
  casingMismatches: Array<{ expected: string; detected: string; note?: string }>;
}

export function SubmissionWorksheetPane({
  worksheetColumnRef,
  variant,
  submission,
  imageUrl,
  isImageLoading,
  isImageError,
  onRetryImage,
  isSubmissionRejected,
  hasCalibratedScores,
  diagnosticOverlay,
  activeOverlayCriterion,
  onChangeOverlayCriterion,
  showOverlay,
  onToggleOverlay,
  selectedAttentionItem,
  onSelectAttentionItem,
  showGuideLines,
  onToggleGuideLines,
  guideLines,
  fallbackLineBounds,
  resolvedTargetText,
  casingMismatches,
}: SubmissionWorksheetPaneProps) {
  return (
    <div
      ref={worksheetColumnRef}
      className={cn(
        "lg:col-span-6 flex flex-col justify-start gap-2.5 w-full min-h-0",
        variant === "page"
          ? "lg:sticky lg:top-[4.25rem] lg:self-start lg:max-h-[calc(100dvh-5.5rem)] lg:overflow-y-auto lg:overscroll-contain"
          : "h-full"
      )}
    >
      <h2 className="sr-only">Handwriting Worksheet Preview and Stroke Inspector</h2>
      <WorksheetImageInspector
        imageUrl={imageUrl}
        altText={`Handwriting worksheet submitted for ${submission.student?.full_name ?? "student"}`}
        isLoading={isImageLoading}
        isError={isImageError}
        priority={variant === "page"}
        headerLabel=""
        collapsibleImageTools
        flatFrame={true}
        diagnosticToolbar={
          isSubmissionRejected ? undefined : diagnosticOverlay ? (
            <CalmOverlayToolbar
              overlay={diagnosticOverlay}
              activeCriterion={activeOverlayCriterion}
              onChangeCriterion={onChangeOverlayCriterion}
              visible={showOverlay}
              onToggleVisible={onToggleOverlay}
              selectedAttentionId={selectedAttentionItem?.id}
              onSelectAttentionItem={onSelectAttentionItem}
              showGuideLines={showGuideLines}
              onToggleGuideLines={onToggleGuideLines}
              hasGuideLines={Boolean(guideLines)}
              isParentView={false}
              showStepper={true}
            />
          ) : (
            <div className="flex items-center justify-between gap-2 w-full">
              <DiagnosticFallbackBanner
                scoreSource={
                  hasCalibratedScores
                    ? "calibrated"
                    : submission.manual_score
                      ? "manual"
                      : "none"
                }
                className="border-none bg-transparent p-0 shadow-none flex-1 min-w-0"
              />
              {guideLines && (
                <Toggle
                  size="sm"
                  pressed={showGuideLines}
                  onPressedChange={onToggleGuideLines}
                  className="h-auto min-h-11 md:min-h-8 rounded-md px-2.5 md:px-2 py-1 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted/60 aria-pressed:bg-primary/15 aria-pressed:text-primary shrink-0"
                  title="Toggle 3-line penmanship paper guides"
                >
                  <span className="hidden sm:inline">Paper lines</span>
                  <span className="sm:hidden">Lines</span>
                </Toggle>
              )}
            </div>
          )
        }
        showShortcutsLegend={false}
        onRetry={onRetryImage}
        className="flex-1 flex flex-col min-h-0"
        aspectRatioClass={
          variant === "page"
            ? "max-h-[min(760px,calc(100svh-14rem))] min-h-[280px] sm:min-h-[320px] lg:min-h-[280px]"
            : "max-h-[min(540px,calc(100svh-14rem))] min-h-[260px] sm:min-h-[280px] lg:flex-1"
        }
      >
        {diagnosticOverlay ? (
          <DiagnosticOverlay
            overlay={diagnosticOverlay}
            imageUrl={imageUrl}
            visible={showOverlay}
            activeCriterion={activeOverlayCriterion}
            selectedAnnotation={selectedAttentionItem}
            onSelectAnnotation={onSelectAttentionItem}
            showGuideLines={showGuideLines}
          />
        ) : (
          <GuideLineOverlay
            guideLines={guideLines}
            imageUrl={imageUrl}
            visible={showGuideLines}
            lineBounds={fallbackLineBounds}
          />
        )}
      </WorksheetImageInspector>

      <Card size="sm" className="shrink-0 py-2 shadow-2xs">
        <CardContent className="flex flex-col gap-2 px-3 text-xs text-muted-foreground">
          <div className="flex items-baseline gap-2 min-w-0">
            <span className="font-semibold text-foreground shrink-0">Target text:</span>
            <span className="font-medium text-foreground leading-relaxed break-words">
              {resolvedTargetText ? `"${resolvedTargetText}"` : "Cursive Penmanship Practice"}
            </span>
          </div>

          {casingMismatches.length > 0 && (
            <Alert className="border-warning/30 bg-warning/10 px-2.5 py-2 text-xs text-warning-foreground">
              <Info aria-hidden="true" />
              <AlertDescription className="text-xs leading-tight text-warning-foreground">
                <strong className="font-semibold">Capitalization Note:</strong>{" "}
                {casingMismatches.map((m, idx) => (
                  <span key={idx}>
                    {idx > 0 && ", "}
                    expected &quot;{m.expected}&quot;, recognized &quot;{m.detected}&quot;
                  </span>
                ))}
              </AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
