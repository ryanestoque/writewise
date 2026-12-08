"use client";

import { useState, useMemo } from "react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  ResponsiveRichOverlay,
  ResponsiveRichOverlayBody,
  ResponsiveRichOverlayContent,
  ResponsiveRichOverlayDescription,
  ResponsiveRichOverlayFooter,
  ResponsiveRichOverlayHeader,
  ResponsiveRichOverlayTitle,
} from "@/components/shared/responsive-rich-overlay";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Toggle } from "@/components/ui/toggle";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { BandPositionBar } from "@/components/shared/band-position-bar";
import { AssistiveNotice } from "@/components/shared/assistive-notice";
import { WorksheetImageInspector } from "@/components/shared/worksheet-image-inspector";
import { GuideLineOverlay, type GuideLines } from "@/components/shared/guide-line-overlay";
import {
  CalmOverlayToolbar,
  DiagnosticOverlay,
  getAttentionItems,
  type CriterionFilter,
  type DiagnosticOverlayData,
  type ActiveAnnotationHover,
} from "@/components/shared/diagnostic-overlay";
import { CriterionFeedbackRow } from "./criterion-feedback-row";
import { useSubmissionImageUrl, useDeleteSubmission } from "@/lib/hooks/use-submissions";
import { useSubmissionDiagnostics } from "@/lib/hooks/use-parent-data";
import { normalizeActivityPrompt } from "@/lib/utils/formatters";
import { cn } from "@/lib/utils";
import {
  PARENT_CRITERIA_LIST,
  computeStrengthAndFocus,
  getBandMeta,
  getBandFromScore,
  type ScoreBand,
  type CriterionKey,
} from "@/lib/utils/scoring";
import {
  getWritingTipLabel,
  resolveWritingTip,
  type WritingTipMeasurementInput,
} from "@/lib/utils/writing-tips";
import {
  MoreHorizontal,
  PenLine,
  Trash2,
} from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { toast } from "@/components/ui/toast";
import { SubmissionCommentTabs } from "@/components/comments/submission-comment-tabs";
import { BadgeCelebration } from "@/components/badge-celebration";

interface WorksheetViewDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  submissionId?: string;
  canDelete?: boolean;
  imagePath: string | null;
  targetText: string;
  submissionDate: string;
  childName: string;
  compositeScore: number | null;
  scoreSource?: "manual" | "calibrated" | "none";
  initialCriterion?: CriterionFilter;
  initialView?: "details" | "comments";
  scores?: {
    letter_formation: number | null;
    size_consistency: number | null;
    spacing: number | null;
    slant: number | null;
    baseline_alignment: number | null;
    composite?: number | null;
  };
  bands?: {
    letter_formation: ScoreBand | null;
    size_consistency: ScoreBand | null;
    spacing: ScoreBand | null;
    slant: ScoreBand | null;
    baseline_alignment: ScoreBand | null;
    composite?: ScoreBand | null;
  };
  guideLines?: GuideLines | null;
  overlay?: DiagnosticOverlayData | null;
  measurement?: WritingTipMeasurementInput | null;
  returnNote?: string | null;
  onPracticeNow?: () => void;
}

export function WorksheetViewDialog({
  open,
  onOpenChange,
  imagePath,
  targetText,
  submissionDate,
  childName,
  compositeScore,
  scoreSource = "none",
  initialCriterion = "all",
  initialView = "details",
  scores,
  bands,
  guideLines,
  overlay,
  measurement,
  submissionId,
  canDelete = false,
  returnNote,
  onPracticeNow,
}: WorksheetViewDialogProps) {
  const [showGuideLines, setShowGuideLines] = useState(false);
  const [criterionOverride, setCriterionOverride] = useState<CriterionFilter | null>(null);
  const [showOverlay, setShowOverlay] = useState(true);
  const [selectedAttentionItem, setSelectedAttentionItem] =
    useState<ActiveAnnotationHover | null>(null);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [activeView, setActiveView] = useState<"details" | "comments">(initialView);
  const [prevOpen, setPrevOpen] = useState(open);

  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setActiveView(initialView);
    }
  }

  const { topStrength, practiceFocus } = useMemo(() => {
    return computeStrengthAndFocus(scores, bands);
  }, [scores, bands]);

  const deleteMutation = useDeleteSubmission();

  const handleDelete = async () => {
    if (!submissionId) return;
    try {
      await deleteMutation.mutateAsync(submissionId);
      toast.add({ type: "success", title: "Photo removed. You can send a new photo anytime." });
      setIsDeleteDialogOpen(false);
      onOpenChange(false);
    } catch {
      toast.add({ type: "error", title: "We couldn't remove the photo. Please check your connection and try again." });
    }
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setCriterionOverride(null);
      setSelectedAttentionItem(null);
    }
    onOpenChange(nextOpen);
  };

  const shouldLoadDiagnostics =
    open && Boolean(submissionId) && overlay === undefined && guideLines === undefined;
  const { data: lazyDiagnostics } = useSubmissionDiagnostics(submissionId, shouldLoadDiagnostics);
  const resolvedOverlay = overlay !== undefined ? overlay : lazyDiagnostics?.overlay ?? null;
  const resolvedGuideLines =
    guideLines !== undefined ? guideLines : lazyDiagnostics?.guideLines ?? null;
  const resolvedMeasurement =
    measurement !== undefined ? measurement : lazyDiagnostics?.measurement ?? null;

  const handleCriterionSelect = (criterionKey: CriterionKey) => {
    const key = criterionKey as CriterionFilter;
    setCriterionOverride(key);
    if (resolvedOverlay) {
      const items = getAttentionItems(resolvedOverlay, key);
      setSelectedAttentionItem(items.length > 0 ? items[0] : null);
    }
  };

  // Default to the child's primary focus skill so the worksheet stays calm on open.
  const effectiveInitialCriterion: CriterionFilter = useMemo(() => {
    if (initialCriterion && initialCriterion !== "all") return initialCriterion;
    return practiceFocus?.key ?? "all";
  }, [initialCriterion, practiceFocus?.key]);

  const activeCriterion = criterionOverride ?? effectiveInitialCriterion;

  const activeAttentionItem = useMemo(() => {
    if (selectedAttentionItem) return selectedAttentionItem;
    if (!resolvedOverlay || activeCriterion === "all") return null;
    const items = getAttentionItems(resolvedOverlay, activeCriterion);
    return items.length > 0 ? items[0] : null;
  }, [selectedAttentionItem, resolvedOverlay, activeCriterion]);

  const {
    data: imageUrl,
    isLoading: isImageLoading,
    isError: isImageError,
    refetch: refetchImage,
  } = useSubmissionImageUrl(imagePath);

  const displayTargetText = targetText ? normalizeActivityPrompt(targetText) : "";

  const formattedDate = new Date(submissionDate).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });

  const compositeBand =
    compositeScore != null
      ? bands?.composite ?? getBandFromScore(compositeScore)
      : null;
  const compositeBandMeta = compositeBand ? getBandMeta(compositeBand) : null;

  const showHeaderMenu = Boolean(canDelete && submissionId);

  const paperLinesToggle = Boolean(resolvedGuideLines) && (
    <Toggle
      size="sm"
      pressed={showGuideLines}
      onPressedChange={setShowGuideLines}
      className="h-auto min-h-10 sm:min-h-8 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted/60 aria-pressed:bg-secondary aria-pressed:text-secondary-foreground cursor-pointer touch-manipulation shrink-0 focus-visible:ring-2 focus-visible:ring-primary"
      title="Toggle 3-line penmanship paper guides"
    >
      <span className="hidden sm:inline">Paper lines</span>
      <span className="sm:hidden">Lines</span>
    </Toggle>
  );

  return (
    <ResponsiveRichOverlay open={open} onOpenChange={handleOpenChange}>
      <ResponsiveRichOverlayContent className="w-[calc(100%-1.5rem)] sm:w-[95vw] sm:max-w-5xl lg:max-w-6xl xl:max-w-7xl max-h-[min(94dvh,calc(100dvh-2rem))] p-0 gap-0 overflow-hidden flex flex-col shadow-warm">
        {/* Header */}
        <ResponsiveRichOverlayHeader className="p-4 sm:p-5 pb-3 border-b border-border bg-card/80">
          <div className="flex items-start justify-between gap-2 pr-12 md:pr-11">
            <div className="min-w-0 flex flex-col gap-1">
              <ResponsiveRichOverlayTitle className="font-heading text-base sm:text-lg font-semibold text-foreground truncate">
                {childName ? `${childName}'s Worksheet` : "Worksheet Feedback"}
              </ResponsiveRichOverlayTitle>
              <ResponsiveRichOverlayDescription className="text-xs sm:text-sm text-muted-foreground mt-0.5 flex items-center gap-2 flex-wrap">
                <time dateTime={submissionDate} className="font-sans tabular-nums">
                  {formattedDate}
                </time>
                {displayTargetText && (
                  <>
                    <span>&middot;</span>
                    <span className="truncate max-w-xs sm:max-w-md" title={displayTargetText}>
                      Target text: &ldquo;{displayTargetText}&rdquo;
                    </span>
                  </>
                )}
              </ResponsiveRichOverlayDescription>
            </div>

            {showHeaderMenu && (
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      type="button"
                      variant="outline"
                      size="icon-sm"
                      className="-mt-2 size-10 md:mt-0 md:size-8 rounded-lg border-border/70 shrink-0 text-muted-foreground hover:text-foreground cursor-pointer touch-manipulation"
                      aria-label="Worksheet options"
                    />
                  }
                >
                  <MoreHorizontal aria-hidden="true" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48 rounded-xl">
                  <DropdownMenuGroup>
                    {canDelete && submissionId && (
                      <DropdownMenuItem
                        variant="destructive"
                        onClick={() => setIsDeleteDialogOpen(true)}
                      >
                        <Trash2 aria-hidden="true" />
                        <span>Delete upload</span>
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </ResponsiveRichOverlayHeader>

        {/* Content Body: Split view (Worksheet pinned left, Feedback & Notes tabbed right) */}
        <ResponsiveRichOverlayBody className="p-4 sm:p-6">
          <div className="empty:hidden [&:not(:empty)]:mb-5">
            <BadgeCelebration submissionId={submissionId} studentName={childName} visible={open && activeView === "details"} />
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6 items-start">
            {/* Left (Desktop) / Top (Mobile): Worksheet Photo & Single-Line Marks Bar */}
            <div className="lg:col-span-6 lg:sticky lg:top-0 flex flex-col w-full gap-3">
              <WorksheetImageInspector
                imageUrl={imageUrl}
                altText={`Handwriting worksheet submitted for ${childName}`}
                isLoading={isImageLoading}
                isError={isImageError}
                onRetry={() => {
                  void refetchImage();
                }}
                headerLabel="Handwritten Worksheet"
                showShortcutsLegend={false}
                collapsibleImageTools={true}
                flatFrame={true}
                keyboardScope="focused"
                aspectRatioClass="max-h-[min(640px,calc(100svh-14rem))] min-h-[220px]"
                  diagnosticToolbar={
                    resolvedOverlay ? (
                      <CalmOverlayToolbar
                        overlay={resolvedOverlay}
                        activeCriterion={activeCriterion}
                        onChangeCriterion={(next) => {
                          setCriterionOverride(next);
                          setSelectedAttentionItem(null);
                        }}
                        visible={showOverlay}
                        onToggleVisible={setShowOverlay}
                        selectedAttentionId={activeAttentionItem?.id}
                        onSelectAttentionItem={setSelectedAttentionItem}
                        showGuideLines={showGuideLines}
                        onToggleGuideLines={() => setShowGuideLines((prev) => !prev)}
                        hasGuideLines={Boolean(resolvedGuideLines)}
                        isParentView={true}
                        showStepper={false}
                      />
                    ) : (
                      <div className="flex items-center justify-between gap-2 px-2 sm:px-2.5 py-1 sm:py-1.5 text-xs text-muted-foreground min-h-10 sm:min-h-9 flex-nowrap w-full">
                        <span className="truncate">
                          {scoreSource === "manual"
                            ? "Reviewed directly by your child's teacher."
                            : "Original worksheet photo."}
                        </span>
                        {paperLinesToggle}
                      </div>
                    )
                  }
                >
                  {resolvedOverlay ? (
                    <DiagnosticOverlay
                      overlay={resolvedOverlay}
                      imageUrl={imageUrl}
                      visible={showOverlay}
                      activeCriterion={activeCriterion}
                      selectedAnnotation={activeAttentionItem}
                      onSelectAnnotation={setSelectedAttentionItem}
                      showGuideLines={showGuideLines}
                      showMeasurementDetails={false}
                    />
                  ) : (
                    <GuideLineOverlay
                      guideLines={resolvedGuideLines ?? null}
                      imageUrl={imageUrl}
                      visible={showGuideLines}
                    />
                  )}
                </WorksheetImageInspector>
              </div>

              {/* Right (Desktop) / Below Photo (Mobile): Tabbed Feedback & Notes */}
              <div className="lg:col-span-6 flex flex-col w-full min-w-0">
                <SubmissionCommentTabs
                  key={`${submissionId ?? "none"}:${initialView}`}
                  submissionId={submissionId}
                  open={open}
                  initialView={initialView}
                  studentName={childName}
                  detailsLabel="Assessment"
                  commentsLabel="Comments"
                  variant="default"
                  onViewChange={setActiveView}
                >
                  <div className="flex flex-col gap-4 w-full">
                    {returnNote && (
                      <Alert role="status" className="border-band-2/40 bg-band-2/15 p-3">
                        <AlertTitle className="text-xs font-semibold text-band-2-text">
                          Teacher note
                        </AlertTitle>
                        <AlertDescription className="text-xs sm:text-sm text-foreground/90 whitespace-pre-wrap leading-relaxed">
                          {returnNote}
                        </AlertDescription>
                      </Alert>
                    )}

                    {compositeScore != null && (
                      <Card size="sm" className="border-border/80 shadow-none gap-2.5">
                        <CardContent className="flex flex-col gap-2.5">
                          <div className="flex items-center justify-between gap-2">
                            {compositeBandMeta && (
                              <div className="flex items-center gap-2 min-w-0">
                                <span
                                  className={cn("size-2.5 rounded-full shrink-0", compositeBandMeta.dotColor)}
                                  aria-hidden="true"
                                />
                                <h3 className="text-base sm:text-lg font-heading font-semibold text-foreground truncate">
                                  {compositeBandMeta.label}
                                </h3>
                              </div>
                            )}
                            <Badge
                              variant="outline"
                              className="h-auto rounded-md text-xs font-semibold font-sans tabular-nums text-muted-foreground bg-muted/60 px-2 py-0.5 border-border/60 shrink-0"
                            >
                              {Math.round(compositeScore)}% overall
                            </Badge>
                          </div>

                          <BandPositionBar
                            score={compositeScore}
                            height="sm"
                            showBandLabels={false}
                            showThresholds={true}
                            ariaLabel={`Overall score: ${Math.round(compositeScore)}%`}
                            ariaValueText={`${Math.round(compositeScore)}% overall`}
                          />
                        </CardContent>
                      </Card>
                    )}

                    {scores && bands && (
                      <div className="flex flex-col gap-2">
                        <h3 className="text-sm font-heading font-semibold text-foreground px-0.5">
                          Skill breakdown
                        </h3>

                        <Card className="border-border/80 shadow-none py-0 gap-0 divide-y divide-border/60">
                          {PARENT_CRITERIA_LIST.map((criterion) => {
                            const isTop = topStrength?.key === criterion.key;
                            const isFocus = practiceFocus?.key === criterion.key;
                            const highlightBadge = isTop
                              ? "top_strength"
                              : isFocus
                                ? "practice_focus"
                                : null;
                            const score = scores[criterion.key];
                            const band = bands[criterion.key];
                            const isRowActive = activeCriterion === criterion.key;
                            const isCriterionNA =
                              (score == null && band == null) ||
                              (criterion.key === "spacing" &&
                                Boolean(resolvedOverlay?.spacing?.not_applicable_reason) &&
                                (resolvedOverlay?.spacing?.annotations?.length ?? 0) === 0);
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
                                notApplicableNote={
                                  criterion.key === "spacing" && isCriterionNA
                                    ? resolvedOverlay?.spacing?.not_applicable_reason ?? null
                                    : null
                                }
                                highlightBadge={highlightBadge}
                                isActive={isRowActive}
                                showDiagnosticNote={isRowActive}
                                showPositionBar={false}
                                homePracticeTip={resolvedTip?.tip ?? null}
                                tipLabel={
                                  resolvedTip ? getWritingTipLabel(resolvedTip.tone) : "Writing tip:"
                                }
                                onInspect={() => {
                                  if (isRowActive) {
                                    setCriterionOverride("all");
                                    setSelectedAttentionItem(null);
                                  } else {
                                    handleCriterionSelect(criterion.key);
                                  }
                                }}
                              />
                            );
                          })}
                        </Card>
                        <AssistiveNotice audience="parent" variant="inline" className="px-0.5 pt-1" />
                      </div>
                    )}
                  </div>
                </SubmissionCommentTabs>
              </div>
            </div>
          </ResponsiveRichOverlayBody>

        {/* Footer — single calm primary CTA when practice is available */}
        {onPracticeNow && activeView !== "comments" && (
          <ResponsiveRichOverlayFooter className="border-t border-border bg-card/80 sm:px-5 sm:py-3">
            <Button
              type="button"
              variant="default"
              size="sm"
              onClick={() => {
                onOpenChange(false);
                onPracticeNow();
              }}
              className="w-full sm:w-auto h-11 sm:h-9 px-4 text-xs sm:text-sm font-semibold cursor-pointer touch-manipulation shadow-warm-sm"
            >
              <PenLine data-icon="inline-start" aria-hidden="true" />
              <span>Practice together</span>
            </Button>
          </ResponsiveRichOverlayFooter>
        )}
      </ResponsiveRichOverlayContent>

      {/* Delete Confirmation Modal */}
      <AlertDialog open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this upload?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently deletes your uploaded worksheet photo and its comments. This action cannot be undone, and you can send a new photo anytime.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              disabled={deleteMutation.isPending}
              onClick={() => setIsDeleteDialogOpen(false)}
            >
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={deleteMutation.isPending}
              onClick={(e) => {
                e.preventDefault();
                handleDelete();
              }}
              variant="destructive"
              className="gap-2 cursor-pointer"
            >
              {deleteMutation.isPending ? (
                <>
                  <Spinner data-icon="inline-start" aria-hidden="true" />
                  <span>Deleting...</span>
                </>
              ) : (
                "Delete upload"
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </ResponsiveRichOverlay>
  );
}
