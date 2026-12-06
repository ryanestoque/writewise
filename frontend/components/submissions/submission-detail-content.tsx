"use client";

import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { BadgeCelebration } from "@/components/badge-celebration";
import { ResponsiveRichOverlayFooter } from "@/components/shared/responsive-rich-overlay";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { toast } from "@/components/ui/toast";
import {
  type Submission,
  type ScoreBand,
  useDeleteSubmission,
  useSubmissionImageUrl,
  useSubmissions,
  useSubmitManualScore,
} from "@/lib/hooks/use-submissions";
import { useReleaseSubmission, useActivityWork } from "@/lib/hooks/use-activity-work";
import { useScoringEngine } from "@/lib/hooks/use-scoring-engine";
import { useCommentAccountId, useUnreadCommentThreads } from "@/lib/hooks/use-comments";
import { useTeacherModals } from "@/components/teacher-modals-provider";
import type { GuideLines } from "@/components/shared/guide-line-overlay";
import {
  extractDiagnosticOverlay,
  getAttentionItems,
  type CriterionFilter,
  type DiagnosticOverlayData,
  type ActiveAnnotationHover,
} from "@/components/shared/diagnostic-overlay";
import { ApiError } from "@/lib/utils/api-error";
import { isBlockingOverlayOpen, useKeyboardShortcutsEnabled } from "@/lib/utils/keyboard";
import { computeStrengthAndFocus, getBandFromScore } from "@/lib/utils/scoring";
import { cn } from "@/lib/utils";
import {
  SubmissionLifecycleControls,
  SubmissionReturnedAlert,
} from "./submission-lifecycle-controls";
import { SubmissionDetailHeader, formatDateFull } from "./submission-detail-header";
import {
  SubmissionMobileStickyBar,
  SubmissionWorksheetPane,
} from "./submission-worksheet-pane";
import { SubmissionAssessmentPane } from "./submission-assessment-pane";
import { SubmissionDetailDialogs } from "./submission-detail-dialogs";

export { formatDateFull };

const GUIDE_LINES_STORAGE_KEY = "writewise.inspector.showGuideLines";
const ACTIVE_TAB_STORAGE_KEY = "writewise.rubric.activeTab";

function readStoredGuideLines(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(GUIDE_LINES_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

function readStoredAssessmentTab(): "rubric" | "metrics" {
  if (typeof window === "undefined") return "rubric";
  try {
    return window.localStorage.getItem(ACTIVE_TAB_STORAGE_KEY) === "metrics"
      ? "metrics"
      : "rubric";
  } catch {
    return "rubric";
  }
}

export const CRITERION_NAME_TO_FILTER: Record<string, CriterionFilter> = {
  "Letter Formation": "letter_formation",
  "Spacing": "spacing",
  "Size Consistency": "size_consistency",
  "Slant": "slant",
  "Slant Angle": "slant",
  "Slant Uniformity": "slant",
  "Baseline Alignment": "baseline_alignment",
};

export const CRITERION_FILTER_TO_NAME: Record<CriterionFilter, string | null> = {
  all: null,
  letter_formation: "Letter Formation",
  spacing: "Spacing",
  size_consistency: "Size Consistency",
  slant: "Slant Uniformity",
  baseline_alignment: "Baseline Alignment",
};

function isUuid(text?: string | null): boolean {
  return Boolean(
    text &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(text.trim())
  );
}

export interface SubmissionDetailContentProps {
  submission: Submission;
  submissions?: Submission[];
  currentIndex?: number;
  onNavigate?: (submission: Submission) => void;
  activityTitle?: string;
  activityTargetText?: string;
  /** Called when the user triggers "close" — modal sets open=false, page navigates back */
  onClose?: () => void;
  /** Render mode affects layout: 'page' enables sticky image, 'modal' keeps dialog scroll container */
  variant: "page" | "modal";
  open?: boolean;
  initialView?: "details" | "comments";
}

export function SubmissionDetailContent({
  submission: initialSubmission,
  submissions,
  currentIndex,
  onNavigate,
  activityTitle,
  activityTargetText,
  onClose,
  variant,
  open = true,
  initialView = "details",
}: SubmissionDetailContentProps) {
  const { data: currentSubmissions } = useSubmissions(initialSubmission.activity_id);
  const submission =
    currentSubmissions?.find((row) => row.id === initialSubmission.id) ?? initialSubmission;
  const { openUpload } = useTeacherModals();
  const scoringEngine = useScoringEngine();
  const canEditRubric =
    scoringEngine.isSuccess &&
    !scoringEngine.isFetching &&
    scoringEngine.data === "manual" &&
    submission.status === "completed";

  const [shortcutsEnabled, setShortcutsEnabled] = useKeyboardShortcutsEnabled();
  const [isScrolledPastInspector, setIsScrolledPastInspector] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const worksheetColumnRef = useRef<HTMLDivElement>(null);

  const [selectedCriterionOverride, setSelectedCriterionOverride] = useState<{
    submissionId: string;
    name: string | null;
  } | null>(null);
  const [activeCriterionOverride, setActiveCriterionOverride] = useState<{
    submissionId: string;
    criterion: CriterionFilter;
  } | null>(null);
  const [showOverlay, setShowOverlay] = useState<boolean>(true);
  const [rightPaneTab, setRightPaneTabState] = useState<"rubric" | "metrics" | "comments">(() =>
    initialView === "comments" ? "comments" : readStoredAssessmentTab()
  );
  const [isEditingRubric, setIsEditingRubric] = useState(false);
  const [isRubricDirty, setIsRubricDirty] = useState(false);
  const [pendingNavTarget, setPendingNavTarget] = useState<Submission | null>(null);
  const [isConfirmingClose, setIsConfirmingClose] = useState(false);
  const [showGuideLines, setShowGuideLinesState] = useState<boolean>(() =>
    readStoredGuideLines()
  );
  const [criterionAnnouncement, setCriterionAnnouncement] = useState<string>("");
  const [selectedAttentionItem, setSelectedAttentionItem] =
    useState<ActiveAnnotationHover | null>(null);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);

  const editButtonRef = useRef<HTMLButtonElement>(null);
  const prevButtonRef = useRef<HTMLButtonElement>(null);
  const nextButtonRef = useRef<HTMLButtonElement>(null);

  const releaseMutation = useReleaseSubmission();
  const { mutateAsync: submitManualScoreAsync } = useSubmitManualScore();
  const deleteMutation = useDeleteSubmission();
  const { data: activityWorkStates } = useActivityWork(submission.activity_id);
  const currentWork = activityWorkStates?.find((row) => row.student_id === submission.student_id);
  const isSubmissionActive = currentWork?.active_submission_id === submission.id;
  const isSubmissionCompleted = submission.status === "completed";
  const isSubmissionRejected = submission.status === "rejected";
  const canReleaseSubmission = Boolean(
    isSubmissionCompleted && isSubmissionActive && !submission.released_at
  );

  const measurement = submission.measurement;
  const hasCalibratedScores = Boolean(
    measurement &&
      (measurement.composite_score !== null ||
        measurement.letter_formation_score !== null ||
        measurement.size_consistency_score !== null ||
        measurement.spacing_score !== null ||
        measurement.slant_score !== null ||
        measurement.baseline_alignment_score !== null)
  );

  // Reflect actual mounted rubric form state (including ungraded submissions) so key "0" and Escape behave accurately.
  const isRubricFormOpen =
    rightPaneTab === "rubric" &&
    !hasCalibratedScores &&
    canEditRubric &&
    (!submission.manual_score || isEditingRubric);

  const handleSaveAndReleaseRubric = useCallback(
    async (scores: {
      letter_formation_band: ScoreBand;
      size_consistency_band: ScoreBand;
      spacing_band: ScoreBand | null;
      slant_band: ScoreBand;
      baseline_alignment_band: ScoreBand;
    }) => {
      await submitManualScoreAsync({
        submissionId: submission.id,
        scores,
      });
      await releaseMutation.mutateAsync(submission.id);
      setIsEditingRubric(false);
      setIsRubricDirty(false);
      toast.add({ type: "success", title: "Assessment recorded and released to parent." });
    },
    [submission.id, submitManualScoreAsync, releaseMutation]
  );

  useEffect(() => {
    if (!isRubricDirty) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [isRubricDirty]);

  const handleProtectedClose = useCallback(() => {
    if (isRubricDirty) {
      setIsConfirmingClose(true);
      return;
    }
    onClose?.();
  }, [isRubricDirty, onClose]);

  const commentUserId = useCommentAccountId();
  const unreadComments = useUnreadCommentThreads(
    commentUserId ?? "",
    open && Boolean(submission.id) && Boolean(commentUserId)
  );
  const hasUnreadComments = Boolean(unreadComments.data?.has(submission.id));

  const setRightPaneTab = useCallback((tab: "rubric" | "metrics" | "comments") => {
    setRightPaneTabState(tab);
    if (tab === "rubric" || tab === "metrics") {
      try {
        window.localStorage.setItem(ACTIVE_TAB_STORAGE_KEY, tab);
      } catch {
        // ignore storage errors
      }
    }
  }, []);

  const toggleGuideLines = useCallback(() => {
    setShowGuideLinesState((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(GUIDE_LINES_STORAGE_KEY, String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  const requestNavigate = useCallback(
    (target: Submission) => {
      if (!onNavigate) return;
      if (isRubricDirty) {
        setPendingNavTarget(target);
        return;
      }
      onNavigate(target);
    },
    [onNavigate, isRubricDirty]
  );

  const restoreEditButtonFocus = useCallback(() => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        editButtonRef.current?.focus();
      });
    });
  }, []);

  const handleCancelEditingRubric = useCallback(() => {
    setIsEditingRubric(false);
    setIsRubricDirty(false);
    restoreEditButtonFocus();
  }, [restoreEditButtonFocus]);

  const handleSuccessEditingRubric = useCallback(() => {
    setIsEditingRubric(false);
    setIsRubricDirty(false);
    restoreEditButtonFocus();
  }, [restoreEditButtonFocus]);

  const handleScroll = useCallback(() => {
    if (!scrollContainerRef.current) return;
    setIsScrolledPastInspector(scrollContainerRef.current.scrollTop > 140);
  }, []);

  useEffect(() => {
    if (variant !== "page") return;
    const el = worksheetColumnRef.current;
    if (!el || typeof window === "undefined") return;

    const mediaQuery = window.matchMedia("(max-width: 1023px)");
    let observer: IntersectionObserver | null = null;

    const setupObserver = () => {
      observer?.disconnect();
      observer = null;
      if (!mediaQuery.matches) {
        setIsScrolledPastInspector(false);
        return;
      }
      observer = new IntersectionObserver(
        ([entry]) => {
          if (!entry) return;
          setIsScrolledPastInspector(
            !entry.isIntersecting && entry.boundingClientRect.bottom < 72
          );
        },
        { rootMargin: "-72px 0px 0px 0px", threshold: 0 }
      );
      observer.observe(el);
    };

    setupObserver();
    mediaQuery.addEventListener("change", setupObserver);
    return () => {
      mediaQuery.removeEventListener("change", setupObserver);
      observer?.disconnect();
    };
  }, [variant]);

  const {
    data: imageUrl,
    isLoading: isImageLoading,
    isError: isImageError,
    refetch: refetchImage,
  } = useSubmissionImageUrl(submission.image_path ?? null);

  const handleRetryImage = useCallback(() => {
    void refetchImage();
  }, [refetchImage]);

  const effectiveIndex = useMemo(() => {
    if (currentIndex !== undefined && currentIndex >= 0) {
      return currentIndex;
    }
    if (submissions && submission) {
      const idx = submissions.findIndex((s) => s.id === submission.id);
      if (idx >= 0) return idx;
      const studentIdx = submissions.findIndex(
        (s) => s.student_id && s.student_id === submission.student_id
      );
      if (studentIdx >= 0) return studentIdx;
    }
    return 0;
  }, [currentIndex, submissions, submission]);

  const hasMultipleSubmissions = Boolean(submissions && submissions.length > 1);
  const canGoPrev = hasMultipleSubmissions && effectiveIndex > 0;
  const canGoNext =
    hasMultipleSubmissions && effectiveIndex < (submissions?.length ?? 0) - 1;

  useEffect(() => {
    if (!canGoPrev && document.activeElement === prevButtonRef.current) {
      nextButtonRef.current?.focus();
    } else if (!canGoNext && document.activeElement === nextButtonRef.current) {
      prevButtonRef.current?.focus();
    }
  }, [canGoPrev, canGoNext]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || isBlockingOverlayOpen()) return;

      const isCharKey = e.key === "k" || e.key === "K" || e.key === "j" || e.key === "J";
      if (isCharKey && !shortcutsEnabled) return;

      const isPrev =
        e.key === "ArrowLeft" || e.key === "Left" || e.key === "k" || e.key === "K";
      const isNext =
        e.key === "ArrowRight" || e.key === "Right" || e.key === "j" || e.key === "J";

      if (!isPrev && !isNext) return;
      if (e.defaultPrevented) return;

      const target = e.target as HTMLElement | null;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        target?.isContentEditable ||
        target?.getAttribute?.("role") === "radio" ||
        target?.getAttribute?.("role") === "switch" ||
        target?.closest?.('fieldset[role="radiogroup"]') ||
        target?.closest?.('[data-slot="toggle-group"]') ||
        target?.getAttribute?.("role") === "tab" ||
        target?.closest?.('[role="tablist"]') ||
        target?.closest?.('[role="listbox"]') ||
        target?.closest?.('[data-slot="popover-content"]') ||
        target?.closest?.('[data-slot="button-group"]') ||
        target?.closest?.('[data-inspector-container="true"]')
      ) {
        return;
      }

      if (isPrev) {
        if (canGoPrev && submissions && onNavigate) {
          e.preventDefault();
          e.stopPropagation();
          requestNavigate(submissions[effectiveIndex - 1]);
        }
      } else if (isNext) {
        if (canGoNext && submissions && onNavigate) {
          e.preventDefault();
          e.stopPropagation();
          requestNavigate(submissions[effectiveIndex + 1]);
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [
    submissions,
    effectiveIndex,
    canGoPrev,
    canGoNext,
    onNavigate,
    requestNavigate,
    shortcutsEnabled,
  ]);

  const handleDelete = async () => {
    try {
      await deleteMutation.mutateAsync(submission.id);
      toast.add({ type: "success", title: "Attempt deleted" });
      setIsDeleteDialogOpen(false);

      if (submissions && submissions.length > 1 && onNavigate) {
        const remaining = submissions.filter((s) => s.id !== submission.id);
        if (remaining.length > 0) {
          const nextTarget = remaining[Math.min(effectiveIndex, remaining.length - 1)];
          onNavigate(nextTarget);
          return;
        }
      }

      onClose?.();
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        if (err.code === "SUBMISSION_NOT_FOUND") {
          toast.add({ type: "error", title: "This submission is no longer available." });
        } else {
          toast.add({ type: "error", title: err.message || "Could not delete this attempt." });
        }
      } else {
        toast.add({ type: "error", title: "Could not delete this attempt. Please try again." });
      }
    }
  };

  const handleNavigateNextStudent = useCallback(() => {
    if (canGoNext && submissions) {
      requestNavigate(submissions[effectiveIndex + 1]);
    }
  }, [canGoNext, submissions, effectiveIndex, requestNavigate]);

  const guideLines = useMemo((): GuideLines | null => {
    const raw = submission.measurement?.raw_output;
    if (!raw || typeof raw !== "object") return null;
    const gl = (raw as Record<string, unknown>).guide_lines;
    if (!gl || typeof gl !== "object") return null;
    const typed = gl as Record<string, unknown>;
    if (
      !Array.isArray(typed.baseline_y) ||
      !Array.isArray(typed.midline_y) ||
      !Array.isArray(typed.topline_y)
    ) {
      return null;
    }
    return gl as GuideLines;
  }, [submission.measurement?.raw_output]);

  const fallbackLineBounds = useMemo(() => {
    const raw = submission.measurement?.raw_output;
    if (!raw || typeof raw !== "object") return undefined;
    const lines = (raw as Record<string, unknown>).lines;
    if (!Array.isArray(lines)) return undefined;
    const bounds: Record<number, { minX: number; maxX: number }> = {};
    for (const line of lines) {
      if (!line || typeof line !== "object") continue;
      const lIdx = (line as Record<string, unknown>).line_index;
      const words = (line as Record<string, unknown>).words;
      if (typeof lIdx !== "number" || !Array.isArray(words) || words.length === 0) continue;
      let minX = Infinity;
      let maxX = -Infinity;
      for (const w of words) {
        if (!w || typeof w !== "object") continue;
        const bbox = (w as Record<string, unknown>).bbox;
        if (!Array.isArray(bbox) || bbox.length < 4) continue;
        const [x, , width] = bbox as number[];
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x + width);
      }
      if (minX !== Infinity && maxX !== -Infinity) {
        bounds[lIdx] = { minX, maxX };
      }
    }
    return Object.keys(bounds).length > 0 ? bounds : undefined;
  }, [submission.measurement?.raw_output]);

  const diagnosticOverlay = useMemo((): DiagnosticOverlayData | null => {
    return extractDiagnosticOverlay(submission.measurement);
  }, [submission.measurement]);

  const { topStrength, practiceFocus } = useMemo(() => {
    if (!hasCalibratedScores || !measurement) {
      return { topStrength: null, practiceFocus: null };
    }
    const scores = {
      letter_formation: measurement.letter_formation_score,
      size_consistency: measurement.size_consistency_score,
      spacing: measurement.spacing_score,
      slant: measurement.slant_score,
      baseline_alignment: measurement.baseline_alignment_score,
    };
    const bands = {
      letter_formation: getBandFromScore(measurement.letter_formation_score),
      size_consistency: getBandFromScore(measurement.size_consistency_score),
      spacing: getBandFromScore(measurement.spacing_score),
      slant: getBandFromScore(measurement.slant_score),
      baseline_alignment: getBandFromScore(measurement.baseline_alignment_score),
    };
    return computeStrengthAndFocus(scores, bands);
  }, [hasCalibratedScores, measurement]);

  const activeOverlayCriterion: CriterionFilter = useMemo(() => {
    if (activeCriterionOverride && activeCriterionOverride.submissionId === submission.id) {
      return activeCriterionOverride.criterion;
    }
    const weakest = diagnosticOverlay?.summary?.weakest_criterion as CriterionFilter | undefined;
    if (weakest && weakest in CRITERION_FILTER_TO_NAME) {
      return weakest;
    }
    if (practiceFocus?.key) {
      return practiceFocus.key;
    }
    return "all";
  }, [activeCriterionOverride, submission.id, diagnosticOverlay, practiceFocus]);

  const selectedCriterion: string | null = useMemo(() => {
    if (selectedCriterionOverride && selectedCriterionOverride.submissionId === submission.id) {
      return selectedCriterionOverride.name;
    }
    if (activeOverlayCriterion !== "all") {
      return CRITERION_FILTER_TO_NAME[activeOverlayCriterion] ?? null;
    }
    return null;
  }, [selectedCriterionOverride, submission.id, activeOverlayCriterion]);

  const setActiveOverlayCriterion = useCallback(
    (criterion: CriterionFilter) => {
      setSelectedAttentionItem(null);
      setActiveCriterionOverride({ submissionId: submission.id, criterion });
    },
    [submission.id]
  );

  const handleSelectCriterion = useCallback(
    (criterionName: string | null) => {
      setSelectedCriterionOverride({ submissionId: submission.id, name: criterionName });
      if (criterionName) {
        const mapped = CRITERION_NAME_TO_FILTER[criterionName];
        if (mapped) {
          setActiveOverlayCriterion(mapped);
        }
        setCriterionAnnouncement(
          `${criterionName} selected. Diagnostic guide and writing tips updated.`
        );
      } else {
        setActiveOverlayCriterion("all");
        setCriterionAnnouncement("All writing marks shown.");
      }
    },
    [submission.id, setActiveOverlayCriterion]
  );

  const handleChangeOverlayCriterion = useCallback(
    (c: CriterionFilter) => {
      setActiveOverlayCriterion(c);
      const items = getAttentionItems(diagnosticOverlay, c);
      if (c !== "all" && items.length > 0) {
        setSelectedAttentionItem(items[0]);
      } else {
        setSelectedAttentionItem(null);
      }
      const name = CRITERION_FILTER_TO_NAME[c] ?? null;
      setSelectedCriterionOverride({ submissionId: submission.id, name });
      if (name) {
        setCriterionAnnouncement(`Selected ${name} on writing marks overlay`);
      } else {
        setCriterionAnnouncement("Showing all writing marks");
      }
    },
    [submission.id, diagnosticOverlay, setActiveOverlayCriterion]
  );

  const criterionAttentionCounts = useMemo<Record<string, number>>(() => {
    const emptyCounts: Record<string, number> = {};
    if (!diagnosticOverlay) return emptyCounts;
    return {
      "Letter Formation":
        diagnosticOverlay.letter_formation?.annotations?.filter(
          (a) => a.severity === "needs_attention"
        ).length ?? 0,
      "Spacing":
        diagnosticOverlay.spacing?.annotations?.filter((a) => a.severity === "needs_attention")
          .length ?? 0,
      "Slant Uniformity":
        diagnosticOverlay.slant?.annotations?.filter((a) => a.severity === "needs_attention")
          .length ?? 0,
      "Slant Angle":
        diagnosticOverlay.slant?.annotations?.filter((a) => a.severity === "needs_attention")
          .length ?? 0,
      "Slant":
        diagnosticOverlay.slant?.annotations?.filter((a) => a.severity === "needs_attention")
          .length ?? 0,
      "Baseline Alignment":
        diagnosticOverlay.baseline?.annotations?.filter((a) => a.severity === "needs_attention")
          .length ?? 0,
      "Size Consistency":
        diagnosticOverlay.size?.annotations?.filter((a) => a.severity === "needs_attention")
          .length ?? 0,
    };
  }, [diagnosticOverlay]);

  const resolvedActivityTitle = useMemo(() => {
    if (activityTitle && !isUuid(activityTitle)) {
      return activityTitle.trim();
    }
    return null;
  }, [activityTitle]);

  const submissionTargetText = submission.activity?.target_text;
  const resolvedTargetText = useMemo(() => {
    if (activityTargetText && !isUuid(activityTargetText)) {
      return activityTargetText.trim();
    }
    if (submissionTargetText && !isUuid(submissionTargetText)) {
      return submissionTargetText.trim();
    }
    return null;
  }, [activityTargetText, submissionTargetText]);

  const detectedText = useMemo(() => {
    const raw = submission.measurement?.raw_output as Record<string, unknown> | undefined;
    return typeof raw?.detected_text === "string" ? raw.detected_text : null;
  }, [submission.measurement?.raw_output]);

  const casingMismatches = useMemo(() => {
    const raw = submission.measurement?.raw_output as Record<string, unknown> | undefined;
    if (Array.isArray(raw?.casing_mismatches) && raw.casing_mismatches.length > 0) {
      return raw.casing_mismatches as Array<{ expected: string; detected: string; note?: string }>;
    }
    if (resolvedTargetText && detectedText && resolvedTargetText !== detectedText) {
      const tgtWords = resolvedTargetText.trim().split(/\s+/);
      const detWords = detectedText.trim().split(/\s+/);
      const mismatches: Array<{ expected: string; detected: string; note?: string }> = [];
      const minLen = Math.min(tgtWords.length, detWords.length);
      for (let i = 0; i < minLen; i++) {
        const tw = tgtWords[i];
        const dw = detWords[i];
        if (tw !== dw && tw.toLowerCase() === dw.toLowerCase()) {
          mismatches.push({ expected: tw, detected: dw });
        } else if (
          tw.length > 0 &&
          dw.length > 0 &&
          tw[0] === tw[0].toUpperCase() &&
          tw[0] !== tw[0].toLowerCase() &&
          dw[0] === dw[0].toLowerCase() &&
          tw[0].toLowerCase() === dw[0].toLowerCase()
        ) {
          mismatches.push({ expected: tw, detected: dw });
        }
      }
      return mismatches;
    }
    return [];
  }, [submission.measurement?.raw_output, resolvedTargetText, detectedText]);

  const handleReupload = useCallback(() => {
    if (variant === "modal") {
      onClose?.();
    }
    openUpload({
      activityId: submission.activity_id,
      studentId: submission.student_id,
    });
  }, [variant, onClose, openUpload, submission.activity_id, submission.student_id]);

  const spacingNotApplicableReason = useMemo(() => {
    const reason = diagnosticOverlay?.spacing?.not_applicable_reason;
    if (reason) return reason;
    if (
      (hasCalibratedScores && measurement?.spacing_score == null) ||
      (submission.manual_score && submission.manual_score.spacing_band == null) ||
      (measurement && measurement.word_spacing_mean == null && measurement.raw_output != null)
    ) {
      return "Single-word sample: no word spacing to evaluate";
    }
    return null;
  }, [
    diagnosticOverlay?.spacing?.not_applicable_reason,
    hasCalibratedScores,
    measurement,
    submission.manual_score,
  ]);

  const slantNotApplicableReason = useMemo(() => {
    const isSlantUnavailable =
      (hasCalibratedScores && measurement?.slant_score == null) ||
      (measurement && measurement.slant_mean == null && measurement.raw_output != null);
    if (!isSlantUnavailable) return null;

    const raw = measurement?.raw_output as Record<string, unknown> | undefined;
    const slantAnalysis = raw?.slant_analysis as
      | { measured_words?: unknown; total_words?: unknown }
      | undefined;
    const measured =
      typeof slantAnalysis?.measured_words === "number" ? slantAnalysis.measured_words : null;
    const total =
      typeof slantAnalysis?.total_words === "number" ? slantAnalysis.total_words : null;

    if (measured === 0) {
      return "Slant was not scored because no clear vertical letter stems were detected for reliable angle measurement.";
    }
    if (measured !== null && total !== null && total > 0) {
      return `Slant was not scored because only ${measured} of ${total} words had clear vertical stems for reliable angle measurement.`;
    }
    return "Slant was not scored because not enough clear vertical letter stems were detected for reliable angle measurement.";
  }, [hasCalibratedScores, measurement]);

  return (
    <div
      data-page-studio={variant === "page" ? "true" : undefined}
      data-rubric-editing={isRubricFormOpen ? "true" : undefined}
      className={cn("w-full flex flex-col gap-0", variant === "modal" ? "flex-1 min-h-0" : "")}
    >
      <div className="sr-only" role="status" aria-live="polite">
        {criterionAnnouncement}
      </div>

      <SubmissionDetailHeader
        submission={submission}
        variant={variant}
        resolvedActivityTitle={resolvedActivityTitle}
        onProtectedClose={handleProtectedClose}
        hasMultipleSubmissions={hasMultipleSubmissions}
        submissionsCount={submissions?.length ?? 0}
        effectiveIndex={effectiveIndex}
        canGoPrev={canGoPrev}
        canGoNext={canGoNext}
        prevButtonRef={prevButtonRef}
        nextButtonRef={nextButtonRef}
        onPrev={() => {
          if (canGoPrev && submissions) requestNavigate(submissions[effectiveIndex - 1]);
        }}
        onNext={() => {
          if (canGoNext && submissions) requestNavigate(submissions[effectiveIndex + 1]);
        }}
        isDeleting={deleteMutation.isPending}
        onRequestDelete={() => setIsDeleteDialogOpen(true)}
        shortcutsEnabled={shortcutsEnabled}
        onToggleShortcuts={setShortcutsEnabled}
      />

      <Separator />

      <div
        ref={variant === "modal" ? scrollContainerRef : undefined}
        onScroll={variant === "modal" ? handleScroll : undefined}
        className={cn(
          "flex flex-col gap-2 sm:gap-3",
          variant === "modal"
            ? "flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain py-2 sm:py-3"
            : "py-2 sm:py-3"
        )}
      >
        <SubmissionReturnedAlert submission={submission} />
        <BadgeCelebration
          submissionId={submission.id}
          studentName={submission.student?.full_name ?? "Student"}
          visible={open && isSubmissionCompleted && Boolean(submission.released_at)}
        />

        <div className="relative">
          <SubmissionMobileStickyBar
            visible={isScrolledPastInspector}
            variant={variant}
            imageUrl={imageUrl}
            studentName={submission.student?.full_name}
            isRejected={isSubmissionRejected}
            selectedCriterion={selectedCriterion}
            onScrollToImage={() => {
              if (variant === "modal") {
                scrollContainerRef.current?.scrollTo({ top: 0, behavior: "smooth" });
              } else {
                worksheetColumnRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
              }
            }}
          />

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6 lg:items-start">
            <SubmissionWorksheetPane
              worksheetColumnRef={worksheetColumnRef}
              variant={variant}
              submission={submission}
              imageUrl={imageUrl}
              isImageLoading={isImageLoading}
              isImageError={isImageError}
              onRetryImage={handleRetryImage}
              isSubmissionRejected={isSubmissionRejected}
              hasCalibratedScores={hasCalibratedScores}
              diagnosticOverlay={diagnosticOverlay}
              activeOverlayCriterion={activeOverlayCriterion}
              onChangeOverlayCriterion={handleChangeOverlayCriterion}
              showOverlay={showOverlay}
              onToggleOverlay={setShowOverlay}
              selectedAttentionItem={selectedAttentionItem}
              onSelectAttentionItem={setSelectedAttentionItem}
              showGuideLines={showGuideLines}
              onToggleGuideLines={toggleGuideLines}
              guideLines={guideLines}
              fallbackLineBounds={fallbackLineBounds}
              resolvedTargetText={resolvedTargetText}
              casingMismatches={casingMismatches}
            />

            <SubmissionAssessmentPane
              submission={submission}
              variant={variant}
              open={open}
              rightPaneTab={rightPaneTab}
              onTabChange={setRightPaneTab}
              hasUnreadComments={hasUnreadComments}
              commentUserId={commentUserId}
              hasCalibratedScores={hasCalibratedScores}
              isSubmissionRejected={isSubmissionRejected}
              isSubmissionCompleted={isSubmissionCompleted}
              canEditRubric={canEditRubric}
              isRubricFormOpen={isRubricFormOpen}
              scoringEngineStatus={{
                isPending: scoringEngine.isPending,
                isFetching: scoringEngine.isFetching,
                isError: scoringEngine.isError,
              }}
              editButtonRef={editButtonRef}
              onStartEditingRubric={() => setIsEditingRubric(true)}
              onCancelEditingRubric={handleCancelEditingRubric}
              onSuccessEditingRubric={handleSuccessEditingRubric}
              onDirtyChange={setIsRubricDirty}
              onSaveAndReleaseRubric={handleSaveAndReleaseRubric}
              canReleaseSubmission={canReleaseSubmission}
              canGoNext={canGoNext}
              onAdvanceNext={() => {
                if (canGoNext && submissions && onNavigate) {
                  setIsRubricDirty(false);
                  onNavigate(submissions[effectiveIndex + 1]);
                }
              }}
              onNavigateBackToEdit={() => {
                if (onNavigate) {
                  onNavigate(submission);
                  setIsEditingRubric(true);
                }
              }}
              onNavigateNextStudent={
                canGoNext && submissions ? handleNavigateNextStudent : undefined
              }
              onReupload={handleReupload}
              selectedCriterion={selectedCriterion}
              onSelectCriterion={handleSelectCriterion}
              diagnosticOverlay={diagnosticOverlay}
              criterionAttentionCounts={criterionAttentionCounts}
              topStrength={topStrength}
              practiceFocus={practiceFocus}
              spacingNotApplicableReason={spacingNotApplicableReason}
              slantNotApplicableReason={slantNotApplicableReason}
              resolvedTargetText={resolvedTargetText}
            />
          </div>
        </div>
      </div>

      {variant === "modal" ? (
        <>
          <Separator />
          <ResponsiveRichOverlayFooter className="pt-2 sm:pt-3 shrink-0 flex flex-row items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 flex-wrap">
              <SubmissionLifecycleControls
                submission={submission}
                showRelease={false}
                variant="actions"
              />
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleProtectedClose}
              className="h-11 md:h-9 min-h-11 md:min-h-0 px-3.5 text-xs font-medium rounded-lg ml-auto"
            >
              Close
            </Button>
          </ResponsiveRichOverlayFooter>
        </>
      ) : null}

      <SubmissionDetailDialogs
        studentName={submission.student?.full_name}
        pendingNavTarget={pendingNavTarget}
        onCancelNavTarget={() => setPendingNavTarget(null)}
        onConfirmDiscardAndNavigate={(target) => {
          setPendingNavTarget(null);
          setIsRubricDirty(false);
          onNavigate?.(target);
        }}
        isDeleteDialogOpen={isDeleteDialogOpen}
        onDeleteDialogOpenChange={setIsDeleteDialogOpen}
        isDeleting={deleteMutation.isPending}
        onConfirmDelete={() => void handleDelete()}
        isConfirmingClose={isConfirmingClose}
        onConfirmingCloseChange={(isOpen) => {
          if (!isOpen) setIsConfirmingClose(false);
        }}
        onConfirmDiscardAndClose={() => {
          setIsConfirmingClose(false);
          setIsRubricDirty(false);
          onClose?.();
        }}
      />
    </div>
  );
}
