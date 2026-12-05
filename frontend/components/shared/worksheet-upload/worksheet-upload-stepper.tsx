"use client";

import { CheckIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface UploadStepItem {
  step: number;
  label: string;
}

interface WorksheetUploadStepperProps {
  steps: readonly UploadStepItem[];
  currentStep: number;
  isUploading: boolean;
  isSuccess: boolean;
  isStepNavigable: (step: number) => boolean;
  onSelectStep: (step: number) => void;
  /** Optional display index offset when Step 1 is skipped (e.g. parent prefilled flow) */
  renumberSequential?: boolean;
}

export function WorksheetUploadStepper({
  steps,
  currentStep,
  isUploading,
  isSuccess,
  isStepNavigable,
  onSelectStep,
  renumberSequential = false,
}: WorksheetUploadStepperProps) {
  return (
    <nav aria-label="Upload progress" className="mt-3 sm:mt-3.5 w-full">
      <ol className="flex items-center justify-between gap-1.5 sm:gap-2 w-full">
        {steps.map((s, idx) => {
          const isCompleted = currentStep > s.step || isSuccess;
          const isCurrent =
            currentStep === s.step || (isUploading && s.step === 3);
          const canJump =
            isStepNavigable(s.step) && !isUploading && !isSuccess;
          const displayNumber = renumberSequential ? idx + 1 : s.step;

          return (
            <li
              key={s.step}
              className={cn(
                "flex items-center gap-1.5 sm:gap-2 min-w-0",
                idx < steps.length - 1 && "flex-1"
              )}
              aria-current={isCurrent ? "step" : undefined}
            >
              {canJump && !isCurrent ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => onSelectStep(s.step)}
                  aria-label={`${s.label}, Step ${displayNumber}${
                    isCompleted ? ", completed" : ""
                  }`}
                  className="group h-auto min-h-11 md:min-h-9 shrink min-w-0 justify-start gap-1.5 sm:gap-2 p-1 -m-1 rounded-lg hover:bg-muted/80 text-left font-normal cursor-pointer touch-manipulation"
                >
                  <span
                    className={cn(
                      "flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold font-sans tabular-nums transition-transform",
                      isCompleted
                        ? "bg-primary text-primary-foreground group-hover:bg-primary/90 group-hover:scale-105"
                        : "bg-muted text-muted-foreground group-hover:bg-primary/20 group-hover:text-primary"
                    )}
                  >
                    {isCompleted ? (
                      <CheckIcon className="size-3.5" aria-hidden="true" />
                    ) : (
                      displayNumber
                    )}
                  </span>
                  <span className="text-xs sm:text-sm truncate font-medium text-foreground group-hover:text-primary transition-colors">
                    {s.label}
                  </span>
                </Button>
              ) : (
                <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                  <div
                    className={cn(
                      "flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold font-sans tabular-nums transition-colors",
                      isCompleted
                        ? "bg-primary text-primary-foreground"
                        : isCurrent
                        ? "bg-primary/15 text-primary ring-2 ring-primary ring-offset-2 ring-offset-background"
                        : "bg-muted text-muted-foreground"
                    )}
                  >
                    {isCompleted ? (
                      <CheckIcon className="size-3.5" aria-hidden="true" />
                    ) : (
                      displayNumber
                    )}
                  </div>
                  <span
                    className={cn(
                      "text-xs sm:text-sm truncate font-medium",
                      isCurrent
                        ? "text-foreground font-semibold"
                        : isCompleted
                        ? "text-foreground"
                        : "text-muted-foreground"
                    )}
                  >
                    {s.label}
                  </span>
                </div>
              )}

              {idx < steps.length - 1 && (
                <div
                  className={cn(
                    "h-0.5 flex-1 rounded-full transition-colors",
                    currentStep > s.step || isSuccess ? "bg-primary" : "bg-muted"
                  )}
                  aria-hidden="true"
                />
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
