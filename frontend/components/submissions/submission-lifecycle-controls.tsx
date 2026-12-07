"use client";

import { useId, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { toast } from "@/components/ui/toast";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import { Badge } from "@/components/ui/badge";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import {
  AlertCircle,
  AlertTriangle,
  Table2,
  Send,
  RotateCcw,
  ExternalLink,
  CheckCircle2,
  ArrowRight,
} from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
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
import {
  ResponsiveModal,
  ResponsiveModalBody,
  ResponsiveModalContent,
  ResponsiveModalDescription,
  ResponsiveModalFooter,
  ResponsiveModalHeader,
  ResponsiveModalTitle,
} from "@/components/shared/responsive-modal";
import { Field, FieldGroup, FieldLabel, FieldDescription, FieldError } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  useActivityWork,
  useReturnSubmission,
  useReleaseSubmission,
  useReleaseActivity,
  useUpdateStudentWork,
  type ActivityWorkState,
} from "@/lib/hooks/use-activity-work";
import type { Submission } from "@/lib/hooks/use-submissions";
import type { components } from "@/types/api";
import { ApiError } from "@/lib/utils/api-error";
import { resolveSubmissionScore } from "@/lib/utils/submission-status";
import {
  toActivityDueAt,
  toActivityDueInput,
  formatActivityDueAt,
} from "@/lib/utils/activity-deadlines";
import { useActivityNow } from "@/components/activities/activity-work-status";
import { Checkbox } from "@/components/ui/checkbox";
import type { Student } from "@/lib/hooks/use-students";
import {
  ActivityReleaseGradePreview,
  useActivityReleaseGrades,
} from "./activity-release-grade-preview";

const REASONS: { value: components["schemas"]["ReturnReason"]; label: string }[] = [
  { value: "wrong_worksheet", label: "Wrong worksheet" },
  { value: "blurry_or_cropped", label: "Blurry or cropped photo" },
  { value: "wrong_target_text", label: "Wrong target text" },
  { value: "incomplete", label: "Incomplete work" },
  { value: "other", label: "Other" },
];

export function workActionError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === "SUBMISSION_NOT_RETURNABLE")
      return "This attempt has changed and cannot be returned. Refresh and try again.";
    if (error.code === "SUBMISSION_NOT_RELEASABLE")
      return "Choose the active graded attempt before releasing its result.";
    if (error.code === "INVALID_WORK_SELECTION")
      return "Choose a completed attempt for this student and activity.";
    if (error.code === "NOT_FOUND")
      return "This work is no longer available. Refresh the activity.";
  }
  return error instanceof Error ? error.message : "Could not save the change. Please try again.";
}

function ReturnForm({ submission, onDone }: { submission: Submission; onDone: () => void }) {
  const id = useId();
  const [reason, setReason] = useState<components["schemas"]["ReturnReason"]>("incomplete");
  const [note, setNote] = useState("");
  const [due, setDue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const mutation = useReturnSubmission();
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      await mutation.mutateAsync({
        submissionId: submission.id,
        body: {
          reason,
          note: note.trim() || null,
          ...(due ? { resubmit_due_at: toActivityDueAt(due) } : {}),
        },
      });
      toast.add({ type: "success", title: "Worksheet returned. The previous attempt stays in history." });
      onDone();
    } catch (error) {
      setError(workActionError(error));
    }
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor={`${id}-reason`}>Reason</FieldLabel>
          <Select
            items={REASONS}
            value={reason}
            onValueChange={(value) => {
              if (value) setReason(value as components["schemas"]["ReturnReason"]);
            }}
            disabled={mutation.isPending}
          >
            <SelectTrigger
              id={`${id}-reason`}
              className="w-full h-11 md:h-9 bg-surface border-input-border cursor-pointer touch-manipulation"
            >
              <SelectValue>
                {REASONS.find((item) => item.value === reason)?.label}
              </SelectValue>
            </SelectTrigger>
            <SelectContent
              alignItemWithTrigger={false}
              side="bottom"
              align="start"
              sideOffset={4}
              className="w-(--anchor-width)"
            >
              <SelectGroup>
                {REASONS.map((item) => (
                  <SelectItem
                    key={item.value}
                    value={item.value}
                    className="min-h-10 md:min-h-8 cursor-pointer"
                  >
                    {item.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-note`}>Note for the parent (optional)</FieldLabel>
          <Textarea
            id={`${id}-note`}
            value={note}
            maxLength={2000}
            placeholder="Explain what needs to be redone or improved…"
            className="bg-surface"
            onChange={(event) => setNote(event.target.value)}
            disabled={mutation.isPending}
          />
          <FieldDescription>Visible in worksheet history. Up to 2,000 characters.</FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-due`}>Resubmission deadline (optional)</FieldLabel>
          <Input
            id={`${id}-due`}
            type="datetime-local"
            value={due}
            className="h-11 md:h-9"
            onChange={(event) => setDue(event.target.value)}
            disabled={mutation.isPending}
          />
          <FieldDescription>Leave blank to keep the current deadline.</FieldDescription>
        </Field>
      </FieldGroup>
      {error && (
        <Alert variant="destructive">
          <AlertCircle aria-hidden="true" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <ResponsiveModalFooter className="px-0 pt-3 md:px-0 md:pt-4 md:border-t md:border-border/60">
        <Button
          className="min-h-11 md:min-h-9"
          type="button"
          variant="outline"
          onClick={onDone}
          disabled={mutation.isPending}
        >
          Cancel
        </Button>
        <Button className="min-h-11 md:min-h-9" type="submit" disabled={mutation.isPending}>
          {mutation.isPending ? (
            <>
              <Spinner data-icon="inline-start" />
              <span>Returning…</span>
            </>
          ) : (
            "Return worksheet"
          )}
        </Button>
      </ResponsiveModalFooter>
    </form>
  );
}

export function SubmissionLifecycleControls({
  submission,
  showRelease = true,
  variant = "card",
  className,
  onNavigateNext,
}: {
  submission: Submission;
  showRelease?: boolean;
  variant?: "card" | "header" | "actions" | "completion" | "footer";
  className?: string;
  onNavigateNext?: () => void;
}) {
  const focusTarget = useRef<HTMLDivElement>(null);
  const { data: states, isError } = useActivityWork(submission.activity_id);
  const work = states?.find((row) => row.student_id === submission.student_id);
  const release = useReleaseSubmission();
  const update = useUpdateStudentWork();
  const [returnOpen, setReturnOpen] = useState(false);
  const [releaseConfirmOpen, setReleaseConfirmOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const active = work?.active_submission_id === submission.id;
  const completed = submission.status === "completed";
  const pending = release.isPending || update.isPending;
  const resolvedScore = resolveSubmissionScore(submission);
  const isReleased = Boolean(completed && active && submission.released_at);
  const canRelease = Boolean(
    showRelease &&
      completed &&
      active &&
      !submission.released_at &&
      resolvedScore.isScored
  );
  async function act(action: "release" | "pin" | "unpin") {
    setError(null);
    try {
      if (action === "release") {
        await release.mutateAsync(submission.id);
        setReleaseConfirmOpen(false);
      } else {
        await update.mutateAsync({
          activityId: submission.activity_id,
          studentId: submission.student_id,
          body: { pinned_submission_id: action === "pin" ? submission.id : null },
        });
      }
      toast.add({
        type: "success",
        title:
          action === "release" ? "Result released to the parent." : "Counted attempt updated.",
      });
    } catch (error) {
      setError(workActionError(error));
    }
  }

  const releaseConfirmDialog = (
    <AlertDialog open={releaseConfirmOpen} onOpenChange={setReleaseConfirmOpen}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Release result to parent?</AlertDialogTitle>
          <AlertDialogDescription>
            {submission.student.full_name}&apos;s assessment
            {resolvedScore.compositeScore != null
              ? ` (${Math.round(resolvedScore.compositeScore)}% · ${resolvedScore.scoreBand.band})`
              : ""}{" "}
            and diagnostic feedback will become immediately visible in the parent portal. This
            cannot be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && (
          <Alert variant="destructive">
            <AlertCircle aria-hidden="true" />
            <AlertDescription className="text-xs font-medium">{error}</AlertDescription>
          </Alert>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel
            disabled={release.isPending}
            onClick={() => setReleaseConfirmOpen(false)}
            className="min-h-11 md:min-h-9 rounded-lg"
          >
            Cancel
          </AlertDialogCancel>
          <AlertDialogAction
            disabled={release.isPending}
            onClick={(e) => {
              e.preventDefault();
              void act("release");
            }}
            className="min-h-11 md:min-h-9 rounded-lg"
          >
            {release.isPending ? (
              <>
                <Spinner data-icon="inline-start" />
                <span>Releasing…</span>
              </>
            ) : (
              <>
                <Send data-icon="inline-start" aria-hidden="true" />
                <span>Release Result</span>
              </>
            )}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  const returnModal = (
    <ResponsiveModal open={returnOpen} onOpenChange={(open) => setReturnOpen(open)}>
      <ResponsiveModalContent finalFocus={focusTarget}>
        <ResponsiveModalHeader>
          <ResponsiveModalTitle>Return worksheet</ResponsiveModalTitle>
          <ResponsiveModalDescription>
            Request another attempt from {submission.student.full_name}. The existing photo and
            rubric are kept.
          </ResponsiveModalDescription>
        </ResponsiveModalHeader>
        <ResponsiveModalBody className="px-5 py-2 md:p-1 md:-m-1">
          {returnOpen && (
            <ReturnForm
              key={submission.id}
              submission={submission}
              onDone={() => setReturnOpen(false)}
            />
          )}
        </ResponsiveModalBody>
      </ResponsiveModalContent>
    </ResponsiveModal>
  );

  const mobileFullWidth = variant === "footer" || variant === "completion";
  const mobileButtonWidthClass =
    variant === "footer"
      ? "w-full @min-[24rem]:w-auto"
      : variant === "completion"
        ? "w-full @min-[22rem]:w-auto"
        : "";

  const releaseButton = canRelease ? (
    <Button
      type="button"
      size="sm"
      onClick={() => {
        setError(null);
        setReleaseConfirmOpen(true);
      }}
      disabled={pending}
      aria-busy={release.isPending}
      className={cn(
        "h-11 sm:h-9 min-h-11 sm:min-h-0 px-4 text-xs font-semibold shrink-0 rounded-lg shadow-xs",
        mobileFullWidth && mobileButtonWidthClass
      )}
      title="Release score and diagnostic feedback to parent"
    >
      {release.isPending ? (
        <>
          <Spinner data-icon="inline-start" />
          <span>Releasing…</span>
        </>
      ) : (
        <>
          <Send data-icon="inline-start" aria-hidden="true" />
          <span>Release Result</span>
        </>
      )}
    </Button>
  ) : null;

  const secondaryActionButtons = (
    <>
      {completed && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setReturnOpen(true)}
          disabled={pending}
          className={cn(
            "h-11 md:h-9 min-h-11 md:min-h-0 px-3 text-xs font-medium rounded-lg shrink-0",
            mobileFullWidth && mobileButtonWidthClass
          )}
          title="Return worksheet to student/parent for another attempt"
        >
          <RotateCcw data-icon="inline-start" aria-hidden="true" />
          <span>Return worksheet</span>
        </Button>
      )}
      {completed && !active && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => act("pin")}
          disabled={pending || !work}
          className={cn(
            "h-11 md:h-9 min-h-11 md:min-h-0 px-3 text-xs font-medium rounded-lg shrink-0",
            mobileFullWidth && mobileButtonWidthClass
          )}
        >
          Count this attempt
        </Button>
      )}
      {work?.pinned_submission_id && (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => act("unpin")}
          disabled={pending}
          className={cn(
            "h-11 md:h-9 min-h-11 md:min-h-0 px-2.5 text-xs font-medium rounded-lg text-muted-foreground hover:text-foreground shrink-0",
            mobileFullWidth && mobileButtonWidthClass
          )}
        >
          Use automatic selection
        </Button>
      )}
    </>
  );

  // Header badges variant: lightweight, consolidated status strip embedded directly in student metadata row
  if (variant === "header") {
    return (
      <div className={cn("inline-flex items-center gap-1.5 flex-wrap", className)}>
        {submission.status === "returned" ? (
          <Badge
            variant="outline"
            className="rounded-full text-xs font-semibold h-5 px-2.5 bg-band-2/15 text-band-2-text border-band-2/40"
          >
            Returned
          </Badge>
        ) : completed && active && submission.released_at ? (
          <Badge
            variant="outline"
            className="rounded-full text-xs h-5 px-2.5 font-medium border-band-4/40 text-band-4-text bg-band-4/15"
          >
            Result released
          </Badge>
        ) : active ? (
          <Badge
            variant="secondary"
            className="rounded-full text-xs font-medium h-5 px-2.5 bg-muted/80 text-foreground"
          >
            {work?.work_status ?? "Counted attempt"}
          </Badge>
        ) : (
          <Badge
            variant="outline"
            className="rounded-full text-xs font-medium h-5 px-2.5 text-muted-foreground border-border/80"
          >
            Historical attempt
          </Badge>
        )}
        {work?.pinned_submission_id === submission.id && (
          <Badge variant="outline" className="rounded-full text-xs h-5 px-2 font-medium border-border/70 text-muted-foreground">
            Pinned
          </Badge>
        )}
      </div>
    );
  }

  // Completion strip variant: unboxed terminal row used inside modal assessment pane
  if (variant === "completion") {
    if (showRelease && isReleased) {
      return (
        <div
          className={cn(
            "@container border-t border-border/70 pt-3",
            className
          )}
        >
          <div className="flex flex-col @min-[22rem]:flex-row @min-[22rem]:items-center justify-between gap-2.5">
            <p className="text-xs font-medium text-band-4-text flex items-center gap-1.5 whitespace-nowrap shrink-0">
              <CheckCircle2 className="size-3.5 text-band-4-text shrink-0" aria-hidden="true" />
              <span>Result released to parent</span>
            </p>
            {onNavigateNext && (
              <Button
                type="button"
                size="sm"
                onClick={onNavigateNext}
                className="w-full @min-[22rem]:w-auto h-11 md:h-9 min-h-11 md:min-h-0 px-4 text-xs font-semibold shrink-0 rounded-lg shadow-xs"
              >
                <span>Next student</span>
                <ArrowRight data-icon="inline-end" aria-hidden="true" />
              </Button>
            )}
          </div>
        </div>
      );
    }

    if (!canRelease) return null;
    return (
      <div
        className={cn(
          "@container border-t border-border/70 pt-3",
          className
        )}
      >
        <div className="flex flex-col @min-[22rem]:flex-row @min-[22rem]:items-center justify-end gap-2.5">
          {error && <FieldError className="text-xs font-medium">{error}</FieldError>}
          {releaseButton}
          {releaseConfirmDialog}
        </div>
      </div>
    );
  }

  // Unified page footer variant: single border-top action row replacing stacked cards
  if (variant === "footer") {
    const hasSecondary = Boolean(completed || work?.pinned_submission_id);
    const hasExtraSecondary = Boolean((completed && !active) || work?.pinned_submission_id);
    const showReleasedNote = Boolean(showRelease && isReleased);
    if (!hasSecondary && !canRelease && !showReleasedNote) return null;

    return (
      <div
        ref={focusTarget}
        tabIndex={-1}
        className={cn("@container flex flex-col gap-2.5 border-t border-border/70 pt-3", className)}
      >
        <div
          className={cn(
            "flex flex-col gap-2.5",
            hasExtraSecondary
              ? "@min-[44rem]:flex-row @min-[44rem]:items-center @min-[44rem]:justify-between"
              : "@min-[34rem]:flex-row @min-[34rem]:items-center @min-[34rem]:justify-between"
          )}
        >
          {showReleasedNote && (
            <p className="text-xs font-medium text-band-4-text flex items-center gap-1.5 whitespace-nowrap shrink-0">
              <CheckCircle2 className="size-3.5 text-band-4-text shrink-0" aria-hidden="true" />
              <span>Result released to parent</span>
            </p>
          )}

          <div
            className={cn(
              "flex flex-col @min-[24rem]:flex-row @min-[24rem]:flex-wrap items-stretch @min-[24rem]:items-center @min-[24rem]:justify-end gap-2",
              hasExtraSecondary ? "@min-[44rem]:ml-auto" : "@min-[34rem]:ml-auto"
            )}
          >
            {secondaryActionButtons}
            {releaseButton}
            {showReleasedNote && onNavigateNext && (
              <Button
                type="button"
                size="sm"
                onClick={onNavigateNext}
                className="w-full @min-[24rem]:w-auto h-11 md:h-9 min-h-11 md:min-h-0 px-4 text-xs font-semibold shrink-0 rounded-lg shadow-xs"
              >
                <span>Next student</span>
                <ArrowRight data-icon="inline-end" aria-hidden="true" />
              </Button>
            )}
          </div>
        </div>

        {(error || isError) && (
          <Alert variant="destructive" className="py-2 px-3 text-xs">
            <AlertCircle aria-hidden="true" />
            <AlertDescription className="text-xs font-medium">
              {error ?? "Could not load status"}
            </AlertDescription>
          </Alert>
        )}

        {releaseConfirmDialog}
        {returnModal}
      </div>
    );
  }

  // Footer actions variant: docked terminal actions for grading completion & return flows
  if (variant === "actions") {
    return (
      <div className={cn("flex items-center gap-2 flex-wrap", className)}>
        {secondaryActionButtons}
        {releaseButton}

        {(error || isError) && (
          <Alert variant="destructive" className="py-2 px-3 text-xs">
            <AlertCircle aria-hidden="true" />
            <AlertDescription className="text-xs font-medium">
              {error ?? "Could not load status"}
            </AlertDescription>
          </Alert>
        )}

        {releaseConfirmDialog}
        {returnModal}
      </div>
    );
  }

  return (
    <Card
      aria-label="Worksheet return and release"
      ref={focusTarget}
      tabIndex={-1}
      size="sm"
      className="my-3 py-3 shadow-none"
    >
      <CardContent className="flex flex-col gap-3 px-3">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary">
            {submission.status === "returned"
              ? "Returned"
              : !work
                ? isError
                  ? "Status unavailable"
                  : "Loading work status…"
                : active
                  ? work.work_status
                  : "Historical attempt"}
          </Badge>
          {active && <Badge variant="outline">Counted attempt</Badge>}
          {work?.pinned_submission_id === submission.id && <Badge variant="outline">Pinned</Badge>}
          {completed && (
            <Button
              size="sm"
              variant="outline"
              className="min-h-11 md:min-h-9"
              onClick={() => setReturnOpen(true)}
              disabled={pending}
            >
              Return worksheet
            </Button>
          )}
          {canRelease && (
            <Button
              size="sm"
              className="min-h-11 md:min-h-9"
              onClick={() => {
                setError(null);
                setReleaseConfirmOpen(true);
              }}
              disabled={pending}
              aria-busy={release.isPending}
            >
              {release.isPending ? (
                <>
                  <Spinner data-icon="inline-start" />
                  <span>Releasing…</span>
                </>
              ) : (
                "Release result"
              )}
            </Button>
          )}
          {completed && !active && (
            <Button
              size="sm"
              variant="outline"
              className="min-h-11 md:min-h-9"
              onClick={() => act("pin")}
              disabled={pending || !work}
            >
              Count this attempt
            </Button>
          )}
          {work?.pinned_submission_id && (
            <Button size="sm" variant="ghost" className="min-h-11 md:min-h-9" onClick={() => act("unpin")} disabled={pending}>
              Use automatic selection
            </Button>
          )}
        </div>
        {submission.status === "returned" && (
          <div className="flex flex-col gap-1 text-sm">
            <p>
              Reason:{" "}
              {REASONS.find((reason) => reason.value === submission.return_reason)?.label ??
                submission.return_reason}
            </p>
            {submission.return_note && (
              <p className="whitespace-pre-wrap">{submission.return_note}</p>
            )}
            <p className="text-muted-foreground">
              This attempt is kept in history and does not count toward progress.
            </p>
          </div>
        )}
        {completed && active && !submission.released_at && (
          <p className="text-muted-foreground text-sm">
            The parent can see the upload. Scores and diagnostic feedback are shared when you release
            the result.
          </p>
        )}
        {(error || isError) && (
          <Alert variant="destructive">
            <AlertCircle aria-hidden="true" />
            <AlertDescription>
              {error ?? "Could not load the current work status. Refresh to try again."}
            </AlertDescription>
          </Alert>
        )}
      </CardContent>
      {releaseConfirmDialog}
      {returnModal}
    </Card>
  );
}

export function SubmissionReturnedAlert({ submission }: { submission: Submission }) {
  if (submission.status !== "returned") return null;
  const reasonLabel =
    REASONS.find((reason) => reason.value === submission.return_reason)?.label ??
    submission.return_reason;

  return (
    <Alert
      role="status"
      className="border-band-2/40 bg-band-2/15 text-band-2-text shadow-2xs"
    >
      <RotateCcw aria-hidden="true" />
      <AlertTitle className="text-xs font-semibold text-band-2-text">
        Worksheet Returned for Revision
      </AlertTitle>
      <AlertDescription className="flex flex-col gap-1 text-xs text-band-2-text [&>p:not(:last-child)]:mb-0">
        <p className="leading-relaxed">
          <strong>Reason:</strong> {reasonLabel}
        </p>
        {submission.return_note && (
          <p className="whitespace-pre-wrap text-foreground/80 leading-relaxed">
            {submission.return_note}
          </p>
        )}
        <p className="text-xs text-muted-foreground pt-0.5">
          This attempt is preserved in history and does not count toward grading progress.
        </p>
      </AlertDescription>
    </Alert>
  );
}

function WorkSettingsForm({
  activityId,
  studentId,
  state,
  attempts,
  onDone,
}: {
  activityId: string;
  studentId: string;
  state: ActivityWorkState | null;
  attempts: Submission[];
  onDone: () => void;
}) {
  const id = useId();
  const [due, setDue] = useState(toActivityDueInput(state?.due_at_override ?? null));
  const [pin, setPin] = useState(state?.pinned_submission_id ?? "");
  const [dueEdited, setDueEdited] = useState(false);
  const [pinEdited, setPinEdited] = useState(false);
  const completedAttempts = attempts.filter((row) => row.status === "completed");
  const selectedAttempt = completedAttempts.find((attempt) => attempt.id === pin);
  const selectedScore = resolveSubmissionScore(selectedAttempt);
  const now = useActivityNow();
  const [error, setError] = useState<string | null>(null);
  const update = useUpdateStudentWork();

  function addDays(days: number) {
    let baseTime = now;
    if (due) {
      try {
        const parsed = toActivityDueAt(due);
        if (parsed) baseTime = Date.parse(parsed);
      } catch {
        // fallback to now
      }
    } else if (state?.effective_due_at) {
      baseTime = Date.parse(state.effective_due_at);
    }
    const newDate = new Date(baseTime + days * 24 * 60 * 60 * 1000);
    setDue(toActivityDueInput(newDate.toISOString()));
    setDueEdited(true);
  }

  function resetToClassDeadline() {
    setDue("");
    setDueEdited(true);
  }

  const isPast = due ? Date.parse(`${due}:00+08:00`) < now : false;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (!dueEdited && !pinEdited) {
      setError("Change a deadline or graded worksheet before saving.");
      return;
    }
    try {
      await update.mutateAsync({
        activityId,
        studentId,
        body: {
          ...(dueEdited ? { due_at_override: toActivityDueAt(due) } : {}),
          ...(pinEdited ? { pinned_submission_id: pin || null } : {}),
        },
      });
      toast.add({ type: "success", title: "Student work updated." });
      onDone();
    } catch (error) {
      setError(workActionError(error));
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <FieldGroup>
        <Field>
          <div className="flex items-center justify-between gap-2">
            <FieldLabel htmlFor={`${id}-due`}>Individual deadline extension</FieldLabel>
            {due && (
              <Badge variant="outline" className="border-primary/40 bg-primary/5 text-primary text-[11px] font-normal">
                Extension active
              </Badge>
            )}
          </div>
          <Input
            id={`${id}-due`}
            type="datetime-local"
            value={due}
            onChange={(event) => {
              setDue(event.target.value);
              setDueEdited(true);
            }}
            disabled={update.isPending}
          />
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <span className="text-xs text-muted-foreground mr-1">Quick extend:</span>
            <ButtonGroup aria-label="Quick deadline extension">
              <Button
                type="button"
                variant="outline"
                size="xs"
                className="min-h-10 sm:min-h-0"
                onClick={() => addDays(1)}
                disabled={update.isPending}
              >
                +1 day
              </Button>
              <Button
                type="button"
                variant="outline"
                size="xs"
                className="min-h-10 sm:min-h-0"
                onClick={() => addDays(3)}
                disabled={update.isPending}
              >
                +3 days
              </Button>
              <Button
                type="button"
                variant="outline"
                size="xs"
                className="min-h-10 sm:min-h-0"
                onClick={() => addDays(7)}
                disabled={update.isPending}
              >
                +1 week
              </Button>
            </ButtonGroup>
            {due && (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                className="min-h-10 sm:min-h-0 text-muted-foreground hover:text-foreground ml-auto"
                onClick={resetToClassDeadline}
                disabled={update.isPending}
              >
                <RotateCcw data-icon="inline-start" aria-hidden="true" />
                Reset
              </Button>
            )}
          </div>
          <FieldDescription>
            Clear this field or click Reset to use the class deadline.
            {state?.effective_due_at &&
              ` Current effective deadline: ${formatActivityDueAt(state.effective_due_at)}.`}
          </FieldDescription>
          {isPast && (
            <p className="text-muted-foreground text-sm">
              This deadline has passed. Work without a counted worksheet will remain unsubmitted.
            </p>
          )}
        </Field>

        <Field>
          <FieldLabel htmlFor={`${id}-pin`}>Graded worksheet</FieldLabel>
          <Select
            value={pin ? pin : "auto"}
            onValueChange={(val) => {
              if (val) {
                setPin(val === "auto" ? "" : val);
                setPinEdited(true);
              }
            }}
            disabled={update.isPending}
          >
            <SelectTrigger
              id={`${id}-pin`}
              className="w-full justify-between h-auto min-h-10 py-2 px-3 rounded-lg border-border/70 bg-input/40 text-left"
            >
              <SelectValue placeholder="Choose graded worksheet">
                {!pin ? (
                  <span className="flex items-center gap-2 truncate">
                    <span className="font-medium text-foreground">Automatic</span>
                    <span className="text-muted-foreground text-xs truncate">· Latest eligible completed attempt</span>
                  </span>
                ) : selectedAttempt ? (
                  <span className="flex items-center gap-2 truncate">
                    <span className="font-medium text-foreground truncate tabular-nums">
                      {formatActivityDueAt(selectedAttempt.created_at)}
                    </span>
                    {selectedScore.compositeScore != null ? (
                      <Badge variant="secondary" className="text-xs px-1.5 py-0 font-normal tabular-nums">
                        {Math.round(selectedScore.compositeScore)}% · {selectedScore.scoreBand.band}
                      </Badge>
                    ) : (
                      <span className="text-muted-foreground text-xs">Not scored yet</span>
                    )}
                    {selectedAttempt.id === state?.active_submission_id && (
                      <Badge variant="outline" className="text-xs px-1.5 py-0 font-normal border-primary/40 text-primary bg-primary/5">
                        Current
                      </Badge>
                    )}
                  </span>
                ) : (
                  "Choose graded worksheet"
                )}
              </SelectValue>
            </SelectTrigger>
            <SelectContent
              alignItemWithTrigger={false}
              side="bottom"
              align="start"
              sideOffset={4}
              className="w-(--anchor-width) min-w-[320px]"
            >
              <SelectGroup>
                <SelectItem value="auto" className="cursor-pointer py-2">
                  <div className="flex flex-col text-left gap-0.5">
                    <span className="font-medium text-foreground">Automatic: latest eligible completed attempt</span>
                    <span className="text-xs text-muted-foreground">Recommended · updates when a new attempt is submitted</span>
                  </div>
                </SelectItem>
              </SelectGroup>
              {completedAttempts.length > 0 && <SelectSeparator />}
              {completedAttempts.length > 0 && (
                <SelectGroup>
                  {completedAttempts.map((row) => {
                    const { compositeScore, scoreBand } = resolveSubmissionScore(row);
                    const isCurrent = row.id === state?.active_submission_id;
                    return (
                      <SelectItem key={row.id} value={row.id} className="cursor-pointer py-2">
                        <div className="flex flex-col text-left gap-1 w-full">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-foreground tabular-nums">
                              {formatActivityDueAt(row.created_at)}
                            </span>
                            {isCurrent && (
                              <Badge variant="outline" className="text-xs px-1.5 py-0 font-normal border-primary/40 text-primary bg-primary/5 shrink-0">
                                Current
                              </Badge>
                            )}
                          </div>
                          <div className="flex items-center gap-2 text-xs text-muted-foreground">
                            {compositeScore == null ? (
                              <span>Not scored yet</span>
                            ) : (
                              <Badge variant="secondary" className="text-xs px-1.5 py-0 font-normal tabular-nums">
                                {Math.round(compositeScore)}% · {scoreBand.band}
                              </Badge>
                            )}
                          </div>
                        </div>
                      </SelectItem>
                    );
                  })}
                </SelectGroup>
              )}
            </SelectContent>
          </Select>
          <FieldDescription>
            Choose an earlier completed attempt to keep it as the graded worksheet for this activity.
          </FieldDescription>
          {selectedAttempt && (
            <Card size="sm" className="mt-1 py-3.5 shadow-xs">
              <CardHeader className="items-center px-3.5">
                <CardTitle as="h3" className="text-sm font-medium">
                  Selected attempt details
                </CardTitle>
                {selectedAttempt.id === state?.active_submission_id && (
                  <CardAction>
                    <Badge variant="outline" className="text-xs font-normal border-primary/40 text-primary bg-primary/5">
                      Active in gradebook
                    </Badge>
                  </CardAction>
                )}
              </CardHeader>
              <CardContent className="flex flex-col items-start gap-2.5 px-3.5 text-sm">
                <div className="grid grid-cols-2 gap-2 w-full text-xs text-muted-foreground bg-muted/30 rounded-lg p-2.5">
                  <div>
                    <span className="block font-medium text-foreground">Uploaded</span>
                    <time dateTime={selectedAttempt.created_at}>
                      {formatActivityDueAt(selectedAttempt.created_at)}
                    </time>
                  </div>
                  <div>
                    <span className="block font-medium text-foreground">Diagnostic score</span>
                    <span>
                      {selectedScore.compositeScore == null
                        ? "Not scored yet"
                        : `${Math.round(selectedScore.compositeScore)}% (${selectedScore.scoreBand.band})`}
                    </span>
                  </div>
                </div>
                <Button
                  nativeButton={false}
                  variant="outline"
                  size="sm"
                  className="h-8 text-xs"
                  render={
                    <Link
                      href={`/activities/${activityId}/submissions/${selectedAttempt.id}`}
                      target="_blank"
                      rel="noopener noreferrer"
                    />
                  }
                >
                  <span>Inspect worksheet</span>
                  <ExternalLink data-icon="inline-end" className="text-muted-foreground" aria-hidden="true" />
                </Button>
                <p className="text-muted-foreground text-xs">
                  Your selection takes effect after clicking Save changes.
                </p>
              </CardContent>
            </Card>
          )}
        </Field>
      </FieldGroup>
      {error && (
        <Alert variant="destructive">
          <AlertCircle aria-hidden="true" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <ResponsiveModalFooter className="px-0 md:px-0">
        <Button
          className="min-h-11 md:min-h-9"
          type="button"
          variant="outline"
          onClick={onDone}
          disabled={update.isPending}
        >
          Cancel
        </Button>
        <Button
          className="min-h-11 md:min-h-9"
          type="submit"
          disabled={update.isPending || (!dueEdited && !pinEdited)}
        >
          {update.isPending ? (
            <>
              <Spinner data-icon="inline-start" />
              <span>Saving changes…</span>
            </>
          ) : (
            "Save changes"
          )}
        </Button>
      </ResponsiveModalFooter>
    </form>
  );
}

export function StudentWorkControls(props: {
  activityId: string;
  studentId: string;
  studentName: string;
  state: ActivityWorkState | null;
  attempts: Submission[];
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  showTrigger?: boolean;
}) {
  const [internalOpen, setInternalOpen] = useState(false);
  const open = props.open !== undefined ? props.open : internalOpen;
  const setOpen = props.onOpenChange ?? setInternalOpen;
  const trigger = useRef<HTMLButtonElement>(null);
  const showTrigger = props.showTrigger ?? true;

  return (
    <>
      {showTrigger && (
        <Button
          ref={trigger}
          size="sm"
          variant="outline"
          onClick={() => setOpen(true)}
          disabled={!props.state}
          aria-label={`Deadline and graded worksheet for ${props.studentName}`}
          className="h-11 md:h-9"
        >
          Deadline & attempt
        </Button>
      )}
      <ResponsiveModal open={open} onOpenChange={setOpen}>
        <ResponsiveModalContent finalFocus={trigger}>
          <ResponsiveModalHeader>
            <ResponsiveModalTitle>Student Deadline & Graded Worksheet</ResponsiveModalTitle>
            <ResponsiveModalDescription className="sr-only">
              Set an individual deadline extension or choose which handwriting attempt is counted for{" "}
              {props.studentName}.
            </ResponsiveModalDescription>
          </ResponsiveModalHeader>
          <ResponsiveModalBody className="px-5 py-2 md:p-1 md:-m-1">
            {open && <WorkSettingsForm {...props} onDone={() => setOpen(false)} />}
          </ResponsiveModalBody>
        </ResponsiveModalContent>
      </ResponsiveModal>
    </>
  );
}

export function ReleaseActivityButton({
  activityId,
  userId,
  hasPointGrades = false,
  students = [],
  rosterReady = true,
  isFiltered = false,
  filteredCount,
  totalCount,
}: {
  activityId: string;
  userId: string;
  hasPointGrades?: boolean;
  students?: Student[];
  rosterReady?: boolean;
  isFiltered?: boolean;
  filteredCount?: number;
  totalCount?: number;
}) {
  const focusTarget = useRef<HTMLSpanElement>(null);
  const descriptionId = useId();
  const { data: states, isPending, isError, isFetching, refetch } = useActivityWork(activityId);
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<"review" | "confirm">("review");
  const [manualReviewSnapshot, setManualReviewSnapshot] = useState<string | null>(null);
  const [reviewedSnapshot, setReviewedSnapshot] = useState("");
  const [receipt, setReceipt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const mutation = useReleaseActivity();
  const inventory = useActivityReleaseGrades({
    userId,
    activityId,
    students,
    states,
    enabled: open && hasPointGrades,
  });
  const drafts = states?.filter((row) => row.work_status === "Draft") ?? [];
  const count = drafts.length;
  const snapshot = JSON.stringify({
    work: [...(states ?? [])].sort((a, b) => a.student_id.localeCompare(b.student_id)),
    grades: hasPointGrades ? inventory.snapshot : null,
    uncovered: inventory.uncovered.map((student) => student.id).sort(),
  });
  const changedSinceReview = step === "confirm" && reviewedSnapshot !== snapshot;
  const gradesReviewed = manualReviewSnapshot === snapshot;
  const canReview =
    !isPending &&
    !isFetching &&
    !isError &&
    rosterReady &&
    (!hasPointGrades ||
      (inventory.ready && inventory.unknownCount === 0 && (inventory.complete || gradesReviewed)));
  async function release() {
    if (!canReview || changedSinceReview || step !== "confirm") return;
    setError(null);
    try {
      const result = await mutation.mutateAsync(activityId);
      toast.add({
        type: "success",
        title: `Released ${result.released_count} worksheet ${result.released_count === 1 ? "result" : "results"} and ${result.released_grade_count} point ${result.released_grade_count === 1 ? "grade" : "grades"}.`,
      });
      setReceipt(
        `Shared ${result.released_count} worksheet results and ${result.released_grade_count} point grades with parents.`
      );
      setOpen(false);
    } catch (error) {
      setError(workActionError(error));
    }
  }
  const hasDescription =
    !rosterReady || isPending || isError || count > 0 || hasPointGrades;

  return (
    <span ref={focusTarget} tabIndex={-1} className="inline-flex flex-wrap items-center gap-2 empty:hidden">
      {hasPointGrades && (
        <Button
          nativeButton={false}
          variant="outline"
          className="min-h-[44px] md:min-h-[36px] px-3 rounded-lg text-xs font-medium"
          render={
            <Link
              href={`/gradebook?activity=${encodeURIComponent(activityId)}`}
              aria-label="Open point grades in Gradebook"
            />
          }
        >
          <Table2 data-icon="inline-start" className="text-muted-foreground" aria-hidden="true" />
          <span>Gradebook</span>
        </Button>
      )}

      {(isPending || isError || !rosterReady || count > 0 || hasPointGrades) && (
        <Button
          variant="outline"
          disabled={isPending || !rosterReady || (!count && !hasPointGrades && !isError)}
          aria-describedby={hasDescription ? descriptionId : undefined}
          className="min-h-[44px] md:min-h-[36px] px-3.5 rounded-lg text-xs font-semibold shadow-xs"
          onClick={() => {
            setError(null);
            setStep("review");
            setManualReviewSnapshot(null);
            setOpen(true);
            void refetch();
          }}
        >
          {isPending ? (
            <Spinner data-icon="inline-start" />
          ) : (
            <Send data-icon="inline-start" className="text-muted-foreground" aria-hidden="true" />
          )}
          <span>{isPending ? "Checking release…" : count > 0 ? `Review & Release (${count})` : "Review release"}</span>
        </Button>
      )}

      {!rosterReady || isError ? (
        <span id={descriptionId} className="sr-only" role="status">
          {!rosterReady
            ? "Load the student roster before reviewing release."
            : "Release readiness unavailable. Retry work status below."}
        </span>
      ) : null}
      {receipt && (
        <span role="status" className="text-muted-foreground max-w-sm text-xs sm:text-right">
          {receipt}
        </span>
      )}
      <ResponsiveModal
        open={open}
        onOpenChange={(next) => {
          if (!mutation.isPending) setOpen(next);
        }}
      >
        <ResponsiveModalContent finalFocus={focusTarget}>
          <ResponsiveModalHeader>
            <ResponsiveModalTitle>
              {step === "review"
                ? `Review what parents will see (${count} eligible)`
                : `Release ${hasPointGrades ? "results and grades" : "worksheet results"}?`}
            </ResponsiveModalTitle>
            <ResponsiveModalDescription>
              Share all eligible worksheet results{hasPointGrades ? " and point grades" : ""} for
              this activity across its assigned sections.{" "}
              {hasPointGrades && "This includes draft overrides and zeros, even without uploads. "}
              Excused work is skipped. A worksheet&apos;s assessment and diagnostic feedback are
              shared only when that attempt is scored.
            </ResponsiveModalDescription>
          </ResponsiveModalHeader>
          <ResponsiveModalBody className="px-5 py-2 md:p-0 flex flex-col gap-4">
          {step === "review" ? (
            <div className="flex flex-col gap-4">
              {isFiltered && (
                <Alert className="border-band-2/40 bg-band-2/15 text-band-2-text">
                  <AlertTriangle aria-hidden="true" />
                  <AlertTitle className="text-xs font-semibold text-band-2-text">
                    Filtered view active on page ({filteredCount ?? 0} of {totalCount ?? 0} students shown)
                  </AlertTitle>
                  <AlertDescription className="text-xs text-band-2-text">
                    Releasing will share results for <strong>all {count} eligible draft worksheets</strong> across all assigned sections, not just the students currently visible.
                  </AlertDescription>
                </Alert>
              )}
              <p className="text-sm">
                {count} draft worksheet {count === 1 ? "result" : "results"} ready across this
                activity. Search and filters on the page do not limit this release.
              </p>
              {count > 0 && (
                <ScrollArea className="max-h-48">
                  <ul
                    aria-label="Worksheet results ready for release"
                    className="flex flex-col gap-2 text-sm pr-3"
                    tabIndex={0}
                  >
                    {drafts.map((row, idx) => {
                      const student = students.find((entry) => entry.id === row.student_id);
                      return (
                        <li key={row.student_id} className="flex flex-col gap-2">
                          <div className="flex flex-col gap-0.5">
                            <strong className="font-medium break-words">
                              {student?.full_name ?? "Student unavailable"}
                            </strong>
                            <span className="text-muted-foreground">
                              {student?.section || "No section"} · Counted worksheet result
                            </span>
                          </div>
                          {idx < drafts.length - 1 && <Separator />}
                        </li>
                      );
                    })}
                  </ul>
                </ScrollArea>
              )}
            </div>
          ) : (
            <p className="text-muted-foreground text-sm">
              {count} draft worksheet {count === 1 ? "result is" : "results are"} currently ready.
              {hasPointGrades && (
                <>
                  {" "}
                  {inventory.entries.length} draft point grades in the inventory will also be
                  shared.
                  {!inventory.complete &&
                    " Additional eligible grades for the uncovered students may also be shared."}
                </>
              )}
            </p>
          )}
          {hasPointGrades && (
            <ActivityReleaseGradePreview inventory={inventory} activityId={activityId} />
          )}
          {step === "review" && hasPointGrades && inventory.ready && !inventory.complete && (
            <Field orientation="horizontal" className="min-h-10 items-start gap-3">
              <Checkbox
                id="review-uncovered-grades"
                checked={gradesReviewed}
                onCheckedChange={(checked) =>
                  setManualReviewSnapshot(checked === true ? snapshot : null)
                }
              />
              <FieldLabel htmlFor="review-uncovered-grades" className="text-sm font-normal cursor-pointer">
                I manually reviewed the uncovered students&apos; point grades, including overrides
                and zeros.
              </FieldLabel>
            </Field>
          )}
          {isError && (
            <div className="flex flex-col gap-2">
              <Alert variant="destructive">
                <AlertCircle aria-hidden="true" />
                <AlertDescription>
                  Could not refresh worksheet results. Retry before continuing.
                </AlertDescription>
              </Alert>
              <Button variant="outline" onClick={() => void refetch()} disabled={isFetching}>
                {isFetching && <Spinner data-icon="inline-start" />}
                Retry worksheet results
              </Button>
            </div>
          )}
          {changedSinceReview && (
            <Alert variant="destructive">
              <AlertCircle aria-hidden="true" />
              <AlertDescription>
                Worksheet results or point grades changed. Go back and review the updated inventory
                before releasing.
              </AlertDescription>
            </Alert>
          )}
          {error && (
            <Alert variant="destructive">
              <AlertCircle aria-hidden="true" />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          </ResponsiveModalBody>
          <ResponsiveModalFooter className="sm:flex-col sm:items-stretch">
            {step === "confirm" && (
              <Button
                variant="outline"
                disabled={mutation.isPending}
                onClick={() => {
                  setStep("review");
                  setManualReviewSnapshot(null);
                }}
              >
                Back to review
              </Button>
            )}
            <Button
              className="min-h-10 md:min-h-9"
              variant="outline"
              onClick={() => setOpen(false)}
              disabled={mutation.isPending}
            >
              Cancel
            </Button>
            <Button
              className="h-auto min-h-11 whitespace-normal"
              onClick={() => {
                if (step === "review") {
                  setReviewedSnapshot(snapshot);
                  setStep("confirm");
                } else void release();
              }}
              disabled={
                mutation.isPending ||
                !canReview ||
                changedSinceReview ||
                (!count && !hasPointGrades)
              }
            >
              {mutation.isPending ? (
                <>
                  <Spinner data-icon="inline-start" />
                  <span>Releasing…</span>
                </>
              ) : step === "review" ? (
                "Continue to confirmation"
              ) : hasPointGrades ? (
                "Release all eligible results and grades"
              ) : (
                "Release all eligible results"
              )}
            </Button>
          </ResponsiveModalFooter>
        </ResponsiveModalContent>
      </ResponsiveModal>
    </span>
  );
}
