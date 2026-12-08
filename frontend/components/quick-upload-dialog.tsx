"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ResponsiveRichOverlay,
  ResponsiveRichOverlayBody,
  ResponsiveRichOverlayContent,
  ResponsiveRichOverlayDescription,
  ResponsiveRichOverlayFooter,
  ResponsiveRichOverlayHeader,
  ResponsiveRichOverlayTitle,
} from "@/components/shared/responsive-rich-overlay";
import { QueryRecovery } from "@/components/shared/query-recovery";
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
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from "@/components/ui/alert";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { toast } from "@/components/ui/toast";
import {
  Field,
  FieldContent,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/components/ui/combobox";
import { activityAssignedTo } from "@/lib/utils/activity-work";
import { useActivities } from "@/lib/hooks/use-activities";
import { useStudents } from "@/lib/hooks/use-students";
import { useUploadSubmission } from "@/lib/hooks/use-submissions";
import { useCoarsePointer } from "@/lib/hooks/use-coarse-pointer";
import {
  QualityErrorCard,
  type QualityError,
} from "@/components/submissions/quality-error-card";
import {
  CameraIcon,
  CheckCircle2Icon,
  LightbulbIcon,
  ArrowRightIcon,
  ArrowLeftIcon,
  XIcon,
  AlertCircleIcon,
  Plus,
} from "lucide-react";

interface QuickUploadDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Pre-fill activity when opened from an activity detail page */
  prefilledActivityId?: string;
  /** Pre-fill student when opened from a context that knows the student */
  prefilledStudentId?: string;
}

type Step = 1 | 2 | 3 | 4 | 5;

type UploadError = QualityError;

/** Combobox choice representation */
interface Choice {
  value: string;
  label: string;
  sublabel?: string;
}

const PROCESSING_STAGES = [
  {
    title: "Checking image quality…",
    detail: "Verifying focus, lighting, and alignment.",
  },
  {
    title: "Analyzing handwriting…",
    detail: "Evaluating letter formation, spacing, and slant.",
  },
  {
    title: "Calculating scores…",
    detail: "Finalizing criteria breakdown.",
  },
] as const;

const STEPS = [
  { step: 1, label: "Details" },
  { step: 2, label: "Capture" },
  { step: 3, label: "Review" },
] as const;

export function QuickUploadDialog({
  open,
  onOpenChange,
  prefilledActivityId,
  prefilledStudentId,
}: QuickUploadDialogProps) {
  const [isUploading, setIsUploading] = useState(false);

  return (
    <ResponsiveRichOverlay
      open={open}
      onOpenChange={(nextOpen) => {
        // Prevent closing via backdrop/escape while upload mutation is in-flight
        if (!nextOpen && isUploading) {
          return;
        }
        onOpenChange(nextOpen);
      }}
    >
      <ResponsiveRichOverlayContent
        showCloseButton={!isUploading}
        className="w-[calc(100%-1.5rem)] max-w-xl max-h-[min(92dvh,calc(100dvh-2rem))] p-0 gap-0 overflow-hidden flex flex-col shadow-warm"
      >
        {/* Only mount UploadFlow while open so closed routes do not fire background queries */}
        {open ? (
          <UploadFlow
            key="open"
            onClose={() => onOpenChange(false)}
            prefilledActivityId={prefilledActivityId}
            prefilledStudentId={prefilledStudentId}
            onUploadingChange={setIsUploading}
          />
        ) : null}
      </ResponsiveRichOverlayContent>
    </ResponsiveRichOverlay>
  );
}

function UploadFlow({
  onClose,
  prefilledActivityId: requestedActivityId,
  prefilledStudentId: requestedStudentId,
  onUploadingChange,
}: {
  onClose: () => void;
  prefilledActivityId?: string;
  prefilledStudentId?: string;
  onUploadingChange?: (uploading: boolean) => void;
}) {
  const activityInputId = useId();
  const studentInputId = useId();
  const cameraSelectId = useId();

  const activityInputRef = useRef<HTMLInputElement>(null);
  const studentInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const step1NextButtonRef = useRef<HTMLButtonElement>(null);
  const primaryCaptureButtonRef = useRef<HTMLButtonElement>(null);
  const submitButtonRef = useRef<HTMLButtonElement>(null);
  const retryButtonRef = useRef<HTMLButtonElement>(null);
  const uploadNextButtonRef = useRef<HTMLButtonElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const prevStepRef = useRef<Step>(1);

  const [step, setStep] = useState<Step>(1);
  const [showTips, setShowTips] = useState(false);
  const [activityChoice, setActivityChoice] = useState<Choice | null>(null);
  const [studentChoice, setStudentChoice] = useState<Choice | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isPreparingSubmit, setIsPreparingSubmit] = useState(false);
  const [uploadError, setUploadError] = useState<UploadError | null>(null);
  const router = useRouter();
  const [uploadedCount, setUploadedCount] = useState(0);
  const [submittedPairs, setSubmittedPairs] = useState<Set<string>>(new Set());
  const [lastSubmittedStudent, setLastSubmittedStudent] = useState<string | null>(
    null
  );
  const [lastSubmittedActivityTitle, setLastSubmittedActivityTitle] = useState<
    string | null
  >(null);
  const [lastSubmittedTargetText, setLastSubmittedTargetText] = useState<
    string | null
  >(null);
  const [lastSubmittedSubmissionId, setLastSubmittedSubmissionId] = useState<
    string | null
  >(null);
  const [lastSubmittedActivityId, setLastSubmittedActivityId] = useState<
    string | null
  >(null);
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>("");

  const {
    data: activities,
    isPending: activitiesLoading,
    isError: activitiesError,
    isFetching: activitiesFetching,
    refetch: refetchActivities,
  } = useActivities();
  const {
    data: students,
    isPending: studentsLoading,
    isError: studentsError,
    isFetching: studentsFetching,
    refetch: refetchStudents,
  } = useStudents();

  const prefilledActivityId = activities?.some(
    (a) => a.id === requestedActivityId
  )
    ? requestedActivityId
    : undefined;
  const chosenActivity = activities?.find(
    (a) => a.id === (prefilledActivityId ?? activityChoice?.value)
  );
  const prefilledStudentId = students?.some(
    (s) =>
      s.id === requestedStudentId &&
      !!chosenActivity &&
      activityAssignedTo(chosenActivity, s)
  )
    ? requestedStudentId
    : undefined;
  const invalidPrefill =
    !!activities &&
    !!students &&
    ((!!requestedActivityId && !prefilledActivityId) ||
      (!!requestedStudentId && !prefilledStudentId));
  const uploadMutation = useUploadSubmission();
  const isCoarsePointer = useCoarsePointer();

  const handleStopDesktopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setIsCameraActive(false);
  };

  const photo = useWorksheetUploadPhoto({
    fileInputRef,
    cameraInputRef,
    invalidMimeMessage:
      "Please select a JPEG or PNG photo. If you are using an iPhone/iPad, photos in HEIC format should be exported as JPEG.",
    onPhotoReady: () => {
      handleStopDesktopCamera();
      setUploadError(null);
      setStep(3);
    },
    onPhotoCleared: () => {
      handleStopDesktopCamera();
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
  const [processingStageIndex, setProcessingStageIndex] = useState(0);

  // Propagate uploading state to parent dialog to control close guards
  useEffect(() => {
    onUploadingChange?.(isUploading);
  }, [isUploading, onUploadingChange]);

  // Calibrated staged progress sequence while uploading (DESIGN.md §7.2)
  useEffect(() => {
    if (!isUploading) return;
    const interval = setInterval(() => {
      setProcessingStageIndex((prev) =>
        prev < PROCESSING_STAGES.length - 1 ? prev + 1 : prev
      );
    }, 2000);
    return () => {
      clearInterval(interval);
      setProcessingStageIndex(0);
    };
  }, [isUploading]);

  const isLiveCamera = step === 2 && isCameraActive;

  useEffect(() => {
    if (isLiveCamera && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
      videoRef.current.play().catch(() => {});
    }
  }, [isLiveCamera]);

  useEffect(() => {
    if (step !== 2 && streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
  }, [step]);

  // Programmatic focus steering upon step transitions (WCAG 2.4.3)
  useEffect(() => {
    const prevStep = prevStepRef.current;
    prevStepRef.current = step;

    if (step === 1 && prevStep !== 1) {
      if (!prefilledActivityId) {
        activityInputRef.current?.focus();
      } else if (!prefilledStudentId) {
        studentInputRef.current?.focus();
      } else {
        step1NextButtonRef.current?.focus();
      }
    } else if (step === 2) {
      primaryCaptureButtonRef.current?.focus();
    } else if (step === 3) {
      submitButtonRef.current?.focus();
    } else if (step === 4 && uploadError) {
      retryButtonRef.current?.focus();
    } else if (step === 5) {
      uploadNextButtonRef.current?.focus();
    }
  }, [step, uploadError, prefilledActivityId, prefilledStudentId]);

  // Cleanup camera tracks on unmount
  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
    };
  }, []);

  const activityChoices: Choice[] = useMemo(() => {
    return (
      activities?.map((a) => ({
        value: a.id,
        label: a.title,
      })) ?? []
    );
  }, [activities]);

  const studentChoices: Choice[] = useMemo(() => {
    if (!students || !chosenActivity) return [];
    return students
      .filter((s) => activityAssignedTo(chosenActivity, s))
      .map((s) => ({
        value: s.id,
        label: s.full_name,
        sublabel: s.section,
      }));
  }, [students, chosenActivity]);

  const selectedActivity = useMemo(() => {
    if (prefilledActivityId) {
      return activities?.find((a) => a.id === prefilledActivityId) ?? null;
    }
    return activities?.find((a) => a.id === activityChoice?.value) ?? null;
  }, [activities, activityChoice, prefilledActivityId]);

  const selectedStudent = useMemo(() => {
    if (prefilledStudentId) {
      return (
        students?.find(
          (s) =>
            s.id === prefilledStudentId &&
            !!selectedActivity &&
            activityAssignedTo(selectedActivity, s)
        ) ?? null
      );
    }
    return (
      students?.find(
        (s) =>
          s.id === studentChoice?.value &&
          !!selectedActivity &&
          activityAssignedTo(selectedActivity, s)
      ) ?? null
    );
  }, [students, studentChoice, prefilledStudentId, selectedActivity]);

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

  const handleNextUpload = () => {
    photo.clearPhoto(false);
    setUploadError(null);
    photo.setLastRetakeTip(null);
    if (!prefilledStudentId) {
      setStudentChoice(null);
    }
    setStep(prefilledStudentId ? 2 : 1);
  };

  // Clipboard paste support on Step 2 (e.g. Snipping Tool or copied images)
  const { handleFileChange } = photo;
  useEffect(() => {
    if (step !== 2) return;

    const handlePaste = (e: ClipboardEvent) => {
      const activeEl = document.activeElement;
      if (
        activeEl &&
        (activeEl.tagName === "INPUT" ||
          activeEl.tagName === "TEXTAREA" ||
          activeEl.getAttribute("contenteditable") === "true")
      ) {
        return;
      }

      const items = e.clipboardData?.items;
      if (!items) return;

      for (let i = 0; i < items.length; i++) {
        if (items[i].type.startsWith("image/")) {
          const file = items[i].getAsFile();
          if (file) {
            e.preventDefault();
            toast.add({ type: "info", title: "Image pasted from clipboard." });
            void handleFileChange(file);
            break;
          }
        }
      }
    };

    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
  }, [step, handleFileChange]);

  // Start live webcam / document camera stream on desktop
  const handleStartDesktopCamera = async (deviceId?: string) => {
    if (!navigator?.mediaDevices?.getUserMedia) {
      toast.add({
        type: "error",
        title: "Camera access is not supported by your browser.",
      });
      return;
    }

    try {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }

      const activeDevId = deviceId || selectedDeviceId;
      const constraints: MediaStreamConstraints = {
        video: activeDevId
          ? {
              deviceId: { exact: activeDevId },
              width: { ideal: 1920 },
              height: { ideal: 1080 },
            }
          : {
              facingMode: "environment",
              width: { ideal: 1920 },
              height: { ideal: 1080 },
            },
        audio: false,
      };

      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      streamRef.current = stream;
      setIsCameraActive(true);

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }

      const devices = await navigator.mediaDevices.enumerateDevices();
      const videoDevs = devices.filter((d) => d.kind === "videoinput");
      setVideoDevices(videoDevs);
      if (!activeDevId && videoDevs.length > 0) {
        setSelectedDeviceId(videoDevs[0].deviceId);
      }
    } catch {
      toast.add({
        type: "error",
        title:
          "Camera access denied or unavailable. Please check browser permissions.",
      });
      handleStopDesktopCamera();
    }
  };

  const handleSwitchCamera = (deviceId: string) => {
    setSelectedDeviceId(deviceId);
    void handleStartDesktopCamera(deviceId);
  };

  const handleCaptureFrame = () => {
    const video = videoRef.current;
    if (!video) return;

    try {
      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth || 1920;
      canvas.height = video.videoHeight || 1080;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        toast.add({
          type: "error",
          title: "Could not capture frame from camera.",
        });
        return;
      }
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            toast.add({
              type: "error",
              title: "Failed to generate photo from camera frame.",
            });
            return;
          }
          const file = new File(
            [blob],
            `worksheet_camera_${Date.now()}.jpg`,
            { type: "image/jpeg" }
          );
          handleStopDesktopCamera();
          void photo.handleFileChange(file);
        },
        "image/jpeg",
        0.92
      );
    } catch {
      toast.add({
        type: "error",
        title: "Failed to capture image. Please try again.",
      });
    }
  };

  const handleSubmit = async (bypassTextCheck = false) => {
    const activityId = prefilledActivityId ?? activityChoice?.value;
    const studentId = prefilledStudentId ?? studentChoice?.value;
    if (
      !photo.selectedFile ||
      !activityId ||
      !studentId ||
      !selectedActivity ||
      !selectedStudent
    ) {
      return;
    }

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
        activityId,
        studentId,
        bypassTextCheck,
      },
      {
        onSuccess: (data: unknown) => {
          const res = data as { submission_id?: string; id?: string };
          const subId = res?.submission_id || res?.id || null;
          if (subId) {
            setLastSubmittedSubmissionId(subId);
          }
          setLastSubmittedActivityId(activityId);
          setUploadedCount((prev) => prev + 1);
          setSubmittedPairs((prev) =>
            new Set(prev).add(`${activityId}:${studentId}`)
          );
          setLastSubmittedStudent(selectedStudent?.full_name ?? "Student");
          setLastSubmittedActivityTitle(selectedActivity?.title ?? "Activity");
          setLastSubmittedTargetText(selectedActivity?.target_text ?? null);
          toast.add({
            type: "success",
            title: "Submission uploaded successfully.",
          });
          setStep(5);
        },
        onError: (err) => {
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

  const handleProceedAnyway = () => {
    void handleSubmit(true);
  };

  const handleViewDiagnostic = () => {
    const actId =
      prefilledActivityId ?? activityChoice?.value ?? lastSubmittedActivityId;
    if (lastSubmittedSubmissionId && actId) {
      onClose();
      router.push(
        `/activities/${actId}/submissions/${lastSubmittedSubmissionId}`
      );
    } else {
      onClose();
    }
  };

  const canProceed = Boolean(selectedActivity && selectedStudent);

  const isDuplicateSubmission = useMemo(() => {
    const activeActivityId = prefilledActivityId ?? activityChoice?.value;
    const activeStudentId = prefilledStudentId ?? studentChoice?.value;
    if (!activeActivityId || !activeStudentId) return false;
    return submittedPairs.has(`${activeActivityId}:${activeStudentId}`);
  }, [
    prefilledActivityId,
    activityChoice,
    prefilledStudentId,
    studentChoice,
    submittedPairs,
  ]);

  const isStepNavigable = (targetStep: number): boolean => {
    if (isUploading) return false;
    if (targetStep === 1) return true;
    if (targetStep === 2) return canProceed;
    if (targetStep === 3) return canProceed && Boolean(photo.selectedFile);
    return false;
  };

  const stepAnnouncement = useMemo(() => {
    switch (step) {
      case 1:
        return "Step 1 of 3: Select Activity and Student";
      case 2:
        return "Step 2 of 3: Capture Worksheet Photo";
      case 3:
        return "Step 3 of 3: Review and Confirm Submission";
      case 4:
        return uploadError
          ? "Upload needs attention. Review the feedback before trying again."
          : "Step 4: Uploading worksheet submission";
      case 5:
        return "Step 5: Worksheet submitted successfully";
    }
  }, [step, uploadError]);

  const hasLoadError = activitiesError || studentsError;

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

      <ResponsiveRichOverlayHeader className="shrink-0 px-4 sm:px-6 pt-4 sm:pt-5 pb-3 sm:pb-3.5 border-b border-border">
        <div className="min-w-0 pr-12 sm:pr-8">
          <ResponsiveRichOverlayTitle className="text-base sm:text-lg font-semibold text-foreground">
            Upload Student Worksheet
          </ResponsiveRichOverlayTitle>
          <ResponsiveRichOverlayDescription className="sr-only">
            Upload student cursive worksheets for automated assessment and feedback.
          </ResponsiveRichOverlayDescription>
        </div>

        <WorksheetUploadStepper
          steps={STEPS}
          currentStep={step}
          isUploading={isUploading}
          isSuccess={step === 5}
          isStepNavigable={isStepNavigable}
          onSelectStep={(target) => setStep(target as Step)}
        />
      </ResponsiveRichOverlayHeader>

      <ResponsiveRichOverlayBody className="px-4 sm:px-6 py-4">
        {isUploading ? (
          <WorksheetUploadProgress
            stages={PROCESSING_STAGES}
            activeIndex={processingStageIndex}
            showStageDots
          />
        ) : (
          <div className="flex flex-col gap-4">
            {hasLoadError && step === 1 && (
              <QueryRecovery
                title="Could not load activities or students"
                description="Check your connection and try again to select an activity and student."
                onRetry={() => {
                  if (activitiesError) void refetchActivities();
                  if (studentsError) void refetchStudents();
                }}
                isRetrying={activitiesFetching || studentsFetching}
              />
            )}

            {/* Step 1 — Select student & activity */}
            {step === 1 && (
              <>
                {invalidPrefill && !canProceed && (
                  <Alert role="status">
                    <AlertCircleIcon aria-hidden="true" />
                    <AlertTitle>Selection unavailable</AlertTitle>
                    <AlertDescription>
                      The previous selection is no longer available. Choose an assigned student below, or edit the activity&apos;s assignments first.
                    </AlertDescription>
                  </Alert>
                )}

                <FieldGroup>
                  <Field className="gap-1.5">
                    <FieldLabel
                      htmlFor={activityInputId}
                      className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center justify-between"
                    >
                      <span>
                        Activity{" "}
                        <span className="text-destructive" aria-hidden="true">
                          *
                        </span>
                      </span>
                      {uploadedCount > 0 &&
                        !prefilledActivityId &&
                        activityChoice && (
                          <span className="text-xs font-normal text-primary flex items-center gap-1 normal-case tracking-normal">
                            <CheckCircle2Icon
                              className="size-3"
                              aria-hidden="true"
                            />
                            Retained from batch
                          </span>
                        )}
                    </FieldLabel>
                    <FieldContent>
                      {prefilledActivityId ? (
                        <InputGroup className="h-11 md:h-9 rounded-lg sm:rounded-xl">
                          <InputGroupInput
                            id={activityInputId}
                            readOnly
                            value={selectedActivity?.title ?? "Loading activity…"}
                            aria-describedby={`${activityInputId}-locked`}
                            className="font-medium"
                          />
                          <InputGroupAddon align="inline-end">
                            <Badge
                              id={`${activityInputId}-locked`}
                              variant="secondary"
                            >
                              Locked
                            </Badge>
                          </InputGroupAddon>
                        </InputGroup>
                      ) : (
                        <Combobox
                          items={activityChoices}
                          value={activityChoice}
                          onValueChange={(choice) => {
                            setActivityChoice(choice);
                            setStudentChoice(null);
                          }}
                          itemToStringLabel={(c: Choice | null) =>
                            c?.label ?? ""
                          }
                          itemToStringValue={(c: Choice | null) =>
                            c?.value ?? ""
                          }
                          isItemEqualToValue={(a: Choice, b: Choice) =>
                            a?.value === b?.value
                          }
                        >
                          <ComboboxInput
                            ref={activityInputRef}
                            id={activityInputId}
                            aria-required="true"
                            showClear={Boolean(activityChoice)}
                            placeholder="Search activities..."
                            className="h-11 md:h-9 text-base md:text-sm rounded-lg sm:rounded-xl"
                          />
                          <ComboboxContent>
                            <ComboboxList>
                              <ComboboxEmpty>
                                {activitiesLoading
                                  ? "Loading activities…"
                                  : activitiesError
                                    ? "Activities could not be loaded."
                                    : activityChoices.length === 0
                                      ? "Create an activity before uploading a worksheet."
                                      : "No matching activities. Try another search."}
                              </ComboboxEmpty>
                              {activityChoices.map((choice) => (
                                <ComboboxItem
                                  key={choice.value}
                                  value={choice}
                                  className="py-2.5 px-3"
                                >
                                  <span className="truncate">
                                    {choice.label}
                                  </span>
                                </ComboboxItem>
                              ))}
                            </ComboboxList>
                          </ComboboxContent>
                        </Combobox>
                      )}
                    </FieldContent>
                  </Field>

                  <Field className="gap-1.5">
                    <FieldLabel
                      htmlFor={studentInputId}
                      className="text-xs font-semibold uppercase tracking-wider text-muted-foreground"
                    >
                      Student{" "}
                      <span className="text-destructive" aria-hidden="true">
                        *
                      </span>
                    </FieldLabel>
                    <FieldContent>
                      {prefilledStudentId ? (
                        <InputGroup className="h-11 md:h-9 rounded-lg sm:rounded-xl">
                          <InputGroupInput
                            id={studentInputId}
                            readOnly
                            value={
                              selectedStudent?.full_name ?? "Loading student…"
                            }
                            aria-describedby={`${studentInputId}-locked`}
                            className="font-medium"
                          />
                          <InputGroupAddon align="inline-end">
                            <Badge
                              id={`${studentInputId}-locked`}
                              variant="secondary"
                            >
                              Locked
                            </Badge>
                          </InputGroupAddon>
                        </InputGroup>
                      ) : (
                        <Combobox
                          items={studentChoices}
                          value={studentChoice}
                          onValueChange={setStudentChoice}
                          itemToStringLabel={(c: Choice | null) =>
                            c?.label ?? ""
                          }
                          itemToStringValue={(c: Choice | null) =>
                            c?.value ?? ""
                          }
                          isItemEqualToValue={(a: Choice, b: Choice) =>
                            a?.value === b?.value
                          }
                        >
                          <ComboboxInput
                            ref={studentInputRef}
                            id={studentInputId}
                            aria-required="true"
                            showClear={Boolean(studentChoice)}
                            placeholder="Search students..."
                            className="h-11 md:h-9 text-base md:text-sm rounded-lg sm:rounded-xl"
                          />
                          <ComboboxContent>
                            <ComboboxList>
                              <ComboboxEmpty>
                                {studentsLoading
                                  ? "Loading students…"
                                  : studentsError
                                    ? "Students could not be loaded."
                                    : !selectedActivity
                                      ? "Choose an activity first."
                                      : !students?.length
                                        ? "Add students to your class roster first."
                                        : studentChoices.length === 0
                                          ? "No students are assigned to this activity."
                                          : "No matching students. Try another search."}
                              </ComboboxEmpty>
                              {studentChoices.map((choice) => (
                                <ComboboxItem
                                  key={choice.value}
                                  value={choice}
                                  className="py-2.5 px-3"
                                >
                                  <span className="truncate">
                                    {choice.label}
                                  </span>
                                  {choice.sublabel && (
                                    <span className="text-xs text-muted-foreground ml-auto shrink-0 font-medium">
                                      {choice.sublabel}
                                    </span>
                                  )}
                                </ComboboxItem>
                              ))}
                            </ComboboxList>
                          </ComboboxContent>
                        </Combobox>
                      )}
                    </FieldContent>
                  </Field>
                </FieldGroup>

                {!activitiesLoading &&
                  !studentsLoading &&
                  !activitiesError &&
                  !studentsError &&
                  (activityChoices.length === 0 ||
                    !students?.length ||
                    (selectedActivity && studentChoices.length === 0)) && (
                    <Alert role="status">
                      <AlertCircleIcon aria-hidden="true" />
                      <AlertTitle>Setup needed before uploading</AlertTitle>
                      <AlertDescription className="flex flex-col items-start gap-2">
                        <p>
                          {!students?.length
                            ? "Add students to your class roster before uploading a worksheet."
                            : activityChoices.length === 0
                              ? "Create an activity and assign students before uploading a worksheet."
                              : "Assign students to this activity before uploading a worksheet."}
                        </p>
                        <Button
                          type="button"
                          variant="outline"
                          className="min-h-11 md:min-h-9"
                          onClick={() => {
                            onClose();
                            router.push(
                              !students?.length
                                ? "/roster"
                                : activityChoices.length === 0
                                  ? "/activities"
                                  : `/activities/${selectedActivity!.id}`
                            );
                          }}
                        >
                          {!students?.length
                            ? "Go to Class Roster"
                            : activityChoices.length === 0
                              ? "Go to Activities"
                              : "Manage activity assignments"}
                        </Button>
                      </AlertDescription>
                    </Alert>
                  )}

                {isDuplicateSubmission && (
                  <Alert
                    role="status"
                    className="border-warning/35 bg-warning/10 text-foreground animate-in fade-in duration-150 motion-reduce:animate-none"
                  >
                    <AlertCircleIcon
                      className="text-warning-foreground"
                      aria-hidden="true"
                    />
                    <AlertTitle className="text-xs sm:text-sm font-semibold">
                      Worksheet already uploaded this session
                    </AlertTitle>
                    <AlertDescription className="text-xs leading-relaxed text-muted-foreground">
                      A submission for{" "}
                      <strong className="font-medium text-foreground">
                        {selectedStudent?.full_name ?? "this student"}
                      </strong>{" "}
                      was already recorded for this activity. Submitting again will add another submission attempt.
                    </AlertDescription>
                  </Alert>
                )}
              </>
            )}

            {/* Step 2 — Capture photo */}
            {step === 2 && (
              <>
                <TeacherContextHeader
                  studentName={selectedStudent?.full_name ?? "Student"}
                  studentSection={selectedStudent?.section}
                  activityTitle={selectedActivity?.title ?? "Activity"}
                  targetText={selectedActivity?.target_text}
                />

                {photo.lastRetakeTip && (
                  <Alert
                    role="status"
                    className="border-warning/30 bg-warning/10 text-foreground text-xs animate-in fade-in-50 duration-200 motion-reduce:animate-none"
                  >
                    <LightbulbIcon
                      className="text-warning-foreground"
                      aria-hidden="true"
                    />
                    <AlertTitle className="text-xs font-semibold">
                      Tip for this retake
                      {photo.lastRetakeTip.badgeLabel
                        ? ` (${photo.lastRetakeTip.badgeLabel})`
                        : ""}
                    </AlertTitle>
                    <AlertDescription className="text-xs leading-relaxed text-muted-foreground">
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

                {isLiveCamera ? (
                  <div className="relative rounded-2xl border border-border bg-neutral-950 overflow-hidden flex flex-col items-center justify-center p-3 shadow-warm animate-in fade-in duration-200 motion-reduce:animate-none">
                    <div className="relative w-full aspect-4/3 max-h-[340px] rounded-xl overflow-hidden bg-black flex items-center justify-center">
                      <video
                        ref={videoRef}
                        autoPlay
                        playsInline
                        muted
                        className="size-full object-contain"
                      />
                      <div
                        className="absolute inset-x-8 top-1/2 -translate-y-1/2 flex flex-col justify-between h-20 opacity-40 pointer-events-none select-none"
                        aria-hidden="true"
                      >
                        <div className="w-full h-px bg-white/60" />
                        <div className="w-full border-b border-dashed border-white/70" />
                        <div className="w-full h-0.5 bg-white/90" />
                      </div>
                      <div
                        className="absolute top-3 left-3 size-4 pointer-events-none"
                        aria-hidden="true"
                      >
                        <span className="absolute top-0 left-0 w-full h-0.5 bg-white/80 rounded-full" />
                        <span className="absolute top-0 left-0 h-full w-0.5 bg-white/80 rounded-full" />
                      </div>
                      <div
                        className="absolute top-3 right-3 size-4 pointer-events-none"
                        aria-hidden="true"
                      >
                        <span className="absolute top-0 right-0 w-full h-0.5 bg-white/80 rounded-full" />
                        <span className="absolute top-0 right-0 h-full w-0.5 bg-white/80 rounded-full" />
                      </div>
                      <div
                        className="absolute bottom-3 left-3 size-4 pointer-events-none"
                        aria-hidden="true"
                      >
                        <span className="absolute bottom-0 left-0 w-full h-0.5 bg-white/80 rounded-full" />
                        <span className="absolute bottom-0 left-0 h-full w-0.5 bg-white/80 rounded-full" />
                      </div>
                      <div
                        className="absolute bottom-3 right-3 size-4 pointer-events-none"
                        aria-hidden="true"
                      >
                        <span className="absolute bottom-0 right-0 w-full h-0.5 bg-white/80 rounded-full" />
                        <span className="absolute bottom-0 right-0 h-full w-0.5 bg-white/80 rounded-full" />
                      </div>
                    </div>

                    <div className="flex items-center justify-between w-full pt-3 px-1 gap-2 flex-wrap">
                      {videoDevices.length > 1 ? (
                        <Field className="w-auto min-w-0">
                          <FieldLabel htmlFor={cameraSelectId} className="sr-only">
                            Camera
                          </FieldLabel>
                          <NativeSelect
                            id={cameraSelectId}
                            size="sm"
                            value={selectedDeviceId}
                            onChange={(e) => handleSwitchCamera(e.target.value)}
                            className="max-w-[170px] bg-neutral-900 text-white border-white/25"
                          >
                            {videoDevices.map((dev, idx) => (
                              <NativeSelectOption
                                key={dev.deviceId || idx}
                                value={dev.deviceId}
                              >
                                {dev.label || `Camera ${idx + 1}`}
                              </NativeSelectOption>
                            ))}
                          </NativeSelect>
                        </Field>
                      ) : (
                        <span className="text-xs text-white/90 flex items-center gap-1.5 pl-1 font-medium">
                          <span
                            className="size-2 rounded-full bg-brand-400"
                            aria-hidden="true"
                          />
                          Live Viewfinder
                        </span>
                      )}

                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-10 md:h-8 text-xs bg-neutral-900 text-white border-white/25 hover:bg-neutral-800 hover:text-white cursor-pointer"
                          onClick={handleStopDesktopCamera}
                        >
                          Cancel
                        </Button>
                        <Button
                          type="button"
                          variant="default"
                          size="sm"
                          className="h-10 md:h-8 text-xs font-semibold shadow-warm cursor-pointer"
                          onClick={handleCaptureFrame}
                        >
                          <CameraIcon
                            data-icon="inline-start"
                            aria-hidden="true"
                          />
                          Capture Photo
                        </Button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <WorksheetPhotoDropzone
                    isCoarsePointer={isCoarsePointer}
                    isDragging={isDragging}
                    onDraggingChange={setIsDragging}
                    onFileDrop={(file) => {
                      void photo.handleFileChange(file);
                    }}
                    onTakePhoto={() => cameraInputRef.current?.click()}
                    onBrowseFiles={() => fileInputRef.current?.click()}
                    onStartCamera={() => {
                      void handleStartDesktopCamera();
                    }}
                    primaryActionRef={primaryCaptureButtonRef}
                    dropError={photo.dropError}
                    onDismissDropError={() => photo.setDropError(null)}
                    showPasteHint
                  />
                )}

                <WorksheetPhotoTips
                  open={showTips}
                  onOpenChange={setShowTips}
                  variant="teacher"
                />
              </>
            )}

            {/* Step 3 — Preview + confirm */}
            {step === 3 && photo.selectedFile && (
              <>
                <TeacherContextHeader
                  studentName={selectedStudent?.full_name ?? "Student"}
                  studentSection={selectedStudent?.section}
                  activityTitle={selectedActivity?.title ?? "Activity"}
                  targetText={selectedActivity?.target_text}
                />

                {isDuplicateSubmission && (
                  <Alert
                    role="status"
                    className="border-warning/35 bg-warning/10 text-foreground animate-in fade-in duration-150 motion-reduce:animate-none"
                  >
                    <AlertCircleIcon
                      className="text-warning-foreground"
                      aria-hidden="true"
                    />
                    <AlertTitle className="text-xs sm:text-sm font-semibold">
                      Worksheet already uploaded this session
                    </AlertTitle>
                    <AlertDescription className="text-xs leading-relaxed text-muted-foreground">
                      A submission for{" "}
                      <strong className="font-medium text-foreground">
                        {selectedStudent?.full_name ?? "this student"}
                      </strong>{" "}
                      was already uploaded for this activity. Submitting again will add another submission attempt.
                    </AlertDescription>
                  </Alert>
                )}

                <WorksheetPhotoPreviewCard
                  title={photo.selectedFile.name}
                  fileSizeBytes={photo.selectedFile.size}
                  previewUrl={photo.previewUrl}
                  imageAlt={
                    selectedStudent
                      ? `Handwriting worksheet preview for ${selectedStudent.full_name}`
                      : "Handwriting worksheet preview"
                  }
                  zoomImageAlt={
                    selectedStudent
                      ? `Full-size handwriting preview for ${selectedStudent.full_name}`
                      : "Full-size handwriting preview"
                  }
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
                  removeLabel="Remove"
                  removeAriaLabel="Remove selected image and select another"
                />
              </>
            )}

            {/* Inline error card with rich quality feedback (step 4 failure) */}
            {step === 4 && uploadError && (
              <QualityErrorCard
                error={uploadError}
                previewUrl={photo.previewUrl}
                retryRef={retryButtonRef}
                onRetake={handleRetakePhoto}
                onRetry={handleRetryUpload}
                onProceedAnyway={handleProceedAnyway}
              />
            )}

            {/* Step 5 — Success & Continuous Class Upload Flow */}
            {step === 5 && (
              <div className="flex flex-col items-center justify-center py-6 text-center gap-4 animate-in fade-in-50 zoom-in-95 duration-200 motion-reduce:animate-none">
                <div className="flex size-14 sm:size-16 items-center justify-center rounded-2xl bg-success/10 text-success border border-success/20 shadow-warm">
                  <CheckCircle2Icon
                    className="size-8 sm:size-9"
                    aria-hidden="true"
                  />
                </div>

                <div className="flex flex-col gap-1.5 max-w-sm">
                  <h3 className="text-base sm:text-lg font-semibold text-foreground tracking-tight">
                    Worksheet submitted
                  </h3>
                  <p className="text-sm text-muted-foreground leading-relaxed">
                    <strong className="text-foreground font-medium">
                      {lastSubmittedStudent ?? "Student"}
                    </strong>
                    &apos;s worksheet for{" "}
                    <strong className="text-foreground font-medium">
                      {lastSubmittedActivityTitle ?? "Activity"}
                    </strong>{" "}
                    {lastSubmittedTargetText ? (
                      <>
                        (&ldquo;{lastSubmittedTargetText}&rdquo;){" "}
                      </>
                    ) : null}
                    will have diagnostic feedback ready shortly.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <Badge
                    variant="outline"
                    className="text-xs font-semibold font-sans tabular-nums px-2.5 py-0.5 bg-success/10 text-success border-success/30"
                  >
                    {uploadedCount}{" "}
                    {uploadedCount === 1 ? "worksheet" : "worksheets"} uploaded
                    this session
                  </Badge>
                </div>

                <div className="flex flex-col sm:flex-row items-center gap-2.5 w-full max-w-xs sm:max-w-sm pt-2">
                  <Button
                    type="button"
                    variant="default"
                    onClick={handleViewDiagnostic}
                    className="h-11 md:h-9 text-xs sm:text-sm font-semibold w-full shadow-warm cursor-pointer"
                  >
                    <ArrowRightIcon
                      data-icon="inline-start"
                      aria-hidden="true"
                    />
                    View Diagnostic Results
                  </Button>
                  <Button
                    ref={uploadNextButtonRef}
                    type="button"
                    variant="outline"
                    onClick={handleNextUpload}
                    className="h-11 md:h-9 text-xs sm:text-sm font-medium w-full cursor-pointer"
                  >
                    <Plus
                      data-icon="inline-start"
                      className="text-muted-foreground"
                      aria-hidden="true"
                    />
                    Upload Next Student
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </ResponsiveRichOverlayBody>

      {/* Footer actions for Steps 1–3 */}
      {!isUploading && step <= 3 && (
        <ResponsiveRichOverlayFooter className="shrink-0 flex-row flex-wrap items-center justify-between gap-2 sm:justify-between border-t border-border bg-muted/20 sm:py-3 sm:px-6">
          {step === 1 && (
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              className="h-11 md:h-9 px-4 text-xs sm:text-sm font-medium cursor-pointer"
            >
              Cancel
            </Button>
          )}
          {step === 2 && (
            <Button
              type="button"
              variant="outline"
              onClick={() => setStep(1)}
              className="h-11 md:h-9 px-4 text-xs sm:text-sm font-medium cursor-pointer"
            >
              <ArrowLeftIcon data-icon="inline-start" aria-hidden="true" />
              Back
            </Button>
          )}
          {step === 3 && (
            <Button
              type="button"
              variant="outline"
              onClick={handleClearFile}
              className="h-11 md:h-9 px-4 text-xs sm:text-sm font-medium cursor-pointer"
            >
              <ArrowLeftIcon data-icon="inline-start" aria-hidden="true" />
              Back
            </Button>
          )}

          {step === 1 && (
            <Button
              ref={step1NextButtonRef}
              type="button"
              disabled={!canProceed}
              onClick={() => setStep(2)}
              className="h-11 md:h-9 px-4 text-xs sm:text-sm font-medium cursor-pointer"
            >
              <span>Next</span>
              <ArrowRightIcon data-icon="inline-end" aria-hidden="true" />
            </Button>
          )}
          {step === 3 && (
            <Button
              ref={submitButtonRef}
              type="button"
              disabled={isPreparingSubmit || uploadMutation.isPending}
              onClick={handleRetryUpload}
              className="h-11 md:h-9 px-5 text-xs sm:text-sm font-semibold shadow-warm cursor-pointer"
            >
              <CheckCircle2Icon
                data-icon="inline-start"
                aria-hidden="true"
              />
              Submit
            </Button>
          )}
        </ResponsiveRichOverlayFooter>
      )}
    </>
  );
}

function TeacherContextHeader({
  studentName,
  studentSection,
  activityTitle,
  targetText,
}: {
  studentName: string;
  studentSection?: string | null;
  activityTitle: string;
  targetText?: string | null;
}) {
  return (
    <Card
      size="sm"
      className="py-0 shadow-none bg-muted/40 border-border/80 text-xs"
    >
      <CardContent className="p-3 flex flex-col gap-0.5 min-w-0">
        <div className="flex items-center justify-between gap-2 flex-wrap min-[380px]:flex-nowrap">
          <div className="flex items-center gap-1.5 min-w-0 flex-1 truncate">
            <span className="font-semibold text-foreground truncate">
              {studentName}
            </span>
            {studentSection && (
              <span className="text-muted-foreground shrink-0">
                ({studentSection})
              </span>
            )}
          </div>
          <span className="text-muted-foreground shrink-0 max-w-full min-[380px]:max-w-[50%] truncate font-medium">
            {activityTitle}
          </span>
        </div>
        {targetText && (
          <p className="text-muted-foreground italic font-sans truncate">
            &ldquo;{targetText}&rdquo;
          </p>
        )}
      </CardContent>
    </Card>
  );
}
