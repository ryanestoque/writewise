"use client";

import { useMemo, useState } from "react";
import type { Submission } from "@/lib/hooks/use-submissions";
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";
import {
  AlertCircle,
  Camera,
  ChevronDown,
} from "lucide-react";

export interface RejectionDetail {
  title: string;
  description: string;
  advice: string;
}

export const DEFAULT_REJECTION_INFO: RejectionDetail = {
  title: "Worksheet Photo Needs Re-capture",
  description:
    "The quality check could not read clear cursive strokes from this photo.",
  advice:
    "Retake the photo flat from directly above in bright, even lighting.",
};

export const REJECTION_GUIDE: Record<string, RejectionDetail> = {
  QUALITY_GATE_BLUR: {
    title: "Blurry or Out-of-Focus Photo",
    description:
      "The photo is too blurry to measure cursive strokes and baseline lines accurately.",
    advice:
      "Hold the camera steady, tap the handwriting to focus, and retake in clear light.",
  },
  QUALITY_GATE_BRIGHTNESS: {
    title: "Lighting Too Dark or Overexposed",
    description:
      "The photo is too dark or washed out to show enough writing detail.",
    advice:
      "Move the worksheet into bright, indirect light without overhead flash glare.",
  },
  QUALITY_GATE_CONTRAST: {
    title: "Low Contrast in Worksheet Photo",
    description:
      "The writing does not stand out clearly enough from the paper background.",
    advice:
      "Retake in even, indirect light, reduce glare, and tap the handwriting to focus.",
  },
  QUALITY_GATE_RESOLUTION: {
    title: "Image Resolution Too Low",
    description:
      "The photo is below the minimum 1500px resolution needed for stroke evaluation.",
    advice:
      "Move the camera closer so the worksheet fills the frame before capturing.",
  },
  QUALITY_GATE_NO_GUIDELINES: {
    title: "No 3-Line Guidelines Found",
    description:
      "WriteWise needs standard 3-line penmanship paper (topline, midline, baseline) to measure size and baseline alignment.",
    advice:
      "Have the student write the activity on standard 3-line penmanship paper before uploading.",
  },
  QUALITY_GATE_OFF_GUIDELINES: {
    title: "Handwriting Outside Guidelines",
    description:
      "Handwriting was found in the margins, header, or outside the 3-line ruling.",
    advice:
      "Make sure the student writes directly between the 3-line penmanship guidelines.",
  },
  QUALITY_GATE_SCRIPT_NOT_CURSIVE: {
    title: "Printed Handwriting Detected",
    description:
      "This worksheet appears to be written in print. WriteWise evaluates connected cursive penmanship.",
    advice:
      "Ask the student to rewrite the sentence using connected cursive strokes before re-uploading.",
  },
  SEGMENTATION_COUNT_MISMATCH: {
    title: "Word Count Mismatch",
    description:
      "The number of cursive words detected on the page does not match the target text.",
    advice:
      "Check that the full sentence is written and clearly visible without shadows or cropped edges.",
  },
  PIPELINE_ERROR: {
    title: "Diagnostic Processing Issue",
    description:
      "An unexpected issue occurred while segmenting the cursive strokes.",
    advice:
      "Retake the photo with the worksheet flat and all four corners clearly visible.",
  },
  QUALITY_GATE_LIGHTING: {
    title: "Lighting Too Dark or Glare Present",
    description:
      "Heavy shadows or strong glare obscured the 3-line penmanship guidelines.",
    advice:
      "Move the worksheet into bright, indirect light without direct flash glare.",
  },
  QUALITY_GATE_SKEW: {
    title: "Worksheet Captured at an Angle",
    description:
      "The page was tilted too steeply for automated perspective correction.",
    advice:
      "Hold the camera parallel and directly above the paper for a flat, top-down view.",
  },
  QUALITY_GATE_OCCLUDED: {
    title: "Worksheet Lines or Text Covered",
    description:
      "Fingers, shadows, or folded edges covered the penmanship ruling lines.",
    advice:
      "Keep all four corners and every written word completely unobstructed.",
  },
  QUALITY_GATE_NO_TEXT: {
    title: "No Handwriting Strokes Detected",
    description:
      "No student handwriting marks were detected on the ruling lines.",
    advice:
      "Verify the student used a dark pencil or pen and that the writing area is in frame.",
  },
  TARGET_TEXT_MISMATCH: {
    title: "Worksheet Text Doesn't Match Target Text",
    description:
      "The handwriting on the page does not match the assigned target text.",
    advice:
      "Check that the student wrote the assigned sentence and that strokes are clear and connected.",
  },
};

export interface SubmissionRejectionCardProps {
  submission: Submission;
  onReupload: () => void;
}

export function SubmissionRejectionCard({
  submission,
  onReupload,
}: SubmissionRejectionCardProps) {
  const [tipsOpen, setTipsOpen] = useState(false);

  const rejectionInfo = useMemo(() => {
    const baseInfo = submission.rejection_code
      ? REJECTION_GUIDE[submission.rejection_code] ?? {
          title: "Worksheet Photo Needs Re-capture",
          description: `The quality check encountered an issue (${submission.rejection_code.replace(/_/g, " ").toLowerCase()}).`,
          advice:
            "Make sure the worksheet is flat, well-lit, in focus, and written clearly.",
        }
      : DEFAULT_REJECTION_INFO;

    const isParentUpload = submission.uploader_role === "parent";
    const actionAdvice = isParentUpload
      ? `Uploaded by parent. ${baseInfo.advice} Take a new photo in class or ask the parent to re-upload.`
      : baseInfo.advice;

    return {
      ...baseInfo,
      actionAdvice,
    };
  }, [submission.rejection_code, submission.uploader_role]);

  const detailMessage = useMemo(() => {
    if (!submission.rejection_details) return null;
    if (typeof submission.rejection_details === "string") {
      const trimmed = submission.rejection_details.trim();
      return trimmed.length > 0 ? trimmed : null;
    }
    if (
      typeof submission.rejection_details === "object" &&
      submission.rejection_details !== null
    ) {
      const details = submission.rejection_details as Record<string, unknown>;
      if (typeof details.message === "string" && details.message.trim().length > 0) {
        return details.message.trim();
      }
      if (typeof details.error === "string" && details.error.trim().length > 0) {
        return details.error.trim();
      }
    }
    return null;
  }, [submission.rejection_details]);

  const structuredDetails = useMemo(() => {
    if (
      !submission.rejection_details ||
      typeof submission.rejection_details !== "object" ||
      submission.rejection_details === null
    ) {
      return null;
    }
    const d = submission.rejection_details as Record<string, unknown>;
    const detectedWords = typeof d.detected_words === "number" ? d.detected_words : undefined;
    const expectedWords = typeof d.expected_words === "number" ? d.expected_words : undefined;
    const detectedText = typeof d.detected_text === "string" ? d.detected_text : undefined;
    const expectedText = typeof d.expected_text === "string" ? d.expected_text : undefined;
    const similarity = typeof d.similarity === "number" ? d.similarity : undefined;

    if (
      detectedWords !== undefined ||
      expectedWords !== undefined ||
      detectedText !== undefined ||
      expectedText !== undefined
    ) {
      return { detectedWords, expectedWords, detectedText, expectedText, similarity };
    }
    return null;
  }, [submission.rejection_details]);

  const hasWordCounts =
    typeof structuredDetails?.detectedWords === "number" &&
    typeof structuredDetails?.expectedWords === "number";

  const hasTextComparison =
    typeof structuredDetails?.detectedText === "string" ||
    typeof structuredDetails?.expectedText === "string";

  // Prefer the specific backend detail over the generic fallback description to avoid saying the same thing twice
  const summaryLine = hasWordCounts
    ? null
    : detailMessage ?? rejectionInfo.description;

  return (
    <div className="flex flex-col gap-3">
      <Alert
        variant="destructive"
        role="region"
        aria-labelledby="rejection-heading"
        className="rounded-xl sm:rounded-2xl border-destructive/25 bg-destructive/10 p-4 sm:p-5 shadow-xs"
      >
        <AlertCircle aria-hidden="true" />
        <AlertTitle className="font-heading text-sm sm:text-base font-semibold text-destructive tracking-tight leading-snug">
          <h3
            id="rejection-heading"
            className="text-balance break-words font-inherit"
          >
            {rejectionInfo.title}
          </h3>
        </AlertTitle>

        <AlertDescription className="flex flex-col gap-2.5 text-foreground/90 text-xs sm:text-sm leading-relaxed font-sans [&>p:not(:last-child)]:mb-0">
          {hasWordCounts ? (
            <p className="font-sans tabular-nums">
              Detected <strong className="font-semibold text-foreground">{structuredDetails.detectedWords}</strong> of{" "}
              <strong className="font-semibold text-foreground">{structuredDetails.expectedWords}</strong> expected words.
            </p>
          ) : (
            <p className="font-sans tabular-nums">{summaryLine}</p>
          )}

          {hasTextComparison && (
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-0.5 text-xs">
              {typeof structuredDetails?.detectedText === "string" && (
                <div className="rounded-lg bg-background/75 px-3 py-2 flex flex-col gap-0.5">
                  <dt className="text-xs font-medium text-foreground/70">
                    Recognized text
                  </dt>
                  <dd className="font-sans text-xs text-foreground font-medium break-words">
                    &quot;{structuredDetails.detectedText || "<no text recognized>"}&quot;
                  </dd>
                </div>
              )}
              {typeof structuredDetails?.expectedText === "string" && (
                <div className="rounded-lg bg-background/75 px-3 py-2 flex flex-col gap-0.5">
                  <dt className="text-xs font-medium text-foreground/70">
                    Target text
                  </dt>
                  <dd className="font-sans text-xs text-foreground font-medium break-words">
                    &quot;{structuredDetails.expectedText}&quot;
                  </dd>
                </div>
              )}
            </dl>
          )}
        </AlertDescription>

        <div className="col-span-full mt-3 flex flex-col gap-3">
          <Separator className="bg-destructive/15" />

          <p
            id="rejection-advice"
            className="text-xs sm:text-sm text-foreground/85 leading-relaxed font-sans"
          >
            {rejectionInfo.actionAdvice}
          </p>

          <Button
            type="button"
            onClick={onReupload}
            aria-describedby="rejection-advice"
            aria-label={`Take and re-upload new worksheet photo for ${submission.student?.full_name ?? "student"}`}
            className="w-full min-h-11 h-11 text-xs sm:text-sm font-semibold rounded-lg shadow-xs"
          >
            <Camera data-icon="inline-start" aria-hidden="true" />
            Take &amp; Re-upload New Photo
          </Button>
        </div>
      </Alert>

      {/* Progressive disclosure for general photo capture guidelines */}
      <Collapsible
        open={tipsOpen}
        onOpenChange={setTipsOpen}
        className="rounded-xl border border-border/70 bg-muted/25 overflow-hidden"
      >
        <CollapsibleTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="flex w-full min-h-11 md:min-h-10 items-center justify-between rounded-none px-3.5 py-2.5 text-left text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted/50"
            />
          }
        >
          <span>Photo quality tips</span>
          <ChevronDown
            data-icon="inline-end"
            className={cn(
              "opacity-70 transition-transform duration-150 motion-reduce:transition-none",
              tipsOpen && "rotate-180"
            )}
            aria-hidden="true"
          />
        </CollapsibleTrigger>
        <CollapsibleContent>
          <Separator className="bg-border/60" />
          <ul className="flex flex-col gap-2 px-3.5 py-3 text-xs text-muted-foreground leading-relaxed">
            <li>
              <strong className="text-foreground font-medium">Lighting:</strong>{" "}
              Use bright, indirect light and avoid phone shadows or overhead glare.
            </li>
            <li>
              <strong className="text-foreground font-medium">Framing:</strong>{" "}
              Hold the camera flat above the page so 3-line ruling stays straight.
            </li>
            <li>
              <strong className="text-foreground font-medium">Focus:</strong>{" "}
              Tap the handwriting to focus before capturing.
            </li>
          </ul>
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}
