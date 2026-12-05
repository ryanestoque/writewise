"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ResponsiveRichOverlay,
  ResponsiveRichOverlayBody,
  ResponsiveRichOverlayContent,
  ResponsiveRichOverlayDescription,
  ResponsiveRichOverlayFooter,
  ResponsiveRichOverlayHeader,
  ResponsiveRichOverlayTitle,
} from "@/components/shared/responsive-rich-overlay";
import {
  WorksheetPhotoDropzone,
} from "@/components/shared/worksheet-upload/worksheet-photo-dropzone";
import {
  WorksheetPhotoPreviewCard,
} from "@/components/shared/worksheet-upload/worksheet-photo-preview-card";
import {
  WorksheetPhotoTips,
} from "@/components/shared/worksheet-upload/worksheet-photo-tips";
import {
  WorksheetUploadProgress,
} from "@/components/shared/worksheet-upload/worksheet-upload-progress";
import {
  WorksheetUploadStepper,
} from "@/components/shared/worksheet-upload/worksheet-upload-stepper";
import {
  useWorksheetUploadPhoto,
  type RetakeTipInfo,
} from "@/components/shared/worksheet-upload/use-worksheet-upload-photo";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import { QueryRecovery } from "@/components/shared/query-recovery";
import {
  useTakeHomeActivities,
  useChildSubmissionForActivity,
} from "@/lib/hooks/use-parent-data";
import { useUploadSubmission } from "@/lib/hooks/use-submissions";
import { useCoarsePointer } from "@/lib/hooks/use-coarse-pointer";
import {
  QualityErrorCard,
  type QualityError,
} from "@/components/submissions/quality-error-card";
import { useActivityNow } from "@/components/activities/activity-work-status";
import {
  activitySubmissionsClosed,
  formatActivityDate,
  formatActivityDueAt,
} from "@/lib/utils/activity-deadlines";
import {
  compareParentActivityUrgency,
  getParentActivityStatus,
} from "@/lib/utils/parent-activity-status";
import { ApiError } from "@/lib/utils/api-error";
import { toast } from "@/components/ui/toast";
import {
  CheckCircle2Icon,
  LightbulbIcon,
  BookOpen,
  XIcon,
  ArrowLeftIcon,
} from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";

interface ParentUploadDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  childId: string;
  childName: string;
  prefilledActivityId?: string;
}

type Step = 1 | 2 | 3 | 4 | 5;

type UploadError = QualityError;

const STEPS = [
  { step: 1, label: "Worksheet" },
  { step: 2, label: "Capture" },
  { step: 3, label: "Review" },
] as const;

const UPLOAD_STAGES = [
  {
    title: "Checking photo clarity…",
    detail: "Making sure the page is bright, flat, and easy to read.",
  },
  {
    title: "Reading handwriting lines…",
    detail: "Finding your child's writing lines and cursive strokes.",
  },
  {
    title: "Sending to teacher…",
    detail: "Almost done. Saving this worksheet for teacher review.",
  },
] as const;

export function ParentUploadDialog({
  open,
  onOpenChange,
  childId,
  childName,
  prefilledActivityId,
}: ParentUploadDialogProps) {
  const [isUploading, setIsUploading] = useState(false);

  return (
    <ResponsiveRichOverlay
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && isUploading) return;
        onOpenChange(nextOpen);
      }}
    >
      <ResponsiveRichOverlayContent
        showCloseButton={!isUploading}
        className="w-[calc(100%-1.5rem)] max-w-xl max-h-[min(92dvh,calc(100dvh-2rem))] p-0 gap-0 overflow-hidden flex flex-col shadow-warm"
      >
        {/* Only mount flow while open so closed state never polls queries or timers */}
        {open ? (
          <ParentUploadFlow
            key="open"
            onClose={() => onOpenChange(false)}
            childId={childId}
            childName={childName}
            prefilledActivityId={prefilledActivityId}
            onUploadingChange={setIsUploading}
          />
        ) : null}
      </ResponsiveRichOverlayContent>
    </ResponsiveRichOverlay>
  );
}

function ParentUploadFlow({
  onClose,
  childId,
  childName,
  prefilledActivityId,
  onUploadingChange,
}: {
  onClose: () => void;
  childId: string;
  childName: string;
  prefilledActivityId?: string;
  onUploadingChange?: (uploading: boolean) => void;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const choosePhotoButtonRef = useRef<HTMLButtonElement>(null);
  const submitButtonRef = useRef<HTMLButtonElement>(null);
  const retryButtonRef = useRef<HTMLButtonElement>(null);
  const doneButtonRef = useRef<HTMLButtonElement>(null);
  const unavailableActionRef = useRef<HTMLButtonElement>(null);
  const step1FocusButtonRef = useRef<HTMLButtonElement>(null);
  const lastFocusedStateRef = useRef<string | null>(null);
  const prevStepRef = useRef<Step>(prefilledActivityId ? 2 : 1);

  const [allowActivitySwitch, setAllowActivitySwitch] = useState(
    !prefilledActivityId
  );
  const [step, setStep] = useState<Step>(prefilledActivityId ? 2 : 1);
  const [selectedActivityId, setSelectedActivityId] = useState<string | null>(
    prefilledActivityId ?? null
  );
  const [isDragging, setIsDragging] = useState(false);
  const [showTips, setShowTips] = useState(false);
  const [isPreparingSubmit, setIsPreparingSubmit] = useState(false);
  const [uploadError, setUploadError] = useState<UploadError | null>(null);
  const [uploadStage, setUploadStage] = useState(0);

  const {
    data: assignedActivities,
    isLoading: activitiesLoading,
    isError: activitiesError,
    isFetching: activitiesFetching,
    refetch: refetchActivities,
  } = useTakeHomeActivities(childId);
  const { data: priorSubmission } = useChildSubmissionForActivity(
    childId,
    selectedActivityId ?? ""
  );
  const now = useActivityNow();
  const activities = useMemo(() => {
    if (!assignedActivities) return undefined;
    return assignedActivities
      .filter(
        (a) =>
          a.isTakeHome &&
          !activitySubmissionsClosed(
            { due_at: a.dueAt, close_after_due: a.closeAfterDue },
            now
          )
      )
      .sort((a, b) => compareParentActivityUrgency(a, b, now));
  }, [assignedActivities, now]);
  const uploadMutation = useUploadSubmission();
  const queryClient = useQueryClient();
  const isCoarsePointer = useCoarsePointer();

  const photo = useWorksheetUploadPhoto({
    fileInputRef,
    cameraInputRef,
    invalidMimeMessage:
      "Please select a JPEG or PNG photo. If you are using an iPhone/iPad, photos in HEIC format should be exported as JPEG.",
    onPhotoReady: () => {
      setUploadError(null);
      setStep(3);
    },
    onPhotoCleared: () => {
      setUploadError(null);
      if (step === 3 || step === 4) {
        setStep(2);
      }
    },
  });

  const isUploading =
    step === 4 &&
    !uploadError &&
    (isPreparingSubmit || uploadMutation.isPending);

  useEffect(() => {
    onUploadingChange?.(isUploading);
  }, [isUploading, onUploadingChange]);

  useEffect(() => {
    if (!isUploading) return;
    const t1 = window.setTimeout(() => setUploadStage(1), 1500);
    const t2 = window.setTimeout(() => setUploadStage(2), 3500);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [isUploading]);

  const selectedActivity = useMemo(() => {
    return activities?.find((a) => a.id === selectedActivityId) ?? null;
  }, [activities, selectedActivityId]);
  const hasSelectedActivity = Boolean(selectedActivity);
  const isWaitingForSelectedActivity =
    activitiesLoading &&
    Boolean(selectedActivityId) &&
    !hasSelectedActivity &&
    (step === 2 || step === 3);
  const isUnavailableSelection =
    !activitiesLoading &&
    !activitiesError &&
    Boolean(selectedActivityId) &&
    !hasSelectedActivity &&
    (step === 2 || step === 3);

  // Programmatic focus steering upon genuine step/recovery transitions
  useEffect(() => {
    const prevStep = prevStepRef.current;
    prevStepRef.current = step;

    const focusKey = isUnavailableSelection
      ? `unavailable:${activities?.length ? "switch" : "close"}`
      : isWaitingForSelectedActivity
        ? null
        : step === 1 && prevStep !== 1
          ? "step1:return"
          : step === 2 && hasSelectedActivity
            ? `step2:${isCoarsePointer ? "mobile" : "desktop"}`
            : step === 3 && hasSelectedActivity
              ? "step3"
              : step === 4 && uploadError
                ? "step4:error"
                : step === 5
                  ? "step5"
                  : null;

    if (!focusKey) {
      lastFocusedStateRef.current = null;
      return;
    }
    if (lastFocusedStateRef.current === focusKey) return;
    lastFocusedStateRef.current = focusKey;

    if (isUnavailableSelection) {
      unavailableActionRef.current?.focus();
    } else if (step === 1 && prevStep !== 1) {
      step1FocusButtonRef.current?.focus();
    } else if (step === 2 && hasSelectedActivity) {
      choosePhotoButtonRef.current?.focus();
    } else if (step === 3 && hasSelectedActivity) {
      submitButtonRef.current?.focus();
    } else if (step === 4 && uploadError) {
      retryButtonRef.current?.focus();
    } else if (step === 5) {
      doneButtonRef.current?.focus();
    }
  }, [
    step,
    uploadError,
    isCoarsePointer,
    hasSelectedActivity,
    isUnavailableSelection,
    isWaitingForSelectedActivity,
    activities?.length,
  ]);

  const handleClearFile = () => {
    photo.clearPhoto(true);
  };

  const handleRetakePhoto = (tipInfo?: RetakeTipInfo) => {
    photo.clearPhoto(false);
    setUploadError(null);
    if (tipInfo) {
      photo.setLastRetakeTip(tipInfo);
    }
    setStep(2);
    if (isCoarsePointer) {
      cameraInputRef.current?.click();
    }
  };

  const handleSubmit = async (bypassTextCheck = false) => {
    if (!photo.selectedFile || !selectedActivityId || !childId) return;
    if (!selectedActivity) {
      toast.add({
        type: "error",
        title: "This worksheet is no longer open for uploads.",
      });
      onClose();
      return;
    }

    setUploadStage(0);
    setStep(4);
    setUploadError(null);
    setIsPreparingSubmit(true);

    let fileToUpload: File | null = null;
    try {
      fileToUpload = await photo.prepareFileForSubmit();
    } catch (err) {
      console.error("Failed to prepare photo for upload:", err);
      setIsPreparingSubmit(false);
      setUploadError({
        code: "INTERNAL_ERROR",
        message: "Could not prepare photo for upload. Please try again.",
      });
      return;
    } finally {
      setIsPreparingSubmit(false);
    }

    if (!fileToUpload) return;

    uploadMutation.mutate(
      {
        image: fileToUpload,
        activityId: selectedActivityId,
        studentId: childId,
        bypassTextCheck,
      },
      {
        onSuccess: () => {
          toast.add({
            type: "success",
            title:
              "Photo received. Your teacher reviews every result before you see it.",
          });
          queryClient.invalidateQueries({
            queryKey: ["parent-child-latest-scores"],
          });
          queryClient.invalidateQueries({
            queryKey: ["parent-child-score-history"],
          });
          queryClient.invalidateQueries({
            queryKey: ["parent-child-submission"],
          });
          queryClient.invalidateQueries({
            queryKey: ["parent-take-home-activities"],
          });
          setStep(5);
        },
        onError: (err) => {
          if (
            err instanceof ApiError &&
            (err.code === "ACTIVITY_NOT_ASSIGNED" ||
              err.code === "SUBMISSIONS_CLOSED")
          ) {
            queryClient.invalidateQueries({
              queryKey: ["parent-take-home-activities", childId],
            });
            toast.add({
              type: "error",
              title:
                err.code === "SUBMISSIONS_CLOSED"
                  ? "Uploads have closed for this worksheet."
                  : "This worksheet is no longer assigned to your child.",
            });
            onClose();
            return;
          }
          console.error("Submission upload failed:", err);
          let error: UploadError;
          if (err && typeof err === "object" && "code" in err) {
            error = err as UploadError;
          } else if (err instanceof Error) {
            error = {
              code: "INTERNAL_ERROR",
              message: err.message || "Upload failed. Please try again.",
            };
          } else {
            error = {
              code: "INTERNAL_ERROR",
              message: "Upload failed. Please try again.",
            };
          }
          setUploadError(error);
        },
      }
    );
  };

  const handleRetryUpload = () => {
    void handleSubmit(false);
  };

  const isStepNavigable = (targetStep: number): boolean => {
    if (isUploading || isUnavailableSelection) return false;
    if (targetStep === 1) return allowActivitySwitch;
    if (targetStep === 2) return Boolean(selectedActivity);
    if (targetStep === 3) return Boolean(selectedActivity && photo.selectedFile);
    return false;
  };

  const handleChooseAnotherWorksheet = () => {
    photo.clearPhoto(false);
    setSelectedActivityId(null);
    setAllowActivitySwitch(true);
    setStep(1);
  };

  const activeSteps = useMemo(
    () => (!allowActivitySwitch ? STEPS.filter((s) => s.step !== 1) : STEPS),
    [allowActivitySwitch]
  );

  const canGoBackToStep1 = Boolean(
    allowActivitySwitch || (activities && activities.length > 1)
  );

  const stepAnnouncement = useMemo(() => {
    if (isUnavailableSelection) {
      return "This worksheet is no longer open for uploads.";
    }
    if (!allowActivitySwitch) {
      if (step === 2) return "Step 1 of 2: Capture or Choose Photo";
      if (step === 3) return "Step 2 of 2: Review and Confirm Submission";
    }
    switch (step) {
      case 1:
        return "Step 1 of 3: Select Practice Worksheet";
      case 2:
        return "Step 2 of 3: Capture or Choose Photo";
      case 3:
        return "Step 3 of 3: Review and Confirm Submission";
      case 4:
        return uploadError
          ? "Photo needs attention. Review the feedback before trying again."
          : "Sending and checking your worksheet photo";
      case 5:
        return "Photo sent, waiting for teacher review";
      default:
        return "";
    }
  }, [step, uploadError, allowActivitySwitch, isUnavailableSelection]);

  return (
    <>
      {/* Persistent hidden file inputs so one-tap mobile retake launches camera from Step 4 */}
      <input
        type="file"
        ref={fileInputRef}
        accept="image/jpeg,image/png"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          void photo.handleFileChange(e.target.files?.[0]);
        }}
      />
      <input
        type="file"
        ref={cameraInputRef}
        accept="image/jpeg,image/png"
        capture="environment"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          void photo.handleFileChange(e.target.files?.[0]);
        }}
      />

      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {stepAnnouncement}
      </p>

      <ResponsiveRichOverlayHeader className="shrink-0 px-4 sm:px-6 pt-4 sm:pt-5 pb-3 sm:pb-4 border-b border-border/80">
        <div className="min-w-0 pr-12 sm:pr-8">
          <ResponsiveRichOverlayTitle className="text-base sm:text-lg font-semibold text-foreground truncate">
            Send worksheet photo
          </ResponsiveRichOverlayTitle>
          <ResponsiveRichOverlayDescription className="sr-only">
            Submitting for {childName}
          </ResponsiveRichOverlayDescription>
        </div>

        <WorksheetUploadStepper
          steps={activeSteps}
          currentStep={step}
          isUploading={isUploading}
          isSuccess={step === 5}
          isStepNavigable={isStepNavigable}
          onSelectStep={(target) => setStep(target as Step)}
          renumberSequential={!allowActivitySwitch}
        />
      </ResponsiveRichOverlayHeader>

      <ResponsiveRichOverlayBody className="px-4 sm:px-6 py-4">
        {activitiesError && step !== 5 && (
          <QueryRecovery
            title="Could not load practice worksheets"
            description={
              assignedActivities
                ? "Your saved worksheets are still shown. Try again to check for assignment updates."
                : "Check your connection and try again to choose a worksheet for this photo."
            }
            onRetry={() => {
              void refetchActivities();
            }}
            isRetrying={activitiesFetching}
          />
        )}

        {isUploading ? (
          <WorksheetUploadProgress
            stages={UPLOAD_STAGES}
            activeIndex={uploadStage}
          />
        ) : isWaitingForSelectedActivity ? (
          <div
            role="status"
            aria-live="polite"
            className="flex flex-col items-center justify-center py-10 gap-3 text-center min-h-[180px]"
          >
            <Spinner className="size-6 text-primary" aria-hidden="true" />
            <p className="text-sm text-muted-foreground">
              Checking worksheet availability…
            </p>
          </div>
        ) : isUnavailableSelection ? (
          <Alert role="status" className="border-warning/35 bg-warning/10 p-4 sm:p-5 gap-3">
            <AlertTitle className="font-semibold text-foreground">
              This worksheet is no longer open for uploads
            </AlertTitle>
            <AlertDescription className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
              Its deadline may have passed, or it may no longer be assigned to{" "}
              {childName}.
              {activities && activities.length > 0
                ? " You can pick another open worksheet below."
                : " Closed worksheets remain visible on your child's progress page."}
            </AlertDescription>
            {activities && activities.length > 0 && (
              <div className="pt-1">
                <Button
                  ref={unavailableActionRef}
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleChooseAnotherWorksheet}
                  className="h-11 md:h-9 px-3 text-xs sm:text-sm font-medium cursor-pointer"
                >
                  Choose another worksheet
                </Button>
              </div>
            )}
          </Alert>
        ) : activitiesError && !assignedActivities && step !== 5 ? null : (
          <div className="flex flex-col gap-4">
            {/* Step 1 — Select Take-Home Activity */}
            {step === 1 && (
              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-heading font-semibold text-foreground">
                    Select a practice worksheet
                  </h3>
                </div>

                {activitiesLoading ? (
                  <div
                    role="status"
                    aria-live="polite"
                    className="flex items-center justify-center gap-2 py-8"
                  >
                    <Spinner
                      className="size-5 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <span className="sr-only">
                      Loading practice worksheets…
                    </span>
                  </div>
                ) : !activities || activities.length === 0 ? (
                  <Empty className="p-6 rounded-xl border border-dashed gap-2">
                    <EmptyMedia
                      variant="icon"
                      className="mb-0 bg-muted/60 text-muted-foreground"
                    >
                      <BookOpen aria-hidden="true" />
                    </EmptyMedia>
                    <EmptyHeader className="gap-1">
                      <EmptyTitle className="text-sm font-medium">
                        No practice worksheets open
                      </EmptyTitle>
                      <EmptyDescription className="text-xs">
                        There are no open practice worksheets right now. Past worksheets remain on your child&apos;s Practice tab.
                      </EmptyDescription>
                    </EmptyHeader>
                  </Empty>
                ) : (
                  <div className="grid gap-2.5">
                    {activities.map((act, index) => {
                      const isSelected = selectedActivityId === act.id;
                      const focusTarget = isSelected || (!selectedActivityId && index === 0);
                      const status = getParentActivityStatus(act, now);
                      const statusBadge =
                        status.urgency === "teacher_returned"
                          ? {
                              label: "New photo requested",
                              className: "text-primary font-semibold",
                            }
                          : status.urgency === "retake_needed"
                            ? {
                                label: "Clearer photo needed",
                                className:
                                  "text-warning-foreground font-semibold",
                              }
                            : status.urgency === "overdue"
                              ? {
                                  label: "Past due",
                                  className:
                                    "text-band-1-text font-semibold",
                                }
                              : status.urgency === "due_soon"
                                ? {
                                    label: "Due soon",
                                    className:
                                      "text-band-2-text font-semibold",
                                  }
                                : status.processing
                                  ? {
                                      label: "Checking photo…",
                                      className:
                                        "text-muted-foreground font-medium",
                                    }
                                  : status.category === "submitted" &&
                                      !status.excused
                                    ? {
                                        label: "Photo sent · Replace if needed",
                                        className: "text-primary font-medium",
                                      }
                                    : status.excused
                                      ? {
                                          label: "Excused · Optional",
                                          className:
                                            "text-muted-foreground font-medium",
                                        }
                                      : null;

                      return (
                        <Button
                          key={act.id}
                          ref={focusTarget ? step1FocusButtonRef : undefined}
                          type="button"
                          variant="outline"
                          aria-pressed={isSelected}
                          onClick={() => {
                            setSelectedActivityId(act.id);
                            setStep(2);
                          }}
                          className={cn(
                            "h-auto w-full flex-col items-stretch justify-start text-left whitespace-normal font-normal p-3.5 rounded-xl border transition-colors text-xs sm:text-sm cursor-pointer shadow-xs focus-visible:ring-primary",
                            isSelected
                              ? "border-primary bg-primary/5 hover:bg-primary/5 ring-1 ring-primary"
                              : "border-border/80 bg-card hover:border-primary/60 hover:bg-muted/30"
                          )}
                        >
                          <span className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-foreground line-clamp-2">
                              {act.title}
                            </span>
                            {isSelected && (
                              <CheckCircle2Icon
                                className="text-primary shrink-0"
                                aria-hidden="true"
                              />
                            )}
                          </span>
                          {act.targetText && (
                            <span className="mt-0.5 text-xs text-muted-foreground italic line-clamp-1">
                              &ldquo;{act.targetText}&rdquo;
                            </span>
                          )}
                          <span className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground font-sans tabular-nums">
                            {statusBadge && (
                              <>
                                <span className={statusBadge.className}>
                                  {statusBadge.label}
                                </span>
                                <span
                                  aria-hidden="true"
                                  className="text-muted-foreground/40"
                                >
                                  ·
                                </span>
                              </>
                            )}
                            <span>
                              {act.dueAt
                                ? `Due ${formatActivityDueAt(act.dueAt)}`
                                : `Assigned ${formatActivityDate(act.createdAt)}`}
                            </span>
                          </span>
                        </Button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Step 2 — Capture or Select Photo */}
            {step === 2 && (
              <>
                <ParentContextHeader
                  childName={childName}
                  activityTitle={selectedActivity?.title ?? "Practice worksheet"}
                  targetText={selectedActivity?.targetText}
                  canSwitch={Boolean(activities && activities.length > 1)}
                  onSwitch={() => {
                    setAllowActivitySwitch(true);
                    setStep(1);
                  }}
                />

                {priorSubmission?.status === "completed" && (
                  <Alert
                    role="status"
                    className="py-2.5 px-3 bg-secondary/60 border-primary/20 text-xs text-foreground"
                  >
                    <CheckCircle2Icon
                      className="text-primary"
                      aria-hidden="true"
                    />
                    <AlertDescription className="text-xs text-foreground/90">
                      <strong>New attempt:</strong> earlier photos stay saved in history.
                    </AlertDescription>
                  </Alert>
                )}

                {photo.lastRetakeTip && (
                  <Alert
                    role="status"
                    className="p-3 bg-warning/10 border-warning/25 text-foreground text-xs animate-in fade-in-50 duration-200"
                  >
                    <LightbulbIcon
                      className="text-warning-foreground"
                      aria-hidden="true"
                    />
                    <AlertTitle className="font-semibold text-foreground text-xs">
                      Tip for this retake
                      {photo.lastRetakeTip.badgeLabel
                        ? ` (${photo.lastRetakeTip.badgeLabel})`
                        : ""}
                      :
                    </AlertTitle>
                    <AlertDescription className="text-xs text-muted-foreground leading-relaxed">
                      {photo.lastRetakeTip.tip}
                    </AlertDescription>
                    <AlertAction className="top-1.5 right-1.5">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => photo.setLastRetakeTip(null)}
                        className="size-11 md:size-8 text-muted-foreground hover:text-foreground cursor-pointer touch-manipulation"
                        aria-label="Dismiss tip"
                      >
                        <XIcon aria-hidden="true" />
                      </Button>
                    </AlertAction>
                  </Alert>
                )}

                <WorksheetPhotoDropzone
                  isCoarsePointer={isCoarsePointer}
                  isDragging={isDragging}
                  onDraggingChange={setIsDragging}
                  onFileDrop={(file) => {
                    void photo.handleFileChange(file);
                  }}
                  onTakePhoto={() => cameraInputRef.current?.click()}
                  onBrowseFiles={() => fileInputRef.current?.click()}
                  primaryActionRef={choosePhotoButtonRef}
                  dropError={photo.dropError}
                  onDismissDropError={() => photo.setDropError(null)}
                />

                <WorksheetPhotoTips
                  open={showTips}
                  onOpenChange={setShowTips}
                  variant="parent"
                />
              </>
            )}

            {/* Step 3 — Review & Confirm */}
            {step === 3 && photo.selectedFile && (
              <>
                <ParentContextHeader
                  childName={childName}
                  activityTitle={selectedActivity?.title ?? "Practice worksheet"}
                  targetText={selectedActivity?.targetText}
                  canSwitch={Boolean(activities && activities.length > 1)}
                  onSwitch={() => {
                    setAllowActivitySwitch(true);
                    setStep(1);
                  }}
                />

                {priorSubmission?.status === "completed" && (
                  <Alert
                    role="status"
                    className="py-2.5 px-3 bg-secondary/60 border-primary/20 text-xs text-foreground"
                  >
                    <CheckCircle2Icon
                      className="text-primary"
                      aria-hidden="true"
                    />
                    <AlertDescription className="text-xs text-foreground/90">
                      <strong>New attempt:</strong> earlier photos stay saved in history.
                    </AlertDescription>
                  </Alert>
                )}

                <WorksheetPhotoPreviewCard
                  title="Worksheet photo ready"
                  fileSizeBytes={photo.selectedFile.size}
                  previewUrl={photo.previewUrl}
                  imageAlt={`Handwriting worksheet preview for ${childName}`}
                  zoomImageAlt={`Full-size handwriting preview for ${childName}`}
                  isPortrait={photo.isPortrait}
                  onImageLoad={(naturalPortrait) =>
                    photo.setIsPortrait(naturalPortrait)
                  }
                  rotationDegrees={photo.rotationDegrees}
                  isRotating={photo.isRotating}
                  onRotateClockwise={() => {
                    void photo.handleRotateClockwise();
                  }}
                  onRemovePhoto={handleClearFile}
                  removeLabel="Retake"
                  removeAriaLabel="Remove photo and take another"
                />
              </>
            )}

            {/* Inline error card with rich quality feedback (step 4 failure) */}
            {step === 4 && uploadError && (
              <QualityErrorCard
                variant="parent"
                error={uploadError}
                previewUrl={photo.previewUrl}
                retryRef={retryButtonRef}
                onRetake={handleRetakePhoto}
                onRetry={handleRetryUpload}
              />
            )}

            {/* Step 5 — Success State */}
            {step === 5 && (
              <Empty className="border-0 p-6 gap-4 animate-in fade-in-50 zoom-in-95 duration-200 motion-reduce:animate-none">
                <EmptyMedia
                  variant="icon"
                  className="size-14 sm:size-16 rounded-2xl bg-success/10 text-success border border-success/20 shadow-warm"
                >
                  <CheckCircle2Icon
                    className="size-8 sm:size-9"
                    aria-hidden="true"
                  />
                </EmptyMedia>

                <EmptyHeader className="max-w-sm gap-1.5">
                  <EmptyTitle className="text-base sm:text-lg font-semibold text-foreground tracking-tight font-heading">
                    Photo received, waiting for teacher review
                  </EmptyTitle>
                  <EmptyDescription className="text-sm text-muted-foreground leading-relaxed">
                    The cursive sample for{" "}
                    <strong className="text-foreground font-medium">
                      {childName}
                    </strong>{" "}
                    has been received. Your teacher reviews every result before you see it, so feedback appears here once it&apos;s released.
                  </EmptyDescription>
                </EmptyHeader>

                <EmptyContent className="pt-2 w-full max-w-xs">
                  <Button
                    ref={doneButtonRef}
                    type="button"
                    variant="default"
                    onClick={onClose}
                    className="h-11 md:h-9 text-xs sm:text-sm font-medium w-full shadow-warm-sm cursor-pointer touch-manipulation"
                  >
                    Done
                  </Button>
                </EmptyContent>
              </Empty>
            )}
          </div>
        )}
      </ResponsiveRichOverlayBody>

      {/* Step 2 Back Footer when switching worksheets is available */}
      {!isUploading &&
        !isUnavailableSelection &&
        step === 2 &&
        canGoBackToStep1 && (
          <ResponsiveRichOverlayFooter className="shrink-0 flex-row flex-wrap items-center justify-between gap-2 sm:justify-start border-t border-border bg-background sm:p-3.5 sm:px-6">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setAllowActivitySwitch(true);
                setStep(1);
              }}
              className="h-11 md:h-9 px-4 text-xs sm:text-sm font-medium cursor-pointer"
            >
              <ArrowLeftIcon data-icon="inline-start" aria-hidden="true" />
              Back
            </Button>
          </ResponsiveRichOverlayFooter>
        )}

      {/* Step 3 (Review & Confirm) Action Footer */}
      {!isUploading && !isUnavailableSelection && step === 3 && (
        <ResponsiveRichOverlayFooter className="shrink-0 flex-row flex-wrap items-center justify-between gap-2 sm:justify-between border-t border-border bg-background sm:p-3.5 sm:px-6">
          <Button
            type="button"
            variant="outline"
            onClick={() => setStep(2)}
            className="h-11 md:h-9 px-4 text-xs sm:text-sm font-medium cursor-pointer"
          >
            <ArrowLeftIcon data-icon="inline-start" aria-hidden="true" />
            Back
          </Button>

          <Button
            ref={submitButtonRef}
            type="button"
            disabled={
              isPreparingSubmit ||
              uploadMutation.isPending ||
              !selectedActivity
            }
            onClick={handleRetryUpload}
            className="h-11 md:h-9 px-4 sm:px-5 text-xs sm:text-sm font-semibold shadow-warm-sm cursor-pointer"
          >
            <CheckCircle2Icon data-icon="inline-start" aria-hidden="true" />
            <span className="min-[380px]:hidden">Send photo</span>
            <span className="hidden min-[380px]:inline">
              Send worksheet photo
            </span>
          </Button>
        </ResponsiveRichOverlayFooter>
      )}
    </>
  );
}

function ParentContextHeader({
  childName,
  activityTitle,
  targetText,
  canSwitch,
  onSwitch,
}: {
  childName: string;
  activityTitle: string;
  targetText?: string | null;
  canSwitch: boolean;
  onSwitch: () => void;
}) {
  return (
    <Card
      size="sm"
      className="py-0 shadow-none bg-muted/40 border-border/80 text-xs"
    >
      <CardContent className="p-3 flex items-center justify-between gap-3">
        <div className="min-w-0 flex flex-col gap-0.5">
          <div className="font-semibold text-foreground break-words">
            <span>{childName}</span>
            <span className="text-muted-foreground font-normal"> · </span>
            <span>{activityTitle}</span>
          </div>
          {targetText && (
            <p className="text-muted-foreground italic font-sans break-words leading-relaxed">
              &ldquo;{targetText}&rdquo;
            </p>
          )}
        </div>
        {canSwitch && (
          <Button
            type="button"
            variant="link"
            size="xs"
            onClick={onSwitch}
            className="min-h-11 md:min-h-9 h-auto px-2 -my-1 text-xs font-medium shrink-0 cursor-pointer"
          >
            Change worksheet
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
