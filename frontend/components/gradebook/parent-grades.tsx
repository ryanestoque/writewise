"use client";

import { ChevronRight } from "lucide-react";
import { useEffect, useMemo, useRef } from "react";
import { useChildGradebook } from "@/lib/hooks/use-gradebook";
import { useUnreadCommentThreads } from "@/lib/hooks/use-comments";
import { hasUnreadWorkComments } from "@/lib/comments/selection";
import { BandBadge } from "@/components/shared/band-badge";
import { QueryRecovery } from "@/components/shared/query-recovery";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import { Item, ItemActions, ItemContent } from "@/components/ui/item";
import { ParentGradesSkeleton } from "@/components/parent/parent-portal-skeletons";
import { WorkCommentsButton } from "@/components/comments/submission-comment-picker-sheet";
import { cn } from "@/lib/utils";
import type { GradebookCell } from "@/lib/hooks/use-gradebook";

function formatTeacherDisplayName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "Teacher";
  if (trimmed.toLowerCase().startsWith("teacher")) {
    return trimmed;
  }
  const firstName = trimmed.split(/\s+/)[0];
  return `Teacher ${firstName}`;
}

function formatPointsValue(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  const num = typeof value === "number" ? value : Number(value);
  if (Number.isNaN(num)) return String(value);
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(num);
}

function formatCourseworkStatus(status: GradebookCell["coursework_status"]): string {
  switch (status) {
    case "Draft":
      return "Turned in";
    case "Returned":
      return "New photo requested";
    case "Missing":
      return "Awaiting photo";
    default:
      return status;
  }
}

function formatCellPoints(cell: GradebookCell): string {
  if (cell.coursework_status === "Excused") return "Excused";
  if (cell.points_possible === null) return "Not a graded activity";
  const possible = formatPointsValue(cell.points_possible);
  if (cell.final_points !== null) {
    return `${formatPointsValue(cell.final_points)} / ${possible} pts`;
  }
  if (
    cell.coursework_status === "Assigned" ||
    cell.coursework_status === "Missing" ||
    cell.coursework_status === "Returned"
  ) {
    return `${possible} pts possible`;
  }
  return `Not yet released · ${possible} pts`;
}

export function ParentGrades({
  userId,
  childId,
  childName,
  highlightActivityId,
  onDismissTarget,
  onInspectActivity,
}: {
  userId: string;
  childId: string;
  childName?: string;
  highlightActivityId?: string;
  onDismissTarget?: () => void;
  onInspectActivity?: (target: { activityId: string; submissionId: string | null }) => void;
}) {
  const query = useChildGradebook(userId, childId, true);
  const unread = useUnreadCommentThreads(userId);
  const highlightedRowRef = useRef<HTMLLIElement | null>(null);

  const applicableGroups = useMemo(() => {
    if (!query.data || query.data.student_id !== childId) return [];
    return query.data.groups.filter((group) =>
      group.row.cells.some((cell) => cell.applicable)
    );
  }, [query.data, childId]);

  const hasHighlightMatch = useMemo(
    () =>
      Boolean(
        highlightActivityId &&
          applicableGroups.some((group) =>
            group.row.cells.some(
              (cell) => cell.activity_id === highlightActivityId && cell.applicable
            )
          )
      ),
    [highlightActivityId, applicableGroups]
  );

  useEffect(() => {
    if (hasHighlightMatch && highlightedRowRef.current) {
      highlightedRowRef.current.scrollIntoView({ block: "center" });
      highlightedRowRef.current.focus({ preventScroll: true });
    }
  }, [hasHighlightMatch, highlightActivityId]);

  if (!query.isAccountActive) {
    return (
      <section
        id="coursework-section"
        aria-labelledby="coursework-heading"
        className="flex flex-col gap-3"
      >
        <h2
          id="coursework-heading"
          className="font-heading text-base sm:text-lg font-semibold text-foreground"
        >
          Coursework
        </h2>
        <Alert role="status">
          <AlertDescription>Sign in again to view grades.</AlertDescription>
        </Alert>
      </section>
    );
  }

  if (query.isError) {
    return (
      <section
        id="coursework-section"
        aria-labelledby="coursework-heading"
        className="flex flex-col gap-3"
      >
        <h2
          id="coursework-heading"
          className="font-heading text-base sm:text-lg font-semibold text-foreground"
        >
          Coursework
        </h2>
        <QueryRecovery
          title="Grades could not be loaded"
          description="Try again to see the latest released grades."
          onRetry={() => void query.refetch()}
          isRetrying={query.isFetching}
        />
      </section>
    );
  }

  if (!query.data || query.data.student_id !== childId) {
    return <ParentGradesSkeleton />;
  }

  const missingHighlightBanner =
    highlightActivityId && !hasHighlightMatch ? (
      <Alert className="bg-card border-border">
        <AlertTitle>This grade is no longer available</AlertTitle>
        <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
          <span>The activity may have been removed or access may have changed.</span>
          {onDismissTarget && (
            <Button
              variant="outline"
              size="sm"
              onClick={onDismissTarget}
              className="h-11 sm:h-9 cursor-pointer touch-manipulation"
            >
              Dismiss
            </Button>
          )}
        </AlertDescription>
      </Alert>
    ) : null;

  if (applicableGroups.length === 0) {
    return (
      <section
        id="coursework-section"
        aria-labelledby="coursework-heading"
        className="flex flex-col gap-3"
      >
        <h2
          id="coursework-heading"
          className="font-heading text-base sm:text-lg font-semibold text-foreground"
        >
          Coursework
        </h2>
        {missingHighlightBanner}
        <Empty className="border border-solid border-border rounded-xl bg-card p-6 sm:p-8 gap-2">
          <EmptyHeader className="gap-1.5">
            <EmptyTitle className="text-base font-semibold text-foreground">
              No coursework grades yet
            </EmptyTitle>
            <EmptyDescription className="text-sm max-w-sm leading-relaxed">
              Released points and coursework updates from your child&apos;s teacher will appear here.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      </section>
    );
  }

  return (
    <section
      id="coursework-section"
      aria-labelledby="coursework-heading"
      className="flex flex-col gap-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2
          id="coursework-heading"
          className="font-heading text-base sm:text-lg font-semibold text-foreground"
        >
          Coursework
        </h2>
        {hasHighlightMatch && onDismissTarget && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onDismissTarget}
            className="h-11 sm:h-8 text-xs text-muted-foreground hover:text-foreground cursor-pointer touch-manipulation"
          >
            Clear highlight
          </Button>
        )}
      </div>
      {missingHighlightBanner}
      <div className="flex flex-col gap-4">
        {applicableGroups.map((group) => {
          const totals = group.row.totals;
          const hasPointTotals = totals.percentage !== null;
          return (
            <Card
              key={group.teacher_id}
              role="region"
              aria-labelledby={`grades-teacher-${group.teacher_id}`}
              className="p-0 gap-0 shadow-none"
            >
              <CardHeader className="items-center border-b border-border/80 px-4 py-4 sm:px-5 gap-0">
                <CardTitle
                  as="h3"
                  id={`grades-teacher-${group.teacher_id}`}
                  className="text-sm sm:text-base font-semibold text-foreground"
                >
                  {formatTeacherDisplayName(group.teacher_name)}
                </CardTitle>
                <CardAction className="row-span-1 self-center text-right tabular-nums">
                  {hasPointTotals ? (
                    <>
                      <p className="text-sm font-semibold text-foreground">
                        {formatPointsValue(totals.earned)} / {formatPointsValue(totals.possible)}{" "}
                        <span className="text-muted-foreground text-xs font-normal">pts</span>
                      </p>
                      <p className="text-muted-foreground mt-0.5 text-xs">
                        {formatPointsValue(totals.percentage)}%
                      </p>
                    </>
                  ) : (
                    <p className="text-muted-foreground text-xs font-medium">
                      No points released yet
                    </p>
                  )}
                </CardAction>
              </CardHeader>
              <CardContent className="p-0">
                <ul className="divide-y divide-border/70">
                  {group.activities.map((activity) => {
                    const cell = group.row.cells.find((item) => item.activity_id === activity.id);
                    if (!cell?.applicable) return null;
                    const isHighlighted = highlightActivityId === activity.id;
                    const hasUnread = hasUnreadWorkComments(unread.data, {
                      activityId: activity.id,
                      studentId: childId,
                    });
                    const canShowComments =
                      cell.active_submission_id !== null ||
                      cell.coursework_status === "Returned" ||
                      hasUnread;
                    const teacherDisplayName = formatTeacherDisplayName(group.teacher_name);
                    const hasCompositeScore = cell.assessment_composite !== null;
                    const pointsLabel = formatCellPoints(cell);
                    const statusText = `${formatCourseworkStatus(cell.coursework_status)}${cell.late ? " · Late" : ""}${activity.is_archived ? " · Archived" : ""}`;

                    return (
                      <Item
                        key={activity.id}
                        render={
                          <li
                            id={`parent-grade-${activity.id}`}
                            ref={isHighlighted ? highlightedRowRef : undefined}
                            tabIndex={isHighlighted ? -1 : undefined}
                          />
                        }
                        className={cn(
                          "group/row relative rounded-none border-0 scroll-mt-24 flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-4 py-3.5 sm:px-5 focus:outline-none",
                          isHighlighted
                            ? "bg-primary/5 ring-primary ring-2 ring-inset"
                            : onInspectActivity && "hover:bg-muted/40 transition-colors"
                        )}
                      >
                        <ItemContent className="min-w-0 w-full sm:w-auto flex-1 gap-0">
                          {onInspectActivity ? (
                            <div className="min-w-0 flex flex-col gap-0.5 py-1.5 sm:py-1">
                              <h4 className="font-sans text-sm font-medium text-foreground break-words">
                                <Button
                                  type="button"
                                  variant="ghost"
                                  onClick={() =>
                                    onInspectActivity({
                                      activityId: activity.id,
                                      submissionId: cell.active_submission_id,
                                    })
                                  }
                                  aria-describedby={`parent-grade-meta-${activity.id}`}
                                  className="group h-auto flex w-full sm:w-auto items-center justify-between gap-3 min-h-11 sm:min-h-0 text-left font-medium whitespace-normal rounded-md py-1.5 sm:py-0 -mx-1.5 px-1.5 -my-1.5 sm:my-0 hover:bg-muted/50 sm:hover:bg-transparent cursor-pointer touch-manipulation after:absolute after:inset-0 after:content-['']"
                                >
                                  <span className="min-w-0 group-hover/row:text-primary transition-colors break-words">
                                    {activity.title}
                                  </span>
                                  <ChevronRight
                                    className="sm:hidden size-4 shrink-0 text-muted-foreground/70 group-hover:text-primary group-hover:translate-x-0.5 transition-transform motion-reduce:transition-none"
                                    aria-hidden="true"
                                  />
                                </Button>
                              </h4>
                              <p id={`parent-grade-meta-${activity.id}`} className="text-muted-foreground text-xs">
                                <span className="sm:hidden">
                                  {statusText} · <span className="tabular-nums">{pointsLabel}</span>
                                </span>
                                <span className="hidden sm:inline">
                                  {statusText}
                                </span>
                              </p>
                            </div>
                          ) : (
                            <div className="flex flex-col gap-0.5 py-1.5 sm:py-1">
                              <h4 className="font-sans text-sm font-medium text-foreground break-words">
                                {activity.title}
                              </h4>
                              <p className="text-muted-foreground text-xs">
                                <span className="sm:hidden">
                                  {statusText} · <span className="tabular-nums">{pointsLabel}</span>
                                </span>
                                <span className="hidden sm:inline">
                                  {statusText}
                                </span>
                              </p>
                            </div>
                          )}
                        </ItemContent>

                        {hasCompositeScore || canShowComments ? (
                          <ItemActions className="justify-between sm:justify-end gap-3 w-full sm:w-auto pt-1 sm:pt-0 shrink-0">
                            <div className="flex flex-col sm:items-end gap-1">
                              {hasCompositeScore ? (
                                <div className="flex items-center gap-1.5">
                                  <span className="font-sans text-xs font-semibold tabular-nums text-foreground">
                                    {Math.round(Number(cell.assessment_composite))}%
                                  </span>
                                  <BandBadge
                                    score={Number(cell.assessment_composite)}
                                    size="sm"
                                    showDot
                                  />
                                </div>
                              ) : (
                                <div className="sm:hidden" />
                              )}
                              <p className="hidden sm:block text-xs sm:text-sm font-medium tabular-nums text-foreground">
                                {pointsLabel}
                              </p>
                            </div>

                            {canShowComments && (
                              <div className="shrink-0 relative z-10">
                                <WorkCommentsButton
                                  scope={{ activityId: activity.id, studentId: childId }}
                                  activeSubmissionId={cell.active_submission_id}
                                  studentName={childName}
                                  activityTitle={activity.title}
                                  teacherName={teacherDisplayName}
                                  audience="parent"
                                  hasUnread={hasUnread}
                                  worksheetContext={
                                    onInspectActivity
                                      ? {
                                          onViewWorksheet: () =>
                                            onInspectActivity({
                                              activityId: activity.id,
                                              submissionId: cell.active_submission_id,
                                            }),
                                        }
                                      : undefined
                                  }
                                />
                              </div>
                            )}

                            {onInspectActivity && (
                              <ChevronRight
                                className="hidden sm:block size-4 shrink-0 text-muted-foreground/70 group-hover/row:text-primary group-hover/row:translate-x-0.5 transition-transform motion-reduce:transition-none pointer-events-none"
                                aria-hidden="true"
                              />
                            )}
                          </ItemActions>
                        ) : (
                          <ItemActions className="hidden sm:flex items-center justify-end gap-3 shrink-0">
                            <p className="text-xs sm:text-sm font-medium tabular-nums text-foreground">
                              {pointsLabel}
                            </p>
                            {onInspectActivity && (
                              <ChevronRight
                                className="size-4 shrink-0 text-muted-foreground/70 group-hover/row:text-primary group-hover/row:translate-x-0.5 transition-transform motion-reduce:transition-none pointer-events-none"
                                aria-hidden="true"
                              />
                            )}
                          </ItemActions>
                        )}
                      </Item>
                    );
                  })}
                </ul>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </section>
  );
}
