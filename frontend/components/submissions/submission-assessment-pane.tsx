"use client";

import { useMemo, type RefObject } from "react";
import { Edit3, Info } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SubmissionCommentThread } from "@/components/comments/submission-comment-thread";
import { AssistiveNotice } from "@/components/shared/assistive-notice";
import { BandPositionBar } from "@/components/shared/band-position-bar";
import { CriterionFeedbackRow } from "@/components/shared/criterion-feedback-row";
import type { DiagnosticOverlayData } from "@/components/shared/diagnostic-overlay";
import type { ScoreBand, Submission } from "@/lib/hooks/use-submissions";
import { cn } from "@/lib/utils";
import {
  RUBRIC_CRITERIA,
  getBandFromScore,
  getBandMeta,
  type CriterionKey,
} from "@/lib/utils/scoring";
import {
  getWritingTipLabel,
  resolveCriterionKeyFromLabel,
  resolveWritingTip,
  type ResolvedWritingTip,
} from "@/lib/utils/writing-tips";
import {
  CRITERIA_GUIDE,
  ManualRubricEntryForm,
  calculateCompositeRubric,
  extractCriterionCVMetric,
} from "./manual-rubric-entry-form";
import { RawMeasurementsTable } from "./raw-measurements-table";
import { SubmissionLifecycleControls } from "./submission-lifecycle-controls";
import { SubmissionRejectionCard } from "./submission-rejection-card";

export interface SubmissionAssessmentPaneProps {
  submission: Submission;
  variant: "page" | "modal";
  open: boolean;
  rightPaneTab: "rubric" | "metrics" | "comments";
  onTabChange: (tab: "rubric" | "metrics" | "comments") => void;
  hasUnreadComments: boolean;
  commentUserId: string | null | undefined;
  hasCalibratedScores: boolean;
  isSubmissionRejected: boolean;
  isSubmissionCompleted: boolean;
  canEditRubric: boolean;
  isRubricFormOpen: boolean;
  scoringEngineStatus: {
    isPending: boolean;
    isFetching: boolean;
    isError: boolean;
  };
  editButtonRef: RefObject<HTMLButtonElement | null>;
  onStartEditingRubric: () => void;
  onCancelEditingRubric: () => void;
  onSuccessEditingRubric: () => void;
  onDirtyChange: (dirty: boolean) => void;
  onSaveAndReleaseRubric: (scores: {
    letter_formation_band: ScoreBand;
    size_consistency_band: ScoreBand;
    spacing_band: ScoreBand | null;
    slant_band: ScoreBand;
    baseline_alignment_band: ScoreBand;
  }) => Promise<void>;
  canReleaseSubmission: boolean;
  canGoNext: boolean;
  onAdvanceNext: () => void;
  onNavigateBackToEdit: () => void;
  onNavigateNextStudent?: () => void;
  onReupload: () => void;
  selectedCriterion: string | null;
  onSelectCriterion: (criterionName: string | null) => void;
  diagnosticOverlay: DiagnosticOverlayData | null;
  criterionAttentionCounts: Record<string, number>;
  topStrength: { key: CriterionKey } | null;
  practiceFocus: { key: CriterionKey } | null;
  spacingNotApplicableReason: string | null;
  slantNotApplicableReason: string | null;
  resolvedTargetText: string | null;
}

export function SubmissionAssessmentPane({
  submission,
  variant,
  open,
  rightPaneTab,
  onTabChange,
  hasUnreadComments,
  commentUserId,
  hasCalibratedScores,
  isSubmissionRejected,
  isSubmissionCompleted,
  canEditRubric,
  isRubricFormOpen,
  scoringEngineStatus,
  editButtonRef,
  onStartEditingRubric,
  onCancelEditingRubric,
  onSuccessEditingRubric,
  onDirtyChange,
  onSaveAndReleaseRubric,
  canReleaseSubmission,
  canGoNext,
  onAdvanceNext,
  onNavigateBackToEdit,
  onNavigateNextStudent,
  onReupload,
  selectedCriterion,
  onSelectCriterion,
  diagnosticOverlay,
  criterionAttentionCounts,
  topStrength,
  practiceFocus,
  spacingNotApplicableReason,
  slantNotApplicableReason,
  resolvedTargetText,
}: SubmissionAssessmentPaneProps) {
  const measurement = submission.measurement;
  const compositeScore = measurement?.composite_score;

  const recordedComposite = useMemo(
    () =>
      calculateCompositeRubric(submission.manual_score, {
        nullSpacingIsNotApplicable: true,
      }),
    [submission.manual_score]
  );

  const criteria = useMemo((): Array<{
    key: CriterionKey;
    name: string;
    score: number | null | undefined;
    band: ScoreBand | null;
  }> => {
    if (submission.status === "rejected") return [];
    return [
      {
        key: "letter_formation",
        name: "Letter Formation",
        score: measurement?.letter_formation_score,
        band: getBandFromScore(measurement?.letter_formation_score),
      },
      {
        key: "size_consistency",
        name: "Size Consistency",
        score: measurement?.size_consistency_score,
        band: getBandFromScore(measurement?.size_consistency_score),
      },
      {
        key: "spacing",
        name: "Spacing",
        score: measurement?.spacing_score,
        band: getBandFromScore(measurement?.spacing_score),
      },
      {
        key: "slant",
        name: "Slant Uniformity",
        score: measurement?.slant_score,
        band: getBandFromScore(measurement?.slant_score),
      },
      {
        key: "baseline_alignment",
        name: "Baseline Alignment",
        score: measurement?.baseline_alignment_score,
        band: getBandFromScore(measurement?.baseline_alignment_score),
      },
    ];
  }, [measurement, submission.status]);

  const compositeBandMeta = useMemo(() => {
    const band = getBandFromScore(compositeScore);
    return band ? getBandMeta(band) : null;
  }, [compositeScore]);

  const submissionBandsByKey = useMemo(
    () => ({
      letter_formation: hasCalibratedScores
        ? getBandFromScore(measurement?.letter_formation_score)
        : (submission.manual_score?.letter_formation_band ?? null),
      size_consistency: hasCalibratedScores
        ? getBandFromScore(measurement?.size_consistency_score)
        : (submission.manual_score?.size_consistency_band ?? null),
      spacing: hasCalibratedScores
        ? getBandFromScore(measurement?.spacing_score)
        : (submission.manual_score?.spacing_band ?? null),
      slant: hasCalibratedScores
        ? getBandFromScore(measurement?.slant_score)
        : (submission.manual_score?.slant_band ?? null),
      baseline_alignment: hasCalibratedScores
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

  const resolvedTipsByKey = useMemo(() => {
    const tips = {} as Record<CriterionKey, ResolvedWritingTip | null>;
    const keys: CriterionKey[] = [
      "letter_formation",
      "size_consistency",
      "spacing",
      "slant",
      "baseline_alignment",
    ];
    for (const key of keys) {
      const score = submissionScoresByKey[key];
      const band = submissionBandsByKey[key];
      const isNA = hasCalibratedScores
        ? score === null || score === undefined
        : (key === "spacing" && band == null && Boolean(submission.manual_score)) ||
          (key === "spacing" && Boolean(spacingNotApplicableReason)) ||
          (key === "slant" && Boolean(slantNotApplicableReason));
      tips[key] = resolveWritingTip({
        criterion: key,
        audience: "teacher",
        band,
        score: hasCalibratedScores ? score : null,
        overlay: diagnosticOverlay,
        measurement,
        targetText: resolvedTargetText,
        notApplicable: isNA,
        seed: submission.id,
      });
    }
    return tips;
  }, [
    submissionScoresByKey,
    submissionBandsByKey,
    hasCalibratedScores,
    submission.manual_score,
    submission.id,
    spacingNotApplicableReason,
    slantNotApplicableReason,
    diagnosticOverlay,
    measurement,
    resolvedTargetText,
  ]);

  const activeCriterionInfo = selectedCriterion ? CRITERIA_GUIDE[selectedCriterion] : null;
  const activeCriterionKey = resolveCriterionKeyFromLabel(selectedCriterion);
  const activeCriterionDynamicTip = activeCriterionKey
    ? resolvedTipsByKey[activeCriterionKey]
    : null;

  const showMetricsTab =
    !hasCalibratedScores &&
    (submission.status === "completed" || submission.status === "returned");
  const tabs: Array<{ id: "rubric" | "metrics" | "comments"; label: string }> = showMetricsTab
    ? [
        { id: "rubric", label: "Rubric" },
        { id: "metrics", label: "CV Metrics" },
        { id: "comments", label: "Comments" },
      ]
    : [
        { id: "rubric", label: isSubmissionRejected ? "Status" : "Assessment" },
        { id: "comments", label: "Comments" },
      ];
  const effectiveTab: "rubric" | "metrics" | "comments" =
    !showMetricsTab && rightPaneTab === "metrics" ? "rubric" : rightPaneTab;

  const isDesktopGuideRendered = Boolean(
    !hasCalibratedScores &&
      effectiveTab === "metrics" &&
      selectedCriterion &&
      activeCriterionInfo
  );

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
          {(selectedCriterion === "Slant" ||
            selectedCriterion === "Slant Angle" ||
            selectedCriterion === "Slant Uniformity") &&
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

  return (
    <div className="lg:col-span-6 flex flex-col justify-between gap-3 [&_:is(button,a,input,textarea,select,[tabindex])]:scroll-mt-32 lg:[&_:is(button,a,input,textarea,select,[tabindex])]:scroll-mt-20">
      <h2 className="sr-only">Diagnostic Assessment and Comments</h2>

      <Tabs
        value={effectiveTab}
        onValueChange={(value) => onTabChange(value as "rubric" | "metrics" | "comments")}
        className="gap-3"
      >
        <TabsList
          aria-label="Submission review panels"
          activateOnFocus
          className="w-full group-data-horizontal/tabs:h-auto flex items-center p-1 sm:p-1.5 rounded-xl bg-muted/60 border border-border/80 gap-1 sm:gap-1.5"
        >
          {tabs.map((tab) => (
            <TabsTrigger
              key={tab.id}
              value={tab.id}
              id={`submission-tab-${tab.id}`}
              className="flex-1 flex items-center justify-center gap-1.5 sm:gap-2 py-2 sm:py-2.5 px-3 sm:px-4 group-data-[variant=default]/tabs-list:h-auto group-data-[variant=default]/tabs-list:rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer min-h-11 md:min-h-0 touch-manipulation data-active:bg-card data-active:text-foreground data-active:shadow-xs data-active:border-border/60!"
            >
              <span className="truncate">{tab.label}</span>
              {tab.id === "comments" && hasUnreadComments && (
                <Badge
                  variant="secondary"
                  className="h-auto rounded-full bg-primary/15 px-1.5 py-0.5 text-xs font-bold text-primary shrink-0"
                >
                  Unread
                </Badge>
              )}
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="comments" id="submission-tabpanel-comments">
          <Card className="py-0 overflow-hidden flex flex-col min-h-80 shadow-xs">
            <CardContent className="p-0 flex flex-col flex-1 min-h-0">
              {open &&
                (commentUserId ? (
                  <SubmissionCommentThread
                    key={`${commentUserId}:${submission.id}`}
                    userId={commentUserId}
                    target={{ submissionId: submission.id }}
                    location={{
                      submissionId: submission.id,
                      activityId: submission.activity_id,
                      studentId: submission.student_id,
                    }}
                    studentName={submission.student?.full_name}
                    compactHeader
                    open
                  />
                ) : (
                  <div
                    className="p-4 flex flex-col gap-3"
                    role="status"
                    aria-live="polite"
                    aria-label="Loading conversation"
                  >
                    <span className="sr-only">Loading conversation</span>
                    <Skeleton aria-hidden="true" className="h-5 w-44 rounded-md" />
                    <Skeleton aria-hidden="true" className="h-16 w-3/4 rounded-xl" />
                    <Skeleton aria-hidden="true" className="h-16 w-2/3 ml-auto rounded-xl" />
                  </div>
                ))}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="rubric" id="submission-tabpanel-rubric" className="flex flex-col gap-2.5">
          {submission.status === "rejected" && (
            <SubmissionRejectionCard submission={submission} onReupload={onReupload} />
          )}

          {submission.status === "processing" && (
            <Empty className="border border-warning/30 bg-warning/10 p-5 sm:p-6">
              <EmptyMedia variant="icon" className="bg-warning/20 text-warning-foreground">
                <Spinner />
              </EmptyMedia>
              <EmptyHeader>
                <EmptyTitle className="text-sm font-semibold">Analyzing Handwriting</EmptyTitle>
                <EmptyDescription className="text-xs">
                  Evaluating letter formation, spacing, slant, and baseline alignment.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}

          {(submission.status === "completed" || submission.status === "returned") && (
            <div className="flex flex-col gap-2.5">
              {hasCalibratedScores ? (
                <div className="flex flex-col gap-4">
                  <Card size="sm" className="border-border/80 shadow-none gap-2.5">
                    <CardHeader className="items-center">
                      <CardTitle
                        as="h3"
                        className="flex items-center gap-2 text-base sm:text-lg font-semibold text-foreground truncate"
                      >
                        {compositeBandMeta && (
                          <span
                            className={cn("size-2.5 rounded-full shrink-0", compositeBandMeta.dotColor)}
                            aria-hidden="true"
                          />
                        )}
                        <span className="truncate">
                          {compositeBandMeta?.label ?? "Overall Score"}
                        </span>
                      </CardTitle>
                      {compositeScore !== null && compositeScore !== undefined && (
                        <CardAction>
                          <Badge
                            variant="outline"
                            className="h-auto rounded-md text-xs font-semibold font-sans tabular-nums text-muted-foreground bg-muted/60 px-2 py-0.5 border-border/60 shrink-0"
                          >
                            {Math.round(compositeScore)}% overall
                          </Badge>
                        </CardAction>
                      )}
                    </CardHeader>
                    {compositeScore !== null && compositeScore !== undefined && (
                      <CardContent>
                        <BandPositionBar
                          score={compositeScore}
                          height="sm"
                          showBandLabels={false}
                          showThresholds={true}
                          ariaLabel={`Overall score: ${Math.round(compositeScore)}%`}
                          ariaValueText={`${Math.round(compositeScore)}% overall`}
                        />
                      </CardContent>
                    )}
                  </Card>

                  <Card className="border-border/80 shadow-none py-0 gap-0">
                    <CardHeader className="px-4 py-3">
                      <CardTitle as="h3" className="text-sm font-semibold text-foreground">
                        Skill breakdown
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="divide-y divide-border/60 border-t border-border/60 p-0">
                      {criteria.map((c) => {
                        const isCriterionNA = c.score === null || c.score === undefined;
                        const isSelected = selectedCriterion === c.name;
                        const isTop = topStrength?.key === c.key;
                        const isFocus = practiceFocus?.key === c.key;
                        const highlightBadge = isTop
                          ? "top_strength"
                          : isFocus
                            ? "practice_focus"
                            : null;
                        const alertCount = criterionAttentionCounts[c.name] ?? 0;
                        const guide = CRITERIA_GUIDE[c.name];
                        const resolvedTip = isSelected ? resolvedTipsByKey[c.key] : null;

                        return (
                          <CriterionFeedbackRow
                            key={c.key}
                            criterionKey={c.key}
                            label={c.name}
                            score={c.score ?? null}
                            band={c.band}
                            notApplicable={isCriterionNA}
                            highlightBadge={highlightBadge}
                            subtitleMeta={
                              alertCount > 0 ? (
                                <span className="text-xs font-medium text-band-1-text tabular-nums">
                                  {alertCount} {alertCount === 1 ? "alert" : "alerts"}
                                </span>
                              ) : null
                            }
                            isActive={isSelected}
                            showDiagnosticNote={isSelected}
                            showPositionBar={false}
                            notApplicableNote={
                              c.name === "Spacing" && isCriterionNA
                                ? spacingNotApplicableReason
                                : c.name === "Slant Uniformity" && isCriterionNA
                                  ? slantNotApplicableReason
                                  : null
                            }
                            diagnosticNoteOverride={
                              resolvedTip?.observation ?? guide?.rubricGoal ?? null
                            }
                            homePracticeTip={resolvedTip?.tip ?? null}
                            tipLabel={
                              resolvedTip ? getWritingTipLabel(resolvedTip.tone) : "Writing tip:"
                            }
                            onInspect={() => {
                              onSelectCriterion(isSelected ? null : c.name);
                            }}
                          />
                        );
                      })}
                    </CardContent>
                  </Card>

                  <AssistiveNotice audience="teacher" variant="inline" className="px-0.5" />
                </div>
              ) : (
                <div className="flex flex-col gap-4">
                  {submission.manual_score && !isRubricFormOpen ? (
                    <>
                      <Card size="sm" className="border-border/80 shadow-none gap-2.5">
                        <CardHeader className="items-center">
                          <CardTitle
                            as="h3"
                            className="flex items-center gap-2 text-base sm:text-lg font-semibold text-foreground truncate"
                          >
                            {recordedComposite && (
                              <span
                                className={cn(
                                  "size-2.5 rounded-full shrink-0",
                                  recordedComposite.overallBandMeta.dotColor
                                )}
                                aria-hidden="true"
                              />
                            )}
                            <span className="truncate">
                              {recordedComposite?.overallBandMeta.label ?? "Teacher Benchmark"}
                            </span>
                          </CardTitle>
                          <CardAction className="flex items-center gap-2 shrink-0">
                            {recordedComposite && (
                              <Badge
                                variant="outline"
                                className="h-auto rounded-md text-xs font-semibold font-sans tabular-nums text-muted-foreground bg-muted/60 px-2 py-0.5 border-border/60"
                              >
                                {recordedComposite.isComplete
                                  ? `${recordedComposite.totalPoints}/${recordedComposite.maxPoints} pts · ${recordedComposite.avgPercentage}%`
                                  : `${recordedComposite.totalPoints}/${recordedComposite.maxPoints} pts`}
                              </Badge>
                            )}
                            {canEditRubric && (
                              <Button
                                ref={editButtonRef}
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={onStartEditingRubric}
                                className="h-11 md:h-8 min-h-11 md:min-h-0 px-3 md:px-2.5 text-xs rounded-lg text-primary border-primary/30 hover:bg-primary/10 shrink-0 font-medium"
                                aria-label="Edit recorded rubric scores"
                              >
                                <Edit3 data-icon="inline-start" aria-hidden="true" />
                                <span>Edit</span>
                              </Button>
                            )}
                          </CardAction>
                        </CardHeader>
                        {recordedComposite?.isComplete && (
                          <CardContent>
                            <BandPositionBar
                              score={recordedComposite.avgPercentage}
                              height="sm"
                              showBandLabels={false}
                              showThresholds={true}
                              ariaLabel={`Teacher benchmark score: ${recordedComposite.avgPercentage}%`}
                              ariaValueText={`${recordedComposite.avgPercentage}% overall`}
                            />
                          </CardContent>
                        )}
                      </Card>

                      <Card
                        role="group"
                        aria-label="Recorded criterion breakdown"
                        className="border-border/80 shadow-none py-0 gap-0"
                      >
                        <CardHeader className="px-4 py-3">
                          <CardTitle as="h3" className="text-sm font-semibold text-foreground">
                            Skill breakdown
                          </CardTitle>
                        </CardHeader>
                        <CardContent className="divide-y divide-border/60 border-t border-border/60 p-0">
                          {RUBRIC_CRITERIA.map((criterion) => {
                            const bandValue = submission.manual_score?.[criterion.key] ?? null;
                            const isSpacingNA =
                              criterion.key === "spacing_band" && bandValue == null;
                            const isSelected = selectedCriterion === criterion.shortName;
                            const attentionCount =
                              criterionAttentionCounts[criterion.shortName] ?? 0;
                            const metric = extractCriterionCVMetric(
                              criterion.key,
                              submission.measurement
                            );
                            const guide = CRITERIA_GUIDE[criterion.shortName];
                            const resolvedTip = isSelected
                              ? resolvedTipsByKey[criterion.criterionKey]
                              : null;

                            return (
                              <CriterionFeedbackRow
                                key={criterion.key}
                                criterionKey={criterion.criterionKey}
                                label={criterion.shortName}
                                score={null}
                                band={isSpacingNA ? null : bandValue}
                                notApplicable={isSpacingNA}
                                subtitleMeta={
                                  metric || attentionCount > 0 ? (
                                    <>
                                      {metric && (
                                        <Badge
                                          variant="outline"
                                          className={cn(
                                            "h-auto gap-1 px-1.5 py-0.5 rounded text-xs font-sans font-medium tabular-nums",
                                            metric.badgeClass
                                          )}
                                          title={`CV Measurement: ${metric.value} (${metric.target}) - ${metric.status}`}
                                        >
                                          <span
                                            className={cn("size-1.5 rounded-full", metric.dotClass)}
                                            aria-hidden="true"
                                          />
                                          <span>{metric.value}</span>
                                        </Badge>
                                      )}
                                      {attentionCount > 0 && (
                                        <span className="text-xs font-medium text-band-1-text tabular-nums">
                                          {attentionCount}{" "}
                                          {attentionCount === 1 ? "alert" : "alerts"}
                                        </span>
                                      )}
                                    </>
                                  ) : null
                                }
                                isActive={isSelected}
                                showDiagnosticNote={isSelected}
                                showPositionBar={false}
                                notApplicableNote={isSpacingNA ? spacingNotApplicableReason : null}
                                diagnosticNoteOverride={
                                  resolvedTip?.observation ?? guide?.rubricGoal ?? null
                                }
                                homePracticeTip={resolvedTip?.tip ?? null}
                                tipLabel={
                                  resolvedTip ? getWritingTipLabel(resolvedTip.tone) : "Writing tip:"
                                }
                                onInspect={() => {
                                  onSelectCriterion(isSelected ? null : criterion.shortName);
                                }}
                              />
                            );
                          })}
                        </CardContent>
                      </Card>
                    </>
                  ) : canEditRubric ? (
                    <ManualRubricEntryForm
                      key={submission.id}
                      submissionId={submission.id}
                      initialScores={submission.manual_score}
                      measurement={submission.measurement}
                      onSuccess={onSuccessEditingRubric}
                      onCancel={submission.manual_score ? onCancelEditingRubric : undefined}
                      onDirtyChange={onDirtyChange}
                      onFocusCriterion={onSelectCriterion}
                      canGoNext={canGoNext}
                      canRelease={canReleaseSubmission}
                      onSaveAndRelease={onSaveAndReleaseRubric}
                      onAdvanceNext={onAdvanceNext}
                      onNavigateBack={onNavigateBackToEdit}
                    />
                  ) : (
                    <Alert role="status">
                      <Info aria-hidden="true" />
                      <AlertDescription className="text-xs">
                        {scoringEngineStatus.isPending || scoringEngineStatus.isFetching
                          ? "Checking the active scoring mode…"
                          : scoringEngineStatus.isError
                            ? "Rubric editing is unavailable because the scoring mode could not be confirmed."
                            : "Manual rubric scoring is unavailable while calibrated scoring is active."}
                      </AlertDescription>
                    </Alert>
                  )}
                </div>
              )}
            </div>
          )}
        </TabsContent>

        {showMetricsTab && (
          <TabsContent value="metrics" id="submission-tabpanel-metrics" className="flex flex-col gap-2.5">
            <RawMeasurementsTable
              measurement={measurement}
              selectedCriterion={selectedCriterion}
              onSelectCriterion={onSelectCriterion}
              overlay={diagnosticOverlay}
              bands={submissionBandsByKey}
              scores={submissionScoresByKey}
              targetText={resolvedTargetText}
              submissionId={submission.id}
              notApplicableReasons={{
                spacing: spacingNotApplicableReason,
                slant: slantNotApplicableReason,
              }}
            />

            {desktopGuideCard}
          </TabsContent>
        )}
      </Tabs>

      {effectiveTab !== "comments" && (
        <div className="flex flex-col gap-2.5 pt-1">
          {!isRubricFormOpen && (
            <SubmissionLifecycleControls
              submission={submission}
              showRelease
              variant="completion"
              onNavigateNext={onNavigateNextStudent}
            />
          )}
          {variant === "page" && isSubmissionCompleted && (
            <Card size="sm" className="py-2.5 bg-muted/25 shadow-none">
              <CardContent className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-3 sm:px-3.5">
                <p className="text-xs text-muted-foreground leading-snug">
                  Need another photo? Returning keeps this attempt in history.
                </p>
                <SubmissionLifecycleControls
                  submission={submission}
                  showRelease={false}
                  variant="actions"
                  className="shrink-0"
                />
              </CardContent>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
