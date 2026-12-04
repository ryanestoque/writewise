"use client";

import { useState, useCallback, useEffect, useMemo } from "react";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { useParentPortal } from "@/components/parent-portal-provider";
import { AvatarPickerPopover } from "@/components/avatar-picker-popover";
import { BadgePopover } from "@/components/badge-popover";
import { BadgeSection } from "@/components/badge-section";
import { LatestSubmissionCard } from "@/components/parent/latest-submission-card";
import { TakeHomeActivities } from "@/components/parent/take-home-activities";
import { QueryRecovery } from "@/components/shared/query-recovery";
import {
  LatestSubmissionSkeleton,
  ParentGradesSkeleton,
  ParentPortalPageSkeleton,
  PastWorksheetsSkeleton,
  ProgressTrendSkeleton,
} from "@/components/parent/parent-portal-skeletons";

const CriterionTrendChart = dynamic(
  () => import("@/components/dashboard/criterion-trend-chart").then((m) => m.CriterionTrendChart),
  { ssr: false, loading: () => <ProgressTrendSkeleton bare /> }
);
const PastWorksheetsSection = dynamic(
  () => import("@/components/parent/submission-history-dialog").then((m) => m.PastWorksheetsSection),
  { ssr: false, loading: () => <PastWorksheetsSkeleton /> }
);
const SampleReportPreview = dynamic(
  () => import("@/components/parent/sample-report-preview").then((m) => m.SampleReportPreview),
  { ssr: false }
);
const NotificationWorkDestination = dynamic(
  () => import("@/components/parent/notification-work-destination").then((m) => m.NotificationWorkDestination),
  { ssr: false }
);
const ParentGrades = dynamic(
  () => import("@/components/gradebook/parent-grades").then((m) => m.ParentGrades),
  { ssr: false, loading: () => <ParentGradesSkeleton /> }
);
const SubmissionCommentThreadSheet = dynamic(
  () => import("@/components/comments/submission-comment-thread-sheet").then((m) => m.SubmissionCommentThreadSheet),
  { ssr: false }
);
import {
  useChildScoreHistory,
  useTakeHomeActivities,
  useChildLatestScores,
  useUpdateChildAvatar,
  type TakeHomeActivity,
} from "@/lib/hooks/use-parent-data";
import { useChildGradebook } from "@/lib/hooks/use-gradebook";
import { computeStrengthAndFocus, PARENT_CRITERIA_LIST } from "@/lib/utils/scoring";
import { resolveWritingTip } from "@/lib/utils/writing-tips";
import { formatActivityDueAt } from "@/lib/utils/activity-deadlines";
import { compareParentActivityUrgency, getParentActivityStatus } from "@/lib/utils/parent-activity-status";
import { useActivityNow } from "@/components/activities/activity-work-status";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { BandBadge } from "@/components/shared/band-badge";
import { HorizontalScrollRail } from "@/components/shared/horizontal-scroll-rail";
import { cn } from "@/lib/utils";
import { useScrolled } from "@/hooks/use-scrolled";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
} from "@/components/ui/tabs";
import {
  UserX,
  PenTool,
  Camera,
  Clock,
} from "lucide-react";

type ParentProgressTab = "overview" | "to-write" | "progress" | "grades";

function ParentHeaderUploadAction({
  takeHomeActivities,
  onUploadActivity,
  onOpenUploadDialog,
}: {
  takeHomeActivities: TakeHomeActivity[];
  onUploadActivity: (activityId: string) => void;
  onOpenUploadDialog: () => void;
}) {
  const now = useActivityNow();

  const openTakeHomeActivities = useMemo(() => {
    return takeHomeActivities
      .filter((a) => {
        const status = getParentActivityStatus(a, now);
        return status.canSend && !status.excused;
      })
      .sort((a, b) => compareParentActivityUrgency(a, b, now));
  }, [takeHomeActivities, now]);

  const hasUrgentActivity = useMemo(
    () => takeHomeActivities.some((activity) => getParentActivityStatus(activity, now).urgency != null),
    [takeHomeActivities, now]
  );

  if (openTakeHomeActivities.length === 0 || hasUrgentActivity) {
    return null;
  }

  return (
    <Button
      type="button"
      size="sm"
      onClick={() => {
        if (openTakeHomeActivities.length === 1) {
          onUploadActivity(openTakeHomeActivities[0].id);
        } else {
          onOpenUploadDialog();
        }
      }}
      className="h-11 sm:h-9 font-medium text-xs sm:text-sm cursor-pointer touch-manipulation"
    >
      <Camera data-icon="inline-start" aria-hidden="true" />
      <span>Send photo</span>
    </Button>
  );
}

function UrgentPracticeBanner({
  takeHomeActivities,
  onNavigateToWrite,
  onUploadActivity,
}: {
  takeHomeActivities: TakeHomeActivity[];
  onNavigateToWrite: () => void;
  onUploadActivity: (activityId: string) => void;
}) {
  const now = useActivityNow();

  const urgentActivities = useMemo(
    () =>
      takeHomeActivities
        .filter((activity) => getParentActivityStatus(activity, now).urgency != null)
        .sort((a, b) => compareParentActivityUrgency(a, b, now)),
    [takeHomeActivities, now]
  );
  const urgentActivity = urgentActivities[0];
  const urgentStatus = urgentActivity ? getParentActivityStatus(urgentActivity, now) : null;

  if (!urgentActivity || !urgentStatus) {
    return null;
  }

  return (
    <Alert
      role="region"
      aria-label="Practice worksheet needing attention"
      className={cn(
        "flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors",
        urgentStatus.urgency === "teacher_returned"
          ? "border-primary/40 bg-primary/5"
          : urgentStatus.urgency === "retake_needed"
            ? "border-warning/40 bg-warning/10"
            : "border-band-2/40 bg-band-2/10"
      )}
    >
      <div className="min-w-0 flex-1 flex flex-col gap-0.5">
        <div className="flex items-center justify-between gap-2 min-w-0">
          <AlertTitle className="text-sm font-semibold text-foreground truncate min-w-0">
            <span
              className={cn(
                "mr-1.5",
                urgentStatus.urgency === "teacher_returned"
                  ? "text-primary"
                  : urgentStatus.urgency === "retake_needed"
                    ? "text-warning-foreground"
                    : "text-band-2-text"
              )}
            >
              {urgentStatus.urgency === "teacher_returned"
                ? "New photo requested:"
                : urgentStatus.urgency === "retake_needed"
                  ? "Clearer photo needed:"
                  : urgentStatus.urgency === "overdue"
                    ? "Past due:"
                    : "Due soon:"}
            </span>
            {urgentActivity.title}
          </AlertTitle>
          {urgentActivities.length > 1 && (
            <Button
              type="button"
              variant="link"
              size="xs"
              onClick={onNavigateToWrite}
              className="sm:hidden relative shrink-0 h-auto p-0 font-medium cursor-pointer text-xs touch-manipulation after:absolute after:-inset-2 after:content-['']"
            >
              + {urgentActivities.length - 1} more
            </Button>
          )}
        </div>
        {(urgentActivity.dueAt || urgentActivities.length > 1) && (
          <AlertDescription className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
            {urgentActivity.dueAt && (
              <span className="tabular-nums">
                Due {formatActivityDueAt(urgentActivity.dueAt)}
              </span>
            )}
            {urgentActivities.length > 1 && (
              <Button
                type="button"
                variant="link"
                size="xs"
                onClick={onNavigateToWrite}
                className="hidden sm:inline-flex relative h-auto p-0 font-medium cursor-pointer text-xs touch-manipulation after:absolute after:-inset-2 after:content-['']"
              >
                + {urgentActivities.length - 1} more
              </Button>
            )}
          </AlertDescription>
        )}
      </div>

      <Button
        type="button"
        size="sm"
        onClick={() => onUploadActivity(urgentActivity.id)}
        aria-haspopup="dialog"
        aria-label={`Send ${urgentStatus.urgency === "teacher_returned" || urgentStatus.urgency === "retake_needed" ? "new " : ""}photo for ${urgentActivity.title}`}
        className="h-11 sm:h-9 w-full sm:w-auto shrink-0 font-medium text-xs sm:text-sm cursor-pointer touch-manipulation"
      >
        <Camera data-icon="inline-start" aria-hidden="true" />
        <span>
          {urgentStatus.urgency === "teacher_returned" || urgentStatus.urgency === "retake_needed"
            ? "Send new photo"
            : "Send photo"}
        </span>
      </Button>
    </Alert>
  );
}

function PracticeTabCountBadge({ takeHomeActivities }: { takeHomeActivities: TakeHomeActivity[] }) {
  const now = useActivityNow();
  const count = useMemo(
    () =>
      takeHomeActivities.filter((a) => {
        const status = getParentActivityStatus(a, now);
        return status.canSend && !status.excused;
      }).length,
    [takeHomeActivities, now]
  );

  if (count === 0) return null;

  return (
    <Badge
      variant="secondary"
      className="h-auto rounded-full px-1.5 py-0 text-xs font-bold tabular-nums border-border"
    >
      <span aria-hidden="true">{count}</span>
      <span className="sr-only">
        {`, ${count} to send`}
      </span>
    </Badge>
  );
}

export function ProgressPageContent() {
  const searchParams = useSearchParams();
  const isScrolled = useScrolled(16);
  const [selectedTab, setSelectedTab] = useState<ParentProgressTab | null>(null);
  const [inspectedGradeWork, setInspectedGradeWork] = useState<{
    activityId: string;
    submissionId: string | null;
  } | null>(null);

  const {
    selectedChildId,
    selectedChild,
    isLoading: childrenLoading,
    isError: childrenError,
    isRetrying: childrenRetrying,
    retryChildren,
    openUploadDialog,
    openCursiveGuide,
    openRubric,
    userId,
    notificationTarget,
    badgeTargetStatus,
    dismissNotificationTarget,
  } = useParentPortal();
  const { saveChildAvatar, isSavingAvatar } = useUpdateChildAvatar(userId);
  const badgeDestination = badgeTargetStatus === "available" &&
    notificationTarget.kind === "growth_badges" && notificationTarget.childId === selectedChildId;

  useEffect(() => {
    if (badgeDestination) document.getElementById("growth-badges")?.scrollIntoView({ block: "start" });
  }, [badgeDestination, selectedChildId]);

  const handleNavigateToWrite = useCallback(() => {
    if (badgeTargetStatus) dismissNotificationTarget(null);
    setSelectedTab("to-write");
  }, [badgeTargetStatus, dismissNotificationTarget]);

  const handleUploadActivity = useCallback(
    (activityId: string) => {
      openUploadDialog(activityId);
    },
    [openUploadDialog]
  );

  const {
    data: allHistory,
    isLoading: historyLoading,
    isError: historyError,
    isFetching: historyRetrying,
    refetch: refetchHistory,
  } =
    useChildScoreHistory(selectedChildId);
  const history = useMemo(
    () =>
      allHistory?.filter(
        (row) =>
          row.isActiveAttempt &&
          row.status === "completed" &&
          !!row.releasedAt &&
          row.compositeScore != null
      ),
    [allHistory]
  );
  const { data: activities, isSuccess: practiceLoaded } = useTakeHomeActivities(selectedChildId);

  const takeHomeActivities = useMemo(() => {
    if (!activities) return [];
    return activities.filter((a) => a.isTakeHome);
  }, [activities]);

  const hasPendingSubmission = Boolean(
    allHistory?.some(
      (row) =>
        row.isActiveAttempt &&
        (row.status === "processing" || (row.status === "completed" && !row.releasedAt))
    )
  );
  const { data: latestScores, isSuccess: latestFeedbackLoaded } = useChildLatestScores(selectedChildId, {
    hasPendingSubmission,
  });

  const { practiceFocus } = useMemo(() => {
    return computeStrengthAndFocus(latestScores?.scores, latestScores?.bands);
  }, [latestScores]);

  const practiceFocusTip = useMemo(() => {
    if (!practiceFocus || !latestScores) return null;
    const key = practiceFocus.key;
    return (
      resolveWritingTip({
        criterion: key,
        audience: "parent",
        band: latestScores.bands[key],
        score: latestScores.scores[key],
        overlay: latestScores.overlay,
        measurement: latestScores.measurement,
        targetText: latestScores.activityText,
        seed: latestScores.submissionId,
      })?.tip ?? null
    );
  }, [practiceFocus, latestScores]);
  const notificationTargetData =
    notificationTarget.kind === "valid" &&
      selectedChildId === notificationTarget.target.childId
      ? notificationTarget.target
      : null;
  const gradeDestination = notificationTargetData?.view === "grades";
  const now = useActivityNow();
  const commentHistoryMatch = notificationTargetData?.submissionId
    ? allHistory?.find((row) => row.submissionId === notificationTargetData.submissionId)
    : undefined;
  const commentActivityMatch = notificationTargetData?.activityId
    ? takeHomeActivities.find((a) => a.id === notificationTargetData.activityId)
    : undefined;
  const canSendPhotoFromCommentSheet = Boolean(
    notificationTargetData &&
      commentActivityMatch &&
      getParentActivityStatus(commentActivityMatch, now).canSend
  );
  const childGradebook = useChildGradebook(
    userId,
    selectedChildId,
    Boolean(userId && selectedChildId && notificationTargetData?.view === "comments")
  );
  const targetActivityId = notificationTargetData?.activityId;
  const parentTeacherName = useMemo(() => {
    const groups = childGradebook.data?.groups;
    if (!groups || groups.length === 0) return undefined;
    if (targetActivityId) {
      const match = groups.find((g) =>
        g.activities.some((a) => a.id === targetActivityId)
      );
      if (match?.teacher_name?.trim()) {
        const raw = match.teacher_name.trim();
        return raw.toLowerCase().startsWith("teacher") ? raw : `Teacher ${raw.split(/\s+/)[0]}`;
      }
    }
    const raw = groups[0]?.teacher_name?.trim();
    if (!raw) return undefined;
    return raw.toLowerCase().startsWith("teacher") ? raw : `Teacher ${raw.split(/\s+/)[0]}`;
  }, [childGradebook.data, targetActivityId]);

  const notificationDestination = notificationTargetData?.view === "comments" && notificationTargetData.submissionId ? (
    <SubmissionCommentThreadSheet
      key={`${userId}:${notificationTargetData.childId}:${notificationTargetData.submissionId}`}
      userId={userId}
      target={{
        activityId: notificationTargetData.activityId,
        studentId: notificationTargetData.childId,
        submissionId: notificationTargetData.submissionId,
      }}
      open
      audience="parent"
      studentName={selectedChild?.fullName}
      teacherName={parentTeacherName}
      activityTitle={commentActivityMatch?.title}
      worksheetContext={{
        targetText: commentHistoryMatch?.targetText ?? commentActivityMatch?.targetText,
        canSendNewPhoto: canSendPhotoFromCommentSheet,
        onViewWorksheet: () => {
          const next = {
            activityId: notificationTargetData.activityId,
            submissionId: notificationTargetData.submissionId ?? null,
          };
          dismissNotificationTarget();
          setInspectedGradeWork(next);
        },
        onSendNewPhoto: canSendPhotoFromCommentSheet
          ? () => {
              const targetActivityId = notificationTargetData.activityId;
              dismissNotificationTarget();
              handleUploadActivity(targetActivityId);
            }
          : undefined,
      }}
      onOpenChange={(open) => {
        if (!open) dismissNotificationTarget();
      }}
    />
  ) : notificationTarget.kind !== "none" && notificationTarget.kind !== "growth_badges" && !gradeDestination ? (
    <NotificationWorkDestination
      key={`${notificationTargetData?.childId}:${notificationTargetData?.activityId}:${notificationTargetData?.submissionId}`}
      userId={userId}
      target={notificationTargetData}
      childName={selectedChild?.fullName ?? "Your child"}
      onClose={dismissNotificationTarget}
      onUploadActivity={handleUploadActivity}
    />
  ) : null;

  if (childrenLoading) {
    return <ParentPortalPageSkeleton />;
  }

  if (childrenError && !selectedChild) {
    return (
      <div className="w-full px-4 py-6 sm:px-6">
        <QueryRecovery
          title="Could not load child profiles"
          description="We could not check your linked child profiles. Please check your connection and try again."
          onRetry={retryChildren}
          isRetrying={childrenRetrying}
        />
      </div>
    );
  }

  if (!selectedChild) {
    return (
      <div className="w-full px-4 py-6 sm:px-6">
        {notificationDestination}
        <div className="max-w-md mx-auto my-12">
          <Empty className="border border-border rounded-xl shadow-warm bg-card py-10">
            <EmptyMedia variant="icon" className="bg-muted text-muted-foreground">
              <UserX className="size-6" aria-hidden="true" />
            </EmptyMedia>
            <EmptyHeader>
              <EmptyTitle>No Linked Student Profile</EmptyTitle>
              <EmptyDescription className="text-sm leading-relaxed">
                No student profile is linked to your parent account yet. Please check with your child&apos;s teacher to verify your invitation.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        </div>
      </div>
    );
  }

  const firstName = selectedChild.fullName.trim().split(/\s+/)[0] || selectedChild.fullName;
  const scoredCount = history?.length ?? 0;
  const showExampleFeedback = latestFeedbackLoaded && latestScores === null;
  const requestedGrades = searchParams.getAll("tab").length === 1 && searchParams.get("tab") === "grades";
  const isResolvingInitialTab =
    selectedTab === null && !badgeDestination && !gradeDestination && !requestedGrades && historyLoading;
  const defaultTab: ParentProgressTab =
    requestedGrades
      ? "grades"
      : !historyLoading && scoredCount === 0 && takeHomeActivities.length > 0
        ? "to-write"
        : "overview";
  const activeTab: ParentProgressTab = badgeDestination ? "progress"
    : gradeDestination ? "grades" : selectedTab ?? defaultTab;

  return (
    <div className="w-full min-w-0 flex flex-col">
      {/* Notification Deep-Link Modal */}
      {notificationDestination}
      {!badgeTargetStatus && !notificationDestination && inspectedGradeWork && selectedChildId && (
        <NotificationWorkDestination
          key={`grade-inspect:${selectedChildId}:${inspectedGradeWork.activityId}:${inspectedGradeWork.submissionId}`}
          userId={userId}
          target={{
            childId: selectedChildId,
            activityId: inspectedGradeWork.activityId,
            submissionId: inspectedGradeWork.submissionId,
          }}
          childName={selectedChild.fullName}
          onClose={() => setInspectedGradeWork(null)}
          onUploadActivity={handleUploadActivity}
        />
      )}

      {/* Segmented 4-Tab View: Recent, Practice, Progress, Grades */}
      <Tabs
        value={activeTab}
        onValueChange={(val) => {
          if (badgeTargetStatus || gradeDestination || requestedGrades) {
            dismissNotificationTarget(null);
          }
          setSelectedTab(val as ParentProgressTab);
        }}
        className="w-full gap-0 flex flex-col"
      >
        {/* Sticky Sub-Navbar directly below the main navbar (top-14) with 1px upward overlap to prevent subpixel seams */}
        <div
          data-scrolled={isScrolled}
          className="sticky top-[calc(3.5rem-1px)] z-30 min-h-[calc(2.75rem+1px)] pt-px w-full border-b border-border/80 bg-background transition-[border-color,box-shadow] duration-200 ease-out data-[scrolled=true]:border-border data-[scrolled=true]:shadow-warm print:hidden"
        >
          <div className="w-full px-4 sm:px-6">
            <HorizontalScrollRail>
              <TabsList
                variant="line"
                aria-label={`${firstName}'s portal sections`}
                className="w-max min-w-full sm:min-w-0 sm:w-fit flex justify-between sm:justify-start h-auto -mb-px gap-1 sm:gap-2 rounded-none bg-transparent p-0"
              >
                <TabsTrigger
                  value="overview"
                  className="flex-1 min-w-max sm:flex-initial min-h-11 inline-flex items-center justify-center gap-1.5 sm:gap-2 px-2.5 sm:px-4 py-2 text-xs sm:text-sm font-semibold cursor-pointer whitespace-nowrap rounded-none touch-manipulation data-active:text-primary data-active:after:bg-primary"
                >
                  <span>Recent</span>
                </TabsTrigger>

                <TabsTrigger
                  value="to-write"
                  className="flex-1 min-w-max sm:flex-initial min-h-11 inline-flex items-center justify-center gap-1.5 sm:gap-2 px-2.5 sm:px-4 py-2 text-xs sm:text-sm font-semibold cursor-pointer whitespace-nowrap rounded-none touch-manipulation data-active:text-primary data-active:after:bg-primary"
                >
                  <span>Practice</span>
                  <PracticeTabCountBadge takeHomeActivities={takeHomeActivities} />
                </TabsTrigger>

                <TabsTrigger
                  value="progress"
                  className="flex-1 min-w-max sm:flex-initial min-h-11 inline-flex items-center justify-center gap-1.5 sm:gap-2 px-2.5 sm:px-4 py-2 text-xs sm:text-sm font-semibold cursor-pointer whitespace-nowrap rounded-none touch-manipulation data-active:text-primary data-active:after:bg-primary"
                >
                  <span>Progress</span>
                </TabsTrigger>

                <TabsTrigger
                  value="grades"
                  className="flex-1 min-w-max sm:flex-initial min-h-11 inline-flex items-center justify-center gap-1.5 sm:gap-2 px-2.5 sm:px-4 py-2 text-xs sm:text-sm font-semibold cursor-pointer whitespace-nowrap rounded-none touch-manipulation data-active:text-primary data-active:after:bg-primary"
                >
                  <span>Grades</span>
                </TabsTrigger>
              </TabsList>
            </HorizontalScrollRail>
          </div>
        </div>

        {/* Main Content Area */}
        <div className="w-full px-4 sm:px-6 py-6 flex flex-col gap-6 pb-16">
          {/* Page Header Bar (Matches Teacher Portal Dashboard Header) */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <BadgePopover
                key={selectedChild.id}
                size="lg"
                studentId={selectedChild.id}
                studentName={selectedChild.fullName}
                avatarId={selectedChild.avatarId}
                actions={
                  <AvatarPickerPopover
                    value={selectedChild.avatarId}
                    onSelect={async (avatarId) => {
                      await saveChildAvatar({ childId: selectedChild.id, avatarId });
                    }}
                    trigger={
                      <Button
                        type="button"
                        variant="outline"
                        className="h-11 w-fit sm:h-9"
                        disabled={isSavingAvatar}
                        focusableWhenDisabled
                      >
                        Change avatar
                      </Button>
                    }
                  />
                }
              />
              <div className="flex flex-col gap-0.5 min-w-0">
                <h1 className="text-2xl sm:text-3xl font-heading font-semibold text-foreground tracking-tight wrap-anywhere">
                  {firstName}&apos;s handwriting
                </h1>
                <p className="text-xs sm:text-sm text-muted-foreground">
                  Section {selectedChild.section}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <ParentHeaderUploadAction
                takeHomeActivities={takeHomeActivities}
                onUploadActivity={handleUploadActivity}
                onOpenUploadDialog={openUploadDialog}
              />
            </div>
          </div>

          {badgeTargetStatus === "unavailable" && (
            <Alert>
              <AlertTitle>Growth badges are unavailable for that child</AlertTitle>
              <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                <p>Choose a linked child to view their growth badges.</p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => dismissNotificationTarget()}
                  className="h-11 sm:h-9 cursor-pointer touch-manipulation"
                >
                  Dismiss
                </Button>
              </AlertDescription>
            </Alert>
          )}

          {childrenError && (
            <QueryRecovery
              title="Could not refresh child profiles"
              description="Showing the child profiles loaded earlier. Please check your connection and try again to get the latest information."
              onRetry={retryChildren}
              isRetrying={childrenRetrying}
            />
          )}

          {historyError && (
            <QueryRecovery
              title={allHistory === undefined ? "Could not load progress history" : "Could not refresh progress history"}
              description={allHistory === undefined
                ? "Your worksheet history is unavailable right now. Please check your connection and try again."
                : "Showing the worksheet history loaded earlier. Try again to check for newly shared results."}
              onRetry={() => { void refetchHistory(); }}
              isRetrying={historyRetrying}
            />
          )}

          {activeTab !== "to-write" && (
            <UrgentPracticeBanner
              takeHomeActivities={takeHomeActivities}
              onNavigateToWrite={handleNavigateToWrite}
              onUploadActivity={handleUploadActivity}
            />
          )}

          {/* Tab 1: Overview (Coaching Hero + Latest Worksheet) */}
          <TabsContent value="overview" className="flex flex-col gap-6">
          {isResolvingInitialTab ? (
            <LatestSubmissionSkeleton childFirstName={firstName} />
          ) : (
            <>
              {hasPendingSubmission && latestScores && (
                <Alert
                  role="status"
                  className="border-primary/25 bg-secondary/50 sm:grid-cols-[auto_1fr_auto] sm:items-center sm:gap-y-0"
                >
                  <Clock className="text-primary" aria-hidden="true" />
                  <AlertTitle className="text-sm font-medium text-foreground min-w-0">
                    New worksheet received · waiting for teacher review
                  </AlertTitle>
                  <AlertDescription className="col-start-2 pt-2 sm:col-start-3 sm:row-span-2 sm:self-center sm:justify-self-end sm:pt-0">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setSelectedTab("progress");
                      }}
                      className="h-11 sm:h-9 text-xs font-medium shrink-0 cursor-pointer bg-card"
                    >
                      View history
                    </Button>
                  </AlertDescription>
                </Alert>
              )}
              <LatestSubmissionCard
                key={selectedChildId}
                userId={userId}
                childId={selectedChildId}
                childName={selectedChild.fullName}
                childAvatarId={selectedChild.avatarId}
                history={history}
                onOpenRubric={openRubric}
                onOpenCursiveGuide={openCursiveGuide}
                hasPendingSubmission={hasPendingSubmission}
                hasNoAssignedPractice={practiceLoaded && takeHomeActivities.length === 0}
                onNavigateToWrite={handleNavigateToWrite}
              />
              {showExampleFeedback && (
                <SampleReportPreview
                  onOpenRubric={openRubric}
                  defaultCollapsed={true}
                />
              )}
            </>
          )}
        </TabsContent>

        {/* Tab 2: To-Write (Assigned Take-Home Practice) */}
        <TabsContent value="to-write" className="flex flex-col gap-6">
          <section
            id="assigned-take-home-section"
            aria-labelledby="take-home-heading"
            className="flex flex-col gap-3 scroll-mt-28"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2
                id="take-home-heading"
                className="font-heading text-base sm:text-lg font-semibold text-foreground"
              >
                Practice worksheets
              </h2>
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-haspopup="dialog"
                onClick={() => openCursiveGuide()}
                className="h-11 sm:h-8 px-3 rounded-full text-xs font-medium text-foreground border-border/80 bg-background hover:text-primary hover:border-primary/40 hover:bg-primary/5 active:bg-primary/10 cursor-pointer touch-manipulation transition-colors shadow-warm-sm"
              >
                <PenTool data-icon="inline-start" className="text-primary" aria-hidden="true" />
                <span>Cursive Guide</span>
              </Button>
            </div>

            <TakeHomeActivities
              key={selectedChildId}
              childId={selectedChildId}
              childName={selectedChild.fullName}
              onUploadClick={handleUploadActivity}
              showExpandButton={false}
              onViewScoredHistory={(target) => setInspectedGradeWork(target)}
              gridClassName="grid grid-cols-[repeat(auto-fill,minmax(min(100%,300px),1fr))] gap-4"
              practiceFocusKey={practiceFocus?.key}
              practiceFocusTip={practiceFocusTip}
            />
          </section>
        </TabsContent>

        {/* Tab 3: Progress (Trend Chart & Past Worksheets Archive) */}
        <TabsContent value="progress" className="flex flex-col gap-6">
          <BadgeSection studentId={selectedChild.id} autoExpand={badgeDestination} />
          <section
            id="progress-trends-section"
            aria-labelledby="progress-trends-heading"
            className="flex flex-col gap-3 scroll-mt-28"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2
                id="progress-trends-heading"
                className="font-heading text-base sm:text-lg font-semibold text-foreground"
              >
                Progress over time
              </h2>
            </div>

            {historyLoading ? (
              <ProgressTrendSkeleton />
            ) : history && history.length >= 2 ? (
              <Card className="p-0 gap-0 shadow-none min-w-0">
                <CardContent className="p-4 sm:p-6 min-w-0">
                  <CriterionTrendChart
                    history={history}
                    variant="parent"
                    showScoreDetails={true}
                    practiceFocusKey={practiceFocus?.key}
                  />
                </CardContent>
              </Card>
            ) : scoredCount === 1 && history?.[0] ? (
              <Card className="p-0 gap-0 shadow-none">
                <CardContent className="p-5 sm:p-6 flex flex-col gap-4">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="flex flex-col gap-1">
                      <h3 className="font-heading text-base font-semibold text-foreground">
                        1 of 2 worksheets checked
                      </h3>
                      <p className="text-sm text-muted-foreground leading-relaxed font-sans tabular-nums">
                        &ldquo;{history[0].targetText}&rdquo; ({new Date(history[0].submissionDate).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}) · Trend chart unlocks after the next worksheet.
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 self-start">
                      <BandBadge score={history[0].compositeScore} band={history[0].compositeBand} size="sm" showDot />
                      {history[0].compositeScore != null && (
                        <span className="font-sans text-sm font-semibold tabular-nums text-foreground">
                          {Math.round(history[0].compositeScore)}%
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Flat 5-Criteria Baseline Summary (no nested cards) */}
                  <Separator className="bg-border/70" />
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-x-6 gap-y-3">
                    {PARENT_CRITERIA_LIST.map((criterion) => {
                      const criterionScore = history[0].scores[criterion.key];
                      const criterionBand = history[0].bands[criterion.key];

                      return (
                        <div key={criterion.key} className="flex sm:flex-col items-center sm:items-start justify-between gap-1.5">
                          <span className="text-xs font-medium text-muted-foreground truncate">
                            {criterion.label}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <BandBadge band={criterionBand} score={criterionScore} size="sm" showDot />
                            {criterionScore != null && (
                              <span className="font-sans text-xs font-medium tabular-nums text-muted-foreground">
                                {Math.round(criterionScore)}%
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </CardContent>
              </Card>
            ) : (
              <Empty className="border border-solid border-border rounded-xl bg-card p-6 sm:p-8 gap-3">
                <EmptyHeader className="gap-1.5">
                  <EmptyTitle className="text-base font-semibold text-foreground">
                    No trend data yet
                  </EmptyTitle>
                  <EmptyDescription className="text-sm max-w-sm leading-relaxed">
                    Progress charts appear after 2 checked worksheets.
                  </EmptyDescription>
                </EmptyHeader>
                <EmptyContent>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleNavigateToWrite}
                    className="h-11 sm:h-9 text-xs sm:text-sm font-medium cursor-pointer"
                  >
                    View practice worksheets
                  </Button>
                </EmptyContent>
              </Empty>
            )}
          </section>

          {historyLoading ? (
            <PastWorksheetsSkeleton />
          ) : (
            allHistory !== undefined && allHistory.length > 0 && (
              <PastWorksheetsSection
                history={allHistory}
                childName={selectedChild.fullName}
                onUploadActivity={handleUploadActivity}
              />
            )
          )}
        </TabsContent>

        {/* Tab 4: Grades (Coursework Point Ledger) */}
        <TabsContent value="grades" className="flex flex-col gap-6">
          {activeTab === "grades" && selectedChildId && (
            <ParentGrades
              key={`${userId}:${selectedChildId}`}
              userId={userId}
              childId={selectedChildId}
              childName={selectedChild.fullName}
              highlightActivityId={gradeDestination ? notificationTargetData?.activityId : undefined}
              onDismissTarget={() => {
                setSelectedTab("grades");
                dismissNotificationTarget("grades");
              }}
              onInspectActivity={setInspectedGradeWork}
            />
          )}
        </TabsContent>
        </div>
      </Tabs>
    </div>
  );
}
