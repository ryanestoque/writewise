"use client";

import type { ReactNode, RefObject } from "react";
import {
  CameraIcon,
  FileImageIcon,
  UploadCloudIcon,
  VideoIcon,
} from "lucide-react";
import { Alert, AlertAction, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { cn } from "@/lib/utils";

interface WorksheetPhotoDropzoneProps {
  isCoarsePointer: boolean;
  isDragging: boolean;
  onDraggingChange: (dragging: boolean) => void;
  onFileDrop: (file: File | undefined) => void;
  onTakePhoto: () => void;
  onBrowseFiles: () => void;
  onStartCamera?: () => void;
  primaryActionRef?: RefObject<HTMLButtonElement | null>;
  secondaryActionRef?: RefObject<HTMLButtonElement | null>;
  dropError: string | null;
  onDismissDropError: () => void;
  showPasteHint?: boolean;
  children?: ReactNode;
}

export function WorksheetPhotoDropzone({
  isCoarsePointer,
  isDragging,
  onDraggingChange,
  onFileDrop,
  onTakePhoto,
  onBrowseFiles,
  onStartCamera,
  primaryActionRef,
  secondaryActionRef,
  dropError,
  onDismissDropError,
  showPasteHint = false,
}: WorksheetPhotoDropzoneProps) {
  return (
    <div className="flex flex-col gap-3">
      <div
        role="region"
        aria-label="Worksheet photo upload dropzone"
        onDragOver={(e) => {
          e.preventDefault();
          onDraggingChange(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) {
            onDraggingChange(false);
          }
        }}
        onDrop={(e) => {
          e.preventDefault();
          onDraggingChange(false);
          onFileDrop(e.dataTransfer.files?.[0]);
        }}
        className={cn(
          "group relative flex flex-col items-center justify-center p-6 sm:p-8 rounded-2xl border-2 border-dashed transition-[border-color,background-color,transform] text-center shadow-warm overflow-hidden",
          isDragging
            ? "border-primary bg-primary/5 scale-[0.99]"
            : "border-border bg-card hover:border-primary/60 hover:bg-muted/10"
        )}
      >
        {/* Viewfinder corner framing brackets */}
        <div
          className="absolute top-2.5 left-2.5 size-3 pointer-events-none"
          aria-hidden="true"
        >
          <span className="absolute top-0 left-0 w-full h-0.5 bg-border/80 group-hover:bg-primary/60 transition-colors rounded-full" />
          <span className="absolute top-0 left-0 h-full w-0.5 bg-border/80 group-hover:bg-primary/60 transition-colors rounded-full" />
        </div>
        <div
          className="absolute top-2.5 right-2.5 size-3 pointer-events-none"
          aria-hidden="true"
        >
          <span className="absolute top-0 right-0 w-full h-0.5 bg-border/80 group-hover:bg-primary/60 transition-colors rounded-full" />
          <span className="absolute top-0 right-0 h-full w-0.5 bg-border/80 group-hover:bg-primary/60 transition-colors rounded-full" />
        </div>
        <div
          className="absolute bottom-2.5 left-2.5 size-3 pointer-events-none"
          aria-hidden="true"
        >
          <span className="absolute bottom-0 left-0 w-full h-0.5 bg-border/80 group-hover:bg-primary/60 transition-colors rounded-full" />
          <span className="absolute bottom-0 left-0 h-full w-0.5 bg-border/80 group-hover:bg-primary/60 transition-colors rounded-full" />
        </div>
        <div
          className="absolute bottom-2.5 right-2.5 size-3 pointer-events-none"
          aria-hidden="true"
        >
          <span className="absolute bottom-0 right-0 w-full h-0.5 bg-border/80 group-hover:bg-primary/60 transition-colors rounded-full" />
          <span className="absolute bottom-0 right-0 h-full w-0.5 bg-border/80 group-hover:bg-primary/60 transition-colors rounded-full" />
        </div>

        <div className="relative z-10 flex size-12 items-center justify-center rounded-2xl bg-primary/10 text-primary mb-2.5">
          {isCoarsePointer ? (
            <CameraIcon className="size-6" aria-hidden="true" />
          ) : (
            <UploadCloudIcon className="size-6" aria-hidden="true" />
          )}
        </div>

        <p className="relative z-10 text-sm sm:text-base font-semibold text-foreground">
          {isCoarsePointer
            ? "Capture or upload worksheet photo"
            : "Upload worksheet photo"}
        </p>
        <p className="relative z-10 text-xs sm:text-sm text-muted-foreground mt-1">
          {isCoarsePointer
            ? "JPEG or PNG, up to 15 MB"
            : "JPEG or PNG, up to 15 MB · Drag & drop or browse"}
        </p>

        {isCoarsePointer ? (
          <div className="relative z-10 grid grid-cols-1 min-[480px]:grid-cols-2 gap-2 w-full max-w-xs mt-4">
            <Button
              ref={primaryActionRef}
              type="button"
              variant="default"
              className="h-11 md:h-9 text-xs sm:text-sm font-medium w-full shadow-warm cursor-pointer"
              onClick={onTakePhoto}
            >
              <CameraIcon data-icon="inline-start" aria-hidden="true" />
              Take photo
            </Button>
            <Button
              ref={secondaryActionRef}
              type="button"
              variant="outline"
              className="h-11 md:h-9 text-xs sm:text-sm font-medium w-full bg-background hover:bg-muted cursor-pointer"
              onClick={onBrowseFiles}
            >
              <FileImageIcon
                data-icon="inline-start"
                className="text-muted-foreground"
                aria-hidden="true"
              />
              Photo library
            </Button>
          </div>
        ) : (
          <div
            className={cn(
              "relative z-10 flex flex-col sm:flex-row items-center gap-2 w-full mt-4",
              onStartCamera ? "max-w-xs sm:max-w-sm" : "max-w-xs"
            )}
          >
            <Button
              ref={primaryActionRef}
              type="button"
              variant="default"
              className="h-11 md:h-9 text-xs sm:text-sm font-medium w-full shadow-warm cursor-pointer"
              onClick={onBrowseFiles}
            >
              <FileImageIcon data-icon="inline-start" aria-hidden="true" />
              Browse Files
            </Button>
            {onStartCamera && (
              <Button
                type="button"
                variant="outline"
                className="h-11 md:h-9 text-xs sm:text-sm font-medium w-full cursor-pointer"
                onClick={onStartCamera}
              >
                <VideoIcon
                  data-icon="inline-start"
                  className="text-primary"
                  aria-hidden="true"
                />
                Use Camera / Doc Cam
              </Button>
            )}
          </div>
        )}

        {!isCoarsePointer && showPasteHint && (
          <p className="relative z-10 text-xs text-muted-foreground mt-2.5 hidden md:block">
            Tip: You can also paste an image directly with{" "}
            <Kbd className="h-auto min-w-0 px-1.5 py-0.5 rounded border border-border text-xs font-sans">
              Ctrl+V
            </Kbd>
          </p>
        )}
      </div>

      {dropError && (
        <Alert variant="destructive" className="p-3 text-xs">
          <AlertDescription className="text-xs text-destructive">
            {dropError}
          </AlertDescription>
          <AlertAction className="top-1.5 right-2">
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={onDismissDropError}
              className="min-h-11 md:min-h-8 h-auto px-2 font-semibold underline text-destructive hover:text-destructive hover:bg-destructive/10 cursor-pointer touch-manipulation"
            >
              Dismiss
            </Button>
          </AlertAction>
        </Alert>
      )}

      <p className="text-center text-xs text-muted-foreground pt-0.5">
        Location &amp; device metadata stripped automatically for student privacy
      </p>
    </div>
  );
}
