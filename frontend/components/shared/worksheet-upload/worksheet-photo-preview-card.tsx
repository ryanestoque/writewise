"use client";

import { useState } from "react";
import { RotateCwIcon, XIcon, ZoomInIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import {
  ResponsiveRichOverlay,
  ResponsiveRichOverlayBody,
  ResponsiveRichOverlayContent,
  ResponsiveRichOverlayDescription,
  ResponsiveRichOverlayFooter,
  ResponsiveRichOverlayHeader,
  ResponsiveRichOverlayTitle,
} from "@/components/shared/responsive-rich-overlay";
import { cn } from "@/lib/utils";

interface WorksheetPhotoPreviewCardProps {
  title: string;
  fileSizeBytes: number;
  previewUrl: string | null;
  imageAlt: string;
  zoomImageAlt: string;
  isPortrait: boolean;
  onImageLoad?: (naturalPortrait: boolean) => void;
  rotationDegrees: number;
  isRotating: boolean;
  onRotateClockwise: () => void;
  onRemovePhoto: () => void;
  removeLabel?: string;
  removeAriaLabel?: string;
}

export function WorksheetPhotoPreviewCard({
  title,
  fileSizeBytes,
  previewUrl,
  imageAlt,
  zoomImageAlt,
  isPortrait,
  onImageLoad,
  rotationDegrees,
  isRotating,
  onRotateClockwise,
  onRemovePhoto,
  removeLabel = "Retake",
  removeAriaLabel = "Remove photo and choose another",
}: WorksheetPhotoPreviewCardProps) {
  const [zoomOpen, setZoomOpen] = useState(false);

  return (
    <>
      <Card size="sm" className="rounded-2xl shadow-none gap-3">
        <CardHeader className="flex flex-col min-[380px]:flex-row min-[380px]:items-center justify-between gap-2.5">
          <div className="min-w-0 flex-1">
            <CardTitle
              as="p"
              className="font-sans text-sm font-semibold truncate text-foreground"
            >
              {title}
            </CardTitle>
            <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
              <p className="text-xs text-muted-foreground font-sans tabular-nums">
                {(fileSizeBytes / (1024 * 1024)).toFixed(2)} MB
              </p>
              {rotationDegrees > 0 && (
                <Badge
                  variant="outline"
                  className="text-xs h-5 px-1.5 font-medium font-sans tabular-nums border-primary/30 text-primary bg-primary/5"
                >
                  Rotated {rotationDegrees}°
                </Badge>
              )}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 shrink-0 self-end min-[380px]:self-auto">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-11 md:h-9 text-xs font-medium cursor-pointer px-3"
              onClick={onRotateClockwise}
              aria-label="Rotate photo 90 degrees clockwise"
            >
              {isRotating ? (
                <Spinner data-icon="inline-start" aria-hidden="true" />
              ) : (
                <RotateCwIcon data-icon="inline-start" aria-hidden="true" />
              )}
              <span>Rotate</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-11 md:h-9 text-xs font-medium text-muted-foreground hover:text-foreground cursor-pointer px-2.5"
              onClick={onRemovePhoto}
              aria-label={removeAriaLabel}
            >
              <XIcon data-icon="inline-start" aria-hidden="true" />
              <span>{removeLabel}</span>
            </Button>
          </div>
        </CardHeader>

        {previewUrl && (
          <CardContent>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setZoomOpen(true)}
              aria-label="Inspect worksheet photo full size before sending"
              className={cn(
                "group relative h-auto w-full rounded-xl overflow-hidden bg-muted/40 border border-border p-0 flex items-center justify-center touch-pan-y cursor-zoom-in hover:bg-muted/40 focus-visible:ring-primary",
                isPortrait
                  ? "aspect-3/4 max-h-[260px] sm:max-h-[400px]"
                  : "aspect-4/3 max-h-[220px] sm:max-h-[340px]"
              )}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={previewUrl}
                alt={imageAlt}
                draggable={false}
                onLoad={(e) => {
                  const img = e.currentTarget;
                  onImageLoad?.(img.naturalHeight >= img.naturalWidth);
                }}
                className="size-full object-contain pointer-events-none select-none"
              />
              <Badge
                variant="secondary"
                className="absolute bottom-2.5 right-2.5 h-auto rounded-full bg-background/90 backdrop-blur-xs border-border/80 px-2.5 py-1 text-xs font-medium text-foreground shadow-warm-sm"
              >
                <ZoomInIcon
                  data-icon="inline-start"
                  className="text-primary"
                  aria-hidden="true"
                />
                <span>Tap to zoom</span>
              </Badge>
            </Button>
          </CardContent>
        )}
      </Card>

      {previewUrl && (
        <ResponsiveRichOverlay open={zoomOpen} onOpenChange={setZoomOpen}>
          <ResponsiveRichOverlayContent className="max-w-3xl max-h-[92dvh] p-0 gap-0 overflow-hidden flex flex-col">
            <ResponsiveRichOverlayHeader className="p-4 border-b border-border/70 pr-12">
              <ResponsiveRichOverlayTitle className="text-base font-semibold text-foreground">
                Check photo sharpness
              </ResponsiveRichOverlayTitle>
              <ResponsiveRichOverlayDescription className="text-xs text-muted-foreground">
                Make sure 3-line rulings, cursive strokes, and all 4 corners are crisp before sending.
              </ResponsiveRichOverlayDescription>
            </ResponsiveRichOverlayHeader>
            <ResponsiveRichOverlayBody className="p-4 bg-muted/20 flex items-center justify-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={previewUrl}
                alt={zoomImageAlt}
                className="w-full h-auto max-h-[72dvh] object-contain rounded-lg border border-border touch-pinch-zoom"
              />
            </ResponsiveRichOverlayBody>
            <ResponsiveRichOverlayFooter
              showCloseButton={false}
              className="border-t border-border bg-background sm:px-4 sm:py-3 justify-end sm:justify-end"
            >
              <Button
                type="button"
                variant="outline"
                onClick={() => setZoomOpen(false)}
                className="h-11 md:h-9 px-4 text-xs sm:text-sm font-medium cursor-pointer"
              >
                Close
              </Button>
            </ResponsiveRichOverlayFooter>
          </ResponsiveRichOverlayContent>
        </ResponsiveRichOverlay>
      )}
    </>
  );
}
