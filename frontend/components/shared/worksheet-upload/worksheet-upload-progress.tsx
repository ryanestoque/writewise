"use client";

import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

export interface UploadStageItem {
  title: string;
  detail: string;
}

interface WorksheetUploadProgressProps {
  stages: readonly UploadStageItem[];
  activeIndex: number;
  showStageDots?: boolean;
}

export function WorksheetUploadProgress({
  stages,
  activeIndex,
  showStageDots = false,
}: WorksheetUploadProgressProps) {
  const activeStage = stages[activeIndex] ?? stages[0];

  return (
    <div
      aria-busy="true"
      aria-live="polite"
      aria-atomic="true"
      className="flex flex-col items-center justify-center py-10 gap-3.5 text-center min-h-[160px]"
    >
      <Spinner className="size-8 text-primary" aria-hidden="true" />
      <div className="flex flex-col gap-1">
        <p className="text-sm font-semibold text-foreground tracking-tight">
          {activeStage.title}
        </p>
        <p className="text-xs text-muted-foreground max-w-xs mx-auto">
          {activeStage.detail}
        </p>
      </div>
      {showStageDots && (
        <div className="flex items-center gap-1.5 pt-2" aria-hidden="true">
          {stages.map((_, idx) => (
            <span
              key={idx}
              className={cn(
                "size-1.5 rounded-full transition-colors duration-200",
                idx === activeIndex
                  ? "bg-primary"
                  : idx < activeIndex
                  ? "bg-primary/50"
                  : "bg-muted-foreground/30"
              )}
            />
          ))}
        </div>
      )}
    </div>
  );
}
