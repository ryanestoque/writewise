"use client";

import { useState, useEffect, useId } from "react";
import Link from "next/link";
import { toast } from "@/components/ui/toast";
import { useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  ClipboardList,
  MessageSquare,
  CheckCircle2,
  Check,
  Camera,
  RotateCcw,
  XIcon,
} from "lucide-react";
import { useGradebookActions, type GradebookCell } from "@/lib/hooks/use-gradebook";
import { ApiError } from "@/lib/utils/api-error";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useTeacherModals } from "@/components/teacher-modals-provider";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { PointsField, validPointsInput } from "./points-field";
import { WorkGradeDetails } from "./work-grade-details";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { SubmissionCommentPicker } from "@/components/comments/submission-comment-picker";
import { BandBadge } from "@/components/shared/band-badge";
import { AssistiveNotice } from "@/components/shared/assistive-notice";
import { getBandFromScore, PARENT_BAND_EXPLANATIONS } from "@/lib/utils/scoring";
import { isBlockingOverlayOpen } from "@/lib/utils/keyboard";

export function WorkGradeSheet({
  userId,
  cell,
  open,
  onOpenChange,
  studentName,
  activityTitle,
  initialView = "work",
  hasPrevStudent = false,
  hasNextStudent = false,
  studentPosition = null,
  hasUnreadComments = false,
  onNavigateStudent,
  accountActive,
}: {
  userId: string;
  cell: GradebookCell | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  studentName?: string;
  activityTitle?: string;
  initialView?: "work" | "comments";
  hasPrevStudent?: boolean;
  hasNextStudent?: boolean;
  studentPosition?: { current: number; total: number } | null;
  hasUnreadComments?: boolean;
  onNavigateStudent?: (direction: "prev" | "next") => void;
  accountActive?: boolean;
}) {
  const actions = useGradebookActions(userId);
  const client = useQueryClient();
  const { openUpload } = useTeacherModals();
  const currentKey = `${cell?.student_id}:${cell?.activity_id}`;
  const [prevKey, setPrevKey] = useState(currentKey);
  const [override, setOverride] = useState(
    cell?.points_override !== null && cell?.points_override !== undefined
      ? String(cell.points_override)
      : ""
  );
  const [error, setError] = useState<{ code?: string; message: string } | undefined>();
  const [view, setView] = useState<"work" | "comments">(initialView);
  const [confirmZero, setConfirmZero] = useState(false);
  const [confirmRelease, setConfirmRelease] = useState(false);
  const [savedDraft, setSavedDraft] = useState(false);
  const [showLifecycleDetails, setShowLifecycleDetails] = useState(false);
  const courseworkHeadingId = useId();

  if (prevKey !== currentKey) {
    setPrevKey(currentKey);
    setOverride(
      cell?.points_override !== null && cell?.points_override !== undefined
        ? String(cell.points_override)
        : ""
    );
    setError(undefined);
    setConfirmZero(false);
    setConfirmRelease(false);
    setSavedDraft(false);
  }

  useEffect(() => {
    if (!open || !onNavigateStudent) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (confirmZero || confirmRelease || isBlockingOverlayOpen()) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const targetEl = event.target as HTMLElement | null;
      if (
        targetEl &&
        (targetEl instanceof HTMLInputElement ||
          targetEl instanceof HTMLTextAreaElement ||
          targetEl instanceof HTMLSelectElement ||
          targetEl.isContentEditable ||
          targetEl.closest(
            '[role="tablist"], [role="menu"], [role="listbox"], [role="alertdialog"]'
          ))
      ) {
        return;
      }

      if (event.key === "ArrowLeft" || event.key === "k" || event.key === "K") {
        if (hasPrevStudent) {
          event.preventDefault();
          onNavigateStudent?.("prev");
        }
      } else if (event.key === "ArrowRight" || event.key === "j" || event.key === "J") {
        if (hasNextStudent) {
          event.preventDefault();
          onNavigateStudent?.("next");
        }
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onNavigateStudent, hasPrevStudent, hasNextStudent, confirmZero, confirmRelease]);

  if (!cell) return null;
  const target = { activityId: cell.activity_id, studentId: cell.student_id };
  const excused = cell.coursework_status === "Excused";
  const valid = validPointsInput(override, true, Number(cell.points_possible));
  const pending = Object.values(actions).some((action) => action.isPending);

  const compositeScore =
    cell.assessment_composite !== null ? Number(cell.assessment_composite) : null;
  const compositeBand = compositeScore !== null ? getBandFromScore(compositeScore) : null;
  const developmentalNote =
    compositeBand !== null
      ? PARENT_BAND_EXPLANATIONS[compositeBand]
      : cell.coursework_status === "Missing"
        ? null
        : "No assessment recorded for this attempt.";

  const savedOverrideStr =
    cell.points_override !== null && cell.points_override !== undefined
      ? String(cell.points_override)
      : "";
  const isOverrideDirty = override.trim() !== savedOverrideStr;

  async function run(task: () => Promise<unknown>, message: string, shouldClose = false) {
    setError(undefined);
    try {
      await task();
      toast.add({ type: "success", title: message });
      if (shouldClose) {
        onOpenChange(false);
      } else {
        setSavedDraft(true);
      }
    } catch (failure) {
      if (failure instanceof Error && failure.name === "AbortError") return;
      setError(
        failure instanceof ApiError && failure.code === "GRADE_REVISION_CONFLICT"
          ? {
              code: failure.code,
              message:
                "This grade changed in another session. Please refresh grade data to continue.",
            }
          : failure instanceof ApiError
            ? { code: failure.code, message: failure.message }
            : { message: "Could not save this work. Try again." }
      );
    }
  }

  const update = (
    body: Parameters<typeof actions.updateWork.mutateAsync>[0]["body"],
    message: string
  ) => run(() => actions.updateWork.mutateAsync({ ...target, body }), message, false);

  async function handleRefreshGrade() {
    setError(undefined);
    await client.invalidateQueries({ queryKey: ["gradebook", userId] });
    toast.add({ type: "success", title: "Grade data refreshed" });
  }

  async function handleReleaseGrade() {
    if (!cell || cell.grade_revision === null) return;
    try {
      await run(
        () =>
          actions.releaseGrade.mutateAsync({
            ...target,
            revision: cell.grade_revision!,
          }),
        "Grade released to parents.",
        true
      );
    } finally {
      setConfirmRelease(false);
    }
  }

  return (
    <Sheet
      open={open}
      onOpenChange={(value) => {
        if (!pending) onOpenChange(value);
      }}
    >
      <SheetContent
        side="right"
        showCloseButton={false}
        className="w-full sm:max-w-xl p-0 flex flex-col h-full bg-background border-l border-border shadow-warm-sm overflow-hidden"
      >
        <Tabs
          value={view}
          onValueChange={(value) => {
            if (!pending) setView(value as "work" | "comments");
          }}
          className="flex flex-col h-full gap-0 overflow-hidden"
        >
          {/* Drawer Header aligned with StudentDrillDownDrawer */}
          <SheetHeader className="p-5 sm:p-6 pb-0 sm:pb-0 bg-card border-b border-border shrink-0 flex flex-col gap-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex-1 min-w-0 flex flex-col gap-1">
                <SheetTitle className="font-heading text-lg sm:text-xl font-bold text-foreground leading-snug break-words">
                  {studentName ?? "Work grade"}
                </SheetTitle>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                  {activityTitle && (
                    <span className="truncate max-w-full" title={activityTitle}>
                      Activity:{" "}
                      <span className="font-medium text-foreground">“{activityTitle}”</span>
                    </span>
                  )}
                  {activityTitle && <span aria-hidden="true">•</span>}
                  <span className="font-medium tabular-nums shrink-0">
                    {cell.points_possible === null
                      ? "Bands only"
                      : `${cell.points_possible} pts`}
                  </span>
                </div>
                <SheetDescription className="sr-only">
                  {cell.points_possible !== null
                    ? `Coursework grading and handwriting assessment details for ${studentName ?? "student"}.`
                    : `Handwriting assessment details for ${studentName ?? "student"}.`}
                </SheetDescription>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {onNavigateStudent && (hasPrevStudent || hasNextStudent) && (
                  <TooltipProvider delay={200}>
                    <div
                      role="group"
                      className="flex items-center gap-1"
                      aria-label="Step between students"
                    >
                      <Tooltip>
                        <TooltipTrigger
                          render={
                            <Button
                              type="button"
                              variant="outline"
                              size="icon-sm"
                              disabled={!hasPrevStudent || pending}
                              onClick={() => onNavigateStudent("prev")}
                              aria-label="Previous student"
                              className="size-10 sm:size-9 cursor-pointer touch-manipulation"
                            />
                          }
                        >
                          <ChevronLeft aria-hidden="true" />
                        </TooltipTrigger>
                        <TooltipContent side="bottom" className="hidden sm:inline-flex">
                          <span>Previous student</span>
                          <KbdGroup>
                            <Kbd>←</Kbd>
                            <Kbd>K</Kbd>
                          </KbdGroup>
                        </TooltipContent>
                      </Tooltip>
                      {studentPosition && studentPosition.total > 1 && (
                        <span className="text-xs font-medium text-muted-foreground tabular-nums px-1">
                          {studentPosition.current}/{studentPosition.total}
                        </span>
                      )}
                      <Tooltip>
                        <TooltipTrigger
                          render={
                            <Button
                              type="button"
                              variant="outline"
                              size="icon-sm"
                              disabled={!hasNextStudent || pending}
                              onClick={() => onNavigateStudent("next")}
                              aria-label="Next student"
                              className="size-10 sm:size-9 cursor-pointer touch-manipulation"
                            />
                          }
                        >
                          <ChevronRight aria-hidden="true" />
                        </TooltipTrigger>
                        <TooltipContent side="bottom" className="hidden sm:inline-flex">
                          <span>Next student</span>
                          <KbdGroup>
                            <Kbd>→</Kbd>
                            <Kbd>J</Kbd>
                          </KbdGroup>
                        </TooltipContent>
                      </Tooltip>
                    </div>
                  </TooltipProvider>
                )}

                <SheetClose
                  render={
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      disabled={pending}
                      className="bg-secondary/80 hover:bg-secondary size-10 sm:size-9 cursor-pointer touch-manipulation"
                    />
                  }
                >
                  <XIcon aria-hidden="true" />
                  <span className="sr-only">Close sheet</span>
                </SheetClose>
              </div>
            </div>

            {/* Integrated Segmented Line Tab Bar */}
            <div className="-mx-5 sm:-mx-6 px-5 sm:px-6 pt-1">
              <TabsList
                variant="line"
                className="w-full grid grid-cols-2 h-auto -mb-px gap-0 rounded-none bg-transparent p-0"
              >
                <TabsTrigger
                  value="work"
                  disabled={pending}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap min-h-11 sm:min-h-10 data-active:text-primary data-active:after:bg-primary"
                >
                  <ClipboardList data-icon="inline-start" aria-hidden="true" />
                  <span>Work</span>
                </TabsTrigger>
                <TabsTrigger
                  value="comments"
                  disabled={pending}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap min-h-11 sm:min-h-10 data-active:text-primary data-active:after:bg-primary"
                >
                  <MessageSquare data-icon="inline-start" aria-hidden="true" />
                  <span>Comments</span>
                  {hasUnreadComments && view !== "comments" && (
                    <>
                      <span
                        className="size-2 rounded-full bg-primary shrink-0"
                        aria-hidden="true"
                      />
                      <span className="sr-only"> (unread)</span>
                    </>
                  )}
                </TabsTrigger>
              </TabsList>
            </div>
          </SheetHeader>

          <TabsContent
            value="comments"
            className="mt-0 flex min-h-0 flex-1 flex-col bg-card focus-visible:outline-none"
          >
            {open && view === "comments" && (
              <SubmissionCommentPicker
                key={`${userId}:${cell.activity_id}:${cell.student_id}`}
                userId={userId}
                scope={target}
                activeSubmissionId={cell.active_submission_id}
                studentName={studentName}
                open
              />
            )}
          </TabsContent>

          <TabsContent
            value="work"
            className="mt-0 flex-1 min-h-0 overflow-hidden focus-visible:outline-none"
          >
            <ScrollArea className="h-full">
              <div className="flex flex-col gap-5 p-5 sm:p-6">
                {/* Handwriting Diagnostic & Status Overview Card */}
                <Card size="sm" className="shadow-warm-sm">
                  <CardHeader>
                    <CardTitle
                      as="h3"
                      className="font-sans text-xs font-medium text-muted-foreground"
                    >
                      Handwriting Assessment
                    </CardTitle>
                    <CardDescription className="text-foreground">
                      {compositeScore !== null ? (
                        <span className="font-sans text-2xl sm:text-3xl font-bold tabular-nums leading-none">
                          {Math.round(compositeScore)}%
                        </span>
                      ) : (
                        <span className="text-sm font-medium text-muted-foreground">
                          Not yet assessed
                        </span>
                      )}
                    </CardDescription>
                    <CardAction>
                      <BandBadge
                        score={compositeScore}
                        size="default"
                        showDot
                        className="shrink-0"
                      />
                    </CardAction>
                  </CardHeader>

                  <CardContent className="flex flex-col gap-4">
                    {developmentalNote && (
                      <p className="text-xs text-muted-foreground leading-relaxed">
                        {developmentalNote}
                      </p>
                    )}

                    <Separator />

                    {/* Consolidated Worksheet & Grading Metadata */}
                    <dl className="grid grid-cols-2 gap-3 sm:gap-4">
                      <div className="flex flex-col gap-1 min-w-0">
                        <dt className="text-xs font-medium text-muted-foreground">
                          Worksheet Status
                        </dt>
                        <dd className="flex items-center gap-1.5 text-xs font-semibold text-foreground flex-wrap">
                          {cell.coursework_status === "Released" ? (
                            <>
                              <CheckCircle2
                                className="size-3.5 text-band-4-text shrink-0"
                                aria-hidden="true"
                              />
                              <span>Released to parents</span>
                            </>
                          ) : cell.coursework_status === "Missing" ? (
                            <>
                              <span
                                className="size-2 rounded-full bg-muted-foreground/50 shrink-0"
                                aria-hidden="true"
                              />
                              <span className="text-muted-foreground font-normal">
                                Awaiting upload
                              </span>
                            </>
                          ) : (
                            <>
                              <span
                                className="size-2 rounded-full bg-band-2 shrink-0"
                                aria-hidden="true"
                              />
                              <span>{cell.coursework_status}</span>
                            </>
                          )}
                          {cell.late && (
                            <Badge
                              variant="outline"
                              className="border-band-2/30 bg-band-2/15 text-band-2-text"
                            >
                              Late
                            </Badge>
                          )}
                        </dd>
                      </div>

                      <div className="flex flex-col gap-1 min-w-0">
                        <dt className="text-xs font-medium text-muted-foreground">
                          {cell.points_possible !== null ? "Grade Status" : "Scoring Source"}
                        </dt>
                        <dd className="flex items-center gap-1.5 text-xs font-semibold text-foreground flex-wrap">
                          {cell.points_possible !== null ? (
                            <>
                              <span>
                                {cell.publication === "released" ? "Released" : "Draft"}
                              </span>
                              {cell.assessment_source && (
                                <span className="font-normal text-muted-foreground">
                                  ·{" "}
                                  {cell.assessment_source === "manual"
                                    ? "Teacher rubric"
                                    : "Calibrated"}
                                </span>
                              )}
                            </>
                          ) : (
                            <span>
                              {cell.assessment_source === "manual"
                                ? "Teacher rubric"
                                : cell.assessment_source
                                  ? "Calibrated"
                                  : "Bands only"}
                            </span>
                          )}
                        </dd>
                      </div>
                    </dl>
                  </CardContent>

                  <CardFooter className="border-t">
                    {cell.active_submission_id ? (
                      <Button
                        nativeButton={false}
                        variant="outline"
                        size="sm"
                        className="w-full min-h-10 sm:min-h-9 justify-center border-primary/25 bg-primary/5 text-primary hover:bg-primary/10 hover:text-primary font-medium"
                        render={
                          <Link
                            href={`/activities/${cell.activity_id}/submissions/${cell.active_submission_id}`}
                          />
                        }
                      >
                        <span>View worksheet</span>
                        <ExternalLink
                          data-icon="inline-end"
                          className="opacity-75"
                          aria-hidden="true"
                        />
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        className="w-full min-h-10 sm:min-h-9 justify-center cursor-pointer"
                        onClick={() =>
                          openUpload({
                            activityId: cell.activity_id,
                            studentId: cell.student_id,
                          })
                        }
                      >
                        <Camera data-icon="inline-start" aria-hidden="true" />
                        <span>Scan / Upload worksheet</span>
                      </Button>
                    )}
                  </CardFooter>
                </Card>

                {/* Coursework Points Section (Only when points_possible !== null) */}
                {cell.points_possible !== null ? (
                  <Card size="sm" className="shadow-warm-sm" aria-labelledby={courseworkHeadingId}>
                    <CardHeader>
                      <CardTitle id={courseworkHeadingId} as="h3" className="text-sm font-semibold">
                        Coursework Points
                      </CardTitle>
                      <CardDescription className="text-xs leading-relaxed">
                        {cell.grade_revision !== null
                          ? `Revision #${cell.grade_revision} · ${
                              cell.points_override !== null
                                ? "Overridden by teacher"
                                : "From rubric"
                            }`
                          : "Saved point overrides stay in draft until released to parents."}
                      </CardDescription>
                    </CardHeader>

                    <CardContent className="flex flex-col gap-4">
                      <dl className="grid grid-cols-2 gap-3 rounded-lg border border-border/70 bg-muted/30 px-3.5 py-2.5">
                        <div className="flex flex-col gap-0.5">
                          <dt className="text-xs font-medium text-muted-foreground">
                            Automatic
                          </dt>
                          <dd className="font-sans text-sm font-semibold tabular-nums text-foreground">
                            {cell.automatic_points !== null
                              ? `${cell.automatic_points} pts`
                              : "—"}
                          </dd>
                        </div>
                        <div className="flex flex-col gap-0.5">
                          <dt className="text-xs font-medium text-muted-foreground">
                            Current
                          </dt>
                          <dd className="font-sans text-sm font-semibold tabular-nums text-foreground">
                            {cell.final_points ?? "—"} / {cell.points_possible} pts
                          </dd>
                        </div>
                      </dl>

                      <form
                        className="flex flex-col gap-3"
                        onSubmit={(event) => {
                          event.preventDefault();
                          if (!valid) {
                            setError({
                              message: `Enter points from 0 to ${cell.points_possible}, with up to two decimal places.`,
                            });
                            return;
                          }
                          void update({ points_override: override }, "Override saved as draft.");
                        }}
                      >
                        <PointsField
                          value={override}
                          onChange={(val) => {
                            setOverride(val);
                            setError(undefined);
                            setSavedDraft(false);
                          }}
                          error={error?.message}
                          label="Teacher point override"
                          disabled={pending}
                          hint={`Use 0 to ${cell.points_possible} points. An override persists across new attempts until cleared.`}
                        />

                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <Button
                            type="submit"
                            size="sm"
                            className="min-h-10 sm:min-h-9"
                            disabled={pending || !valid}
                          >
                            {actions.updateWork.isPending ? (
                              <>
                                <Spinner data-icon="inline-start" aria-hidden="true" />
                                Saving…
                              </>
                            ) : savedDraft ? (
                              <>
                                <Check data-icon="inline-start" aria-hidden="true" />
                                Saved
                              </>
                            ) : (
                              "Save override"
                            )}
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="min-h-10 sm:min-h-9"
                            disabled={pending || cell.points_override === null}
                            onClick={() => {
                              setOverride("");
                              void update(
                                { points_override: null },
                                "Override cleared. Restored automatic grade."
                              );
                            }}
                          >
                            Clear override
                          </Button>

                          <AlertDialog open={confirmZero} onOpenChange={setConfirmZero}>
                            <AlertDialogTrigger
                              render={
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  className="min-h-10 sm:min-h-9"
                                  disabled={pending}
                                />
                              }
                            >
                              Mark uncollected (0 pts)
                            </AlertDialogTrigger>
                            <AlertDialogContent size="sm">
                              <AlertDialogHeader>
                                <AlertDialogTitle>Mark uncollected (0 pts)?</AlertDialogTitle>
                                <AlertDialogDescription>
                                  This saves a draft score of 0 / {cell.points_possible} points for{" "}
                                  {studentName ?? "this student"}. It stays hidden from parents until
                                  released.
                                </AlertDialogDescription>
                              </AlertDialogHeader>
                              <AlertDialogFooter>
                                <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
                                <AlertDialogAction
                                  disabled={pending}
                                  onClick={() => {
                                    setConfirmZero(false);
                                    setOverride("0");
                                    void update({ points_override: "0" }, "Zero saved as draft.");
                                  }}
                                >
                                  Confirm 0 pts
                                </AlertDialogAction>
                              </AlertDialogFooter>
                            </AlertDialogContent>
                          </AlertDialog>
                        </div>
                      </form>

                      {/* Conflict Recovery */}
                      {error?.code === "GRADE_REVISION_CONFLICT" && (
                        <div>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="text-xs min-h-10 sm:min-h-9"
                            onClick={() => void handleRefreshGrade()}
                          >
                            <RotateCcw data-icon="inline-start" aria-hidden="true" />
                            <span>Refresh grade data</span>
                          </Button>
                        </div>
                      )}
                    </CardContent>

                    <CardFooter className="border-t flex-col items-stretch gap-2">
                      {isOverrideDirty && (
                        <Alert className="border-band-2/30 bg-band-2/10 text-band-2-text *:data-[slot=alert-description]:text-band-2-text">
                          <AlertCircle aria-hidden="true" />
                          <AlertDescription className="text-xs">
                            Save or discard your pending point override before releasing to parents.
                          </AlertDescription>
                        </Alert>
                      )}

                      <AlertDialog
                        open={confirmRelease}
                        onOpenChange={(value) => {
                          if (!pending) setConfirmRelease(value);
                        }}
                      >
                        <AlertDialogTrigger
                          render={
                            <Button
                              type="button"
                              className="w-full min-h-10 sm:min-h-9"
                              disabled={
                                pending ||
                                excused ||
                                cell.final_points === null ||
                                cell.grade_revision === null ||
                                cell.publication === "released" ||
                                isOverrideDirty
                              }
                            />
                          }
                        >
                          {actions.releaseGrade.isPending ? (
                            <>
                              <Spinner data-icon="inline-start" aria-hidden="true" />
                              <span>Releasing…</span>
                            </>
                          ) : cell.publication === "released" ? (
                            "Grade already released to parents"
                          ) : (
                            "Release grade to parents"
                          )}
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>Release grade to parents?</AlertDialogTitle>
                            <AlertDialogDescription>
                              Confirm releasing{" "}
                              <strong className="text-foreground">
                                {cell.final_points} / {cell.points_possible} pts
                              </strong>{" "}
                              (Revision #{cell.grade_revision}) for{" "}
                              {studentName ?? "this student"}. This publishes the final point score
                              directly to the parent portal.
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
                            <AlertDialogAction
                              disabled={pending}
                              onClick={() => void handleReleaseGrade()}
                            >
                              {actions.releaseGrade.isPending ? (
                                <>
                                  <Spinner data-icon="inline-start" aria-hidden="true" />
                                  <span>Releasing…</span>
                                </>
                              ) : (
                                "Confirm Release"
                              )}
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                      {cell.publication !== "released" &&
                        cell.final_points !== null &&
                        !isOverrideDirty && (
                          <p className="text-xs text-muted-foreground text-center">
                            Publishes this numerical grade to the parent portal. Handwriting
                            assessment is managed separately.
                          </p>
                        )}
                    </CardFooter>
                  </Card>
                ) : null}

                {/* Submission Lifecycle & Exceptions */}
                <Accordion
                  multiple
                  value={showLifecycleDetails ? ["lifecycle"] : []}
                  onValueChange={(val) =>
                    setShowLifecycleDetails(
                      Array.isArray(val) ? val.includes("lifecycle") : val === "lifecycle"
                    )
                  }
                  className="rounded-xl border border-border bg-card shadow-warm-sm"
                >
                  <AccordionItem value="lifecycle" className="border-0">
                    <AccordionTrigger className="px-4 py-3.5 text-sm font-medium text-foreground items-center min-h-11 sm:min-h-10 cursor-pointer hover:no-underline hover:bg-muted/25 transition-colors">
                      <span>Submission lifecycle &amp; exceptions</span>
                    </AccordionTrigger>
                    <AccordionContent className="pt-3 pb-4 border-t border-border/70">
                      {showLifecycleDetails && (
                        <WorkGradeDetails
                          key={`${userId}:${cell.activity_id}:${cell.student_id}`}
                          userId={userId}
                          cell={cell}
                          studentName={studentName}
                          accountActive={accountActive}
                        />
                      )}
                    </AccordionContent>
                  </AccordionItem>
                </Accordion>

                {compositeScore !== null && (
                  <AssistiveNotice
                    audience="teacher"
                    variant="inline"
                    showLink={false}
                    className="px-1"
                  />
                )}
              </div>
            </ScrollArea>
          </TabsContent>
        </Tabs>
      </SheetContent>
    </Sheet>
  );
}
