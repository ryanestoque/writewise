"use client";

import { useMemo, useState } from "react";
import { useQueries, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, CheckCircle2 } from "lucide-react";
import { useGradebookActions, type SectionGradebook } from "@/lib/hooks/use-gradebook";
import { invalidateWorkQueries } from "@/lib/hooks/use-activity-work";
import { gradebookMutation, gradebookRequest } from "@/lib/gradebook/transport";
import type { components } from "@/types/api";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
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
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldLabel } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

export function GradebookBulkDialog({
  userId,
  activityId,
  studentIds,
  operation,
  open,
  onOpenChange,
  eligibleCount,
  activityTitle,
  sectionId,
  sectionName,
  totalSectionsCount = 1,
  sections,
}: {
  userId: string;
  activityId: string;
  studentIds: string[];
  operation: "zero" | "excuse" | "release";
  open: boolean;
  onOpenChange: (open: boolean) => void;
  eligibleCount: number;
  activityTitle?: string;
  sectionId?: string;
  sectionName?: string;
  totalSectionsCount?: number;
  sections?: components["schemas"]["SectionResponse"][];
}) {
  const actions = useGradebookActions(userId);
  const client = useQueryClient();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [crossSectionAcknowledged, setCrossSectionAcknowledged] = useState(false);

  // Query gradebooks of other sections when in multi-section release mode
  const sectionQueries = useQueries({
    queries: (sections ?? []).map((sec) => ({
      queryKey: ["gradebook", userId, "section", sec.id],
      queryFn: ({ signal }: { signal?: AbortSignal }) =>
        gradebookRequest<SectionGradebook>(
          userId,
          `/api/sections/${encodeURIComponent(sec.id)}/gradebook`,
          signal
        ),
      staleTime: 30_000,
      enabled: open && operation === "release" && !!userId && !!sec.id && totalSectionsCount > 1,
    })),
  });

  const sectionQuerySignature = sectionQueries
    .map((q) => `${q.status}:${q.dataUpdatedAt}`)
    .join("|");

  const sectionManifest = useMemo(() => {
    if (!sections || sections.length === 0) {
      return [
        {
          id: sectionId ?? "current",
          name: sectionName ?? "This section",
          isCurrent: true,
          isAssigned: true,
          readyCount: eligibleCount,
          totalStudents: eligibleCount,
          isLoading: false,
        },
      ];
    }

    return sections.map((sec, index) => {
      const isCurrent = sectionId ? sec.id === sectionId : sec.name === sectionName;
      const query = sectionQueries[index];
      const data = query?.data;

      if (!data) {
        return {
          id: sec.id,
          name: sec.name,
          isCurrent,
          isAssigned: true,
          readyCount: isCurrent ? eligibleCount : 0,
          totalStudents: sec.student_count,
          isLoading: isCurrent ? false : (query?.isPending ?? false),
        };
      }

      // Check if this activity is assigned to this section
      const hasActivity = data.activities?.some((act) => act.id === activityId);
      if (!hasActivity && !isCurrent) {
        return {
          id: sec.id,
          name: sec.name,
          isCurrent: false,
          isAssigned: false,
          readyCount: 0,
          totalStudents: sec.student_count,
          isLoading: false,
        };
      }

      // Count ready grades for this activity in this section
      const readyCount = isCurrent
        ? eligibleCount
        : data.rows.filter((row) => {
            const cell = row.cells?.find((c) => c.activity_id === activityId);
            if (!cell || !cell.applicable || cell.coursework_status === "Excused") return false;
            return (
              (cell.final_points !== null && cell.publication !== "released") ||
              (cell.points_possible === null && cell.coursework_status === "Draft")
            );
          }).length;

      return {
        id: sec.id,
        name: sec.name,
        isCurrent,
        isAssigned: true,
        readyCount,
        totalStudents: data.rows.length,
        isLoading: false,
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sections, sectionId, sectionName, eligibleCount, sectionQuerySignature, activityId]);

  const assignedSections = useMemo(
    () => sectionManifest.filter((s) => s.isAssigned),
    [sectionManifest]
  );

  const isMultiSectionRelease = operation === "release" && assignedSections.length > 1;

  const anySectionLoading = useMemo(
    () => assignedSections.some((s) => s.isLoading),
    [assignedSections]
  );

  const totalReadyAcrossSections = useMemo(() => {
    if (!isMultiSectionRelease) return eligibleCount;
    return assignedSections.reduce((acc, s) => acc + s.readyCount, 0);
  }, [isMultiSectionRelease, eligibleCount, assignedSections]);

  const isZeroReadyTotal =
    operation === "release" && !anySectionLoading && totalReadyAcrossSections === 0;

  async function save() {
    setPending(true);
    setError("");
    try {
      if (operation === "release") {
        const result = await gradebookMutation<components["schemas"]["ReleaseActivityResponse"]>(
          userId,
          `/api/activities/${activityId}/release`,
          "POST",
          {}
        );
        setMessage(
          `${result.released_grade_count} grades and ${result.released_count} worksheet results released.`
        );
      } else {
        const result =
          operation === "zero"
            ? await actions.assignZeroMissing.mutateAsync({ activityId, studentIds })
            : await actions.excuseStudents.mutateAsync({ activityId, studentIds, excused: true });
        setMessage(
          `${result.changed_student_ids.length} changed; ${result.skipped_student_ids.length} skipped because their current work was not eligible.`
        );
      }
    } catch (failure) {
      if (!(failure instanceof Error && failure.name === "AbortError"))
        setError(
          failure instanceof Error ? failure.message : "Could not update the activity. Try again."
        );
    } finally {
      setPending(false);
      void client.invalidateQueries({ queryKey: ["gradebook", userId] });
      invalidateWorkQueries(client);
    }
  }

  const isConfirmDisabled =
    pending ||
    isZeroReadyTotal ||
    anySectionLoading ||
    (operation !== "release" && !studentIds.length) ||
    (isMultiSectionRelease && !crossSectionAcknowledged);

  if (operation !== "release") {
    const studentCountLabel = `${studentIds.length} ${studentIds.length === 1 ? "student" : "students"}`;
    const isPartialEligibility = eligibleCount < studentIds.length;

    return (
      <AlertDialog
        open={open}
        onOpenChange={(value) => {
          if (!pending) onOpenChange(value);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader className="place-items-start text-left">
            <AlertDialogTitle>
              {operation === "zero"
                ? "Mark uncollected work with draft zeros?"
                : "Excuse selected work?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {operation === "zero" ? (
                <>
                  Only worksheets currently awaiting scan without an existing score for{" "}
                  {activityTitle ? (
                    <strong className="font-medium text-foreground">“{activityTitle}”</strong>
                  ) : (
                    "this activity"
                  )}{" "}
                  (<span className="tabular-nums">{studentCountLabel}</span> selected) will receive a
                  draft zero. Saved changes stay draft until released to parents.
                </>
              ) : (
                <>
                  This excuses{" "}
                  <strong className="font-medium text-foreground tabular-nums">
                    {studentCountLabel}
                  </strong>
                  {activityTitle ? (
                    <>
                      {" "}
                      for <strong className="font-medium text-foreground">“{activityTitle}”</strong>
                    </>
                  ) : null}
                  . Their work won&apos;t count toward point totals, and reminders will stop.
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>

          {isPartialEligibility && !message && (
            <p className="text-xs text-muted-foreground">
              <span className="font-semibold tabular-nums text-foreground">{eligibleCount}</span> of{" "}
              <span className="tabular-nums">{studentIds.length}</span> selected{" "}
              {studentIds.length === 1 ? "student is" : "students are"} eligible; others will
              remain unchanged.
            </p>
          )}

          {message && (
            <Alert
              role="status"
              className="border-band-4/30 bg-band-4/10 text-band-4-text *:data-[slot=alert-description]:text-band-4-text"
            >
              <CheckCircle2 aria-hidden="true" />
              <AlertDescription className="text-xs">{message}</AlertDescription>
            </Alert>
          )}

          {error && (
            <Alert variant="destructive">
              <AlertCircle aria-hidden="true" />
              <AlertDescription className="text-xs">{error}</AlertDescription>
            </Alert>
          )}

          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>{message ? "Close" : "Cancel"}</AlertDialogCancel>
            {!message && (
              <AlertDialogAction disabled={isConfirmDisabled} onClick={() => void save()}>
                {pending ? (
                  <>
                    <Spinner data-icon="inline-start" aria-hidden="true" />
                    {operation === "zero" ? "Marking uncollected…" : "Excusing work…"}
                  </>
                ) : operation === "zero" ? (
                  "Mark uncollected (0 pts)"
                ) : (
                  "Excuse work"
                )}
              </AlertDialogAction>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    );
  }

  return (
    <ResponsiveModal
      open={open}
      onOpenChange={(value) => {
        if (!pending) onOpenChange(value);
      }}
    >
      <ResponsiveModalContent className="w-[calc(100%-1.5rem)] max-w-lg sm:max-w-[500px] max-h-[min(90dvh,calc(100dvh-2rem))] flex flex-col p-5 sm:p-6 rounded-2xl gap-0 overflow-hidden shadow-warm">
        <ResponsiveModalHeader className="pb-4 shrink-0 text-left">
          <ResponsiveModalTitle className="font-heading text-lg font-medium tracking-tight text-foreground">
            Release grades to parents
          </ResponsiveModalTitle>
          <ResponsiveModalDescription className="text-sm text-muted-foreground leading-relaxed">
            Publish validated cursive diagnostic scores and per-criterion feedback for{" "}
            <strong className="font-medium text-foreground">
              {activityTitle ? `“${activityTitle}”` : "this activity"}
            </strong>
            .
          </ResponsiveModalDescription>
        </ResponsiveModalHeader>

        <ResponsiveModalBody className="flex flex-col gap-4 px-5 py-1 md:px-0 md:py-0">
          <div className="flex flex-col gap-3.5">
            {/* Section Publication Overview */}
            <div className="rounded-xl border border-border overflow-hidden bg-background/60 text-xs">
              {assignedSections.length > 1 && (
                <div className="bg-muted/40 px-3.5 py-2.5 border-b border-border/70 flex items-center justify-between gap-2">
                  <span className="font-medium text-foreground">Assigned Sections</span>
                  <span className="font-semibold tabular-nums text-foreground">
                    {totalReadyAcrossSections}{" "}
                    {totalReadyAcrossSections === 1 ? "grade ready" : "grades ready"}
                  </span>
                </div>
              )}

              <div className="divide-y divide-border/60">
                {assignedSections.map((sec) => (
                  <div
                    key={sec.id}
                    className={cn(
                      "flex items-center justify-between gap-3 px-3.5 py-2.5 transition-colors",
                      assignedSections.length > 1 && sec.isCurrent && "bg-primary/5"
                    )}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-medium text-sm text-foreground truncate">
                        {sec.name}
                      </span>
                      {assignedSections.length > 1 && sec.isCurrent && (
                        <Badge variant="secondary" className="bg-primary/10 text-primary">
                          Viewing
                        </Badge>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {sec.isLoading ? (
                        <span className="flex items-center gap-1.5 text-muted-foreground text-xs">
                          <Spinner className="size-3" aria-hidden="true" />
                          Checking…
                        </span>
                      ) : sec.readyCount > 0 ? (
                        <Badge
                          variant="outline"
                          className="border-band-4/30 bg-band-4/15 text-band-4-text tabular-nums"
                        >
                          <span className="size-1.5 rounded-full bg-band-4 shrink-0" aria-hidden="true" />
                          {sec.readyCount} ready to publish
                        </Badge>
                      ) : (
                        <Badge variant="secondary" className="text-muted-foreground tabular-nums">
                          0 ready · No drafts yet
                        </Badge>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Zero Ready Alert (Actionable Recovery & Accessibility) */}
            {isZeroReadyTotal ? (
              <Alert
                aria-live="polite"
                className="rounded-xl border-band-2/30 bg-band-2/10 p-3.5 text-xs text-band-2-text"
              >
                <AlertCircle className="text-band-2-text" aria-hidden="true" />
                <AlertTitle className="text-xs font-semibold text-band-2-text">
                  No draft grades are ready to release
                </AlertTitle>
                <AlertDescription className="text-xs text-muted-foreground leading-relaxed">
                  No completed draft grades were found for this activity. Score student worksheets in the gradebook first before publishing to parent portals.
                </AlertDescription>
              </Alert>
            ) : eligibleCount === 0 && assignedSections.length > 1 ? (
              <Alert className="rounded-xl bg-muted/30">
                <AlertDescription className="flex items-center justify-between gap-2 text-xs">
                  <span>
                    No draft grades are ready in <strong>{sectionName ?? "this section"}</strong> yet.
                  </span>
                  <span className="font-semibold text-foreground tabular-nums shrink-0">
                    {totalReadyAcrossSections} ready in other {assignedSections.length - 1 === 1 ? "section" : "sections"}
                  </span>
                </AlertDescription>
              </Alert>
            ) : null}

            {/* What Happens Upon Release Checklist */}
            <div className="rounded-xl border border-border/70 bg-muted/30 p-3.5 flex flex-col gap-1.5 text-xs text-muted-foreground">
              <span className="font-medium text-foreground">What parents receive</span>
              <ul className="flex flex-col gap-1 pl-4 list-disc text-muted-foreground text-xs leading-relaxed">
                <li>
                  Scores and 5-criterion handwriting feedback become visible to parents immediately.
                </li>
                <li>
                  Unscored submissions and excused work stay private in your teacher portal.
                </li>
              </ul>
            </div>

            {/* High-Contrast Acknowledgment Checkbox */}
            {isMultiSectionRelease && totalReadyAcrossSections > 0 && (
              <Field
                orientation="horizontal"
                className="items-start gap-2.5 rounded-xl border border-border/80 bg-card hover:bg-muted/40 p-3 text-xs leading-relaxed text-foreground transition-colors"
              >
                <Checkbox
                  id="ack-cross-section"
                  checked={crossSectionAcknowledged}
                  onCheckedChange={(val) => setCrossSectionAcknowledged(Boolean(val))}
                  className="mt-0.5 border-foreground/60"
                  aria-describedby="ack-cross-section-desc"
                />
                <FieldLabel
                  htmlFor="ack-cross-section"
                  id="ack-cross-section-desc"
                  className="text-xs font-normal leading-relaxed cursor-pointer select-none"
                >
                  I have reviewed the sections above and confirm releasing ready grades across{" "}
                  <strong>all {assignedSections.length} assigned sections</strong>.
                </FieldLabel>
              </Field>
            )}
          </div>

        {message && (
          <Alert
            role="status"
            className="border-band-4/30 bg-band-4/10 text-band-4-text *:data-[slot=alert-description]:text-band-4-text"
          >
            <CheckCircle2 aria-hidden="true" />
            <AlertDescription className="text-xs">{message}</AlertDescription>
          </Alert>
        )}

        {error && (
          <Alert variant="destructive">
            <AlertCircle aria-hidden="true" />
            <AlertDescription className="text-xs">{error}</AlertDescription>
          </Alert>
        )}
        </ResponsiveModalBody>

        <ResponsiveModalFooter className="flex-col-reverse sm:flex-row sm:justify-end gap-2 md:mt-4 md:pt-4 md:border-t md:border-border/60 shrink-0">
          {isZeroReadyTotal ? (
            <Button onClick={() => onOpenChange(false)} className="h-10 sm:h-9 rounded-lg font-medium">
              Back to gradebook
            </Button>
          ) : (
            <>
              <Button variant="outline" disabled={pending} onClick={() => onOpenChange(false)} className="h-10 sm:h-9 rounded-lg font-medium">
                {message ? "Close" : "Cancel"}
              </Button>
              {!message && (
                <Button disabled={isConfirmDisabled} onClick={() => void save()} className="h-10 sm:h-9 rounded-lg font-medium">
                  {pending ? (
                    <>
                      <Spinner data-icon="inline-start" aria-hidden="true" />
                      Releasing…
                    </>
                  ) : (
                    `Release ${totalReadyAcrossSections} ${totalReadyAcrossSections === 1 ? "grade" : "grades"}`
                  )}
                </Button>
              )}
            </>
          )}
        </ResponsiveModalFooter>
      </ResponsiveModalContent>
    </ResponsiveModal>
  );
}
