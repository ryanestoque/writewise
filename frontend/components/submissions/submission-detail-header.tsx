"use client";

import type { RefObject } from "react";
import { ArrowLeft, ChevronLeft, ChevronRight, Keyboard, MoreHorizontal, Trash2 } from "lucide-react";
import {
  ResponsiveRichOverlayDescription,
  ResponsiveRichOverlayHeader,
  ResponsiveRichOverlayTitle,
} from "@/components/shared/responsive-rich-overlay";
import { Button } from "@/components/ui/button";
import { ButtonGroup, ButtonGroupText } from "@/components/ui/button-group";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { Submission } from "@/lib/hooks/use-submissions";
import { SubmissionLifecycleControls } from "./submission-lifecycle-controls";

export function formatDateFull(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString("en-US", {
    weekday: "short",
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export interface SubmissionDetailHeaderProps {
  submission: Submission;
  variant: "page" | "modal";
  resolvedActivityTitle: string | null;
  onProtectedClose: () => void;
  hasMultipleSubmissions: boolean;
  submissionsCount: number;
  effectiveIndex: number;
  canGoPrev: boolean;
  canGoNext: boolean;
  prevButtonRef: RefObject<HTMLButtonElement | null>;
  nextButtonRef: RefObject<HTMLButtonElement | null>;
  onPrev: () => void;
  onNext: () => void;
  isDeleting: boolean;
  onRequestDelete: () => void;
  shortcutsEnabled: boolean;
  onToggleShortcuts: (enabled: boolean) => void;
}

export function SubmissionDetailHeader({
  submission,
  variant,
  resolvedActivityTitle,
  onProtectedClose,
  hasMultipleSubmissions,
  submissionsCount,
  effectiveIndex,
  canGoPrev,
  canGoNext,
  prevButtonRef,
  nextButtonRef,
  onPrev,
  onNext,
  isDeleting,
  onRequestDelete,
  shortcutsEnabled,
  onToggleShortcuts,
}: SubmissionDetailHeaderProps) {
  const pagerControl = hasMultipleSubmissions ? (
    <ButtonGroup aria-label="Student navigation" className="shrink-0">
      <Button
        ref={prevButtonRef}
        type="button"
        variant="outline"
        size="icon-sm"
        disabled={!canGoPrev}
        onClick={onPrev}
        className="size-11 md:size-8 text-muted-foreground hover:text-foreground disabled:opacity-30"
        aria-label="Previous student (Key: K or ←)"
        title="Previous student (← / K)"
      >
        <ChevronLeft aria-hidden="true" />
      </Button>
      <ButtonGroupText
        className="h-11 md:h-8 bg-muted/50 px-2.5 text-xs text-muted-foreground tabular-nums select-none whitespace-nowrap"
        aria-live="polite"
        aria-atomic="true"
      >
        {effectiveIndex + 1} of {submissionsCount}
      </ButtonGroupText>
      <Button
        ref={nextButtonRef}
        type="button"
        variant="outline"
        size="icon-sm"
        disabled={!canGoNext}
        onClick={onNext}
        className="size-11 md:size-8 text-muted-foreground hover:text-foreground disabled:opacity-30"
        aria-label="Next student (Key: J or →)"
        title="Next student (→ / J)"
      >
        <ChevronRight aria-hidden="true" />
      </Button>
    </ButtonGroup>
  ) : null;

  const moreActionsMenu = (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            disabled={isDeleting}
            className="size-11 md:size-8 rounded-lg border-border/70 text-muted-foreground hover:text-foreground shrink-0"
            aria-label="More submission actions"
            title="More submission actions"
          />
        }
      >
        <MoreHorizontal aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-52 rounded-xl p-1">
        <DropdownMenuGroup>
          <DropdownMenuCheckboxItem
            checked={shortcutsEnabled}
            onCheckedChange={(checked) => onToggleShortcuts(Boolean(checked))}
            className="rounded-lg px-2.5 py-2 pr-8 text-xs cursor-pointer"
          >
            <Keyboard className="size-3.5 text-muted-foreground" aria-hidden="true" />
            <span>Single-key shortcuts</span>
          </DropdownMenuCheckboxItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem
            variant="destructive"
            onClick={onRequestDelete}
            className="rounded-lg px-2.5 py-2 text-xs cursor-pointer"
          >
            <Trash2 data-icon="inline-start" aria-hidden="true" />
            <span>Delete Attempt</span>
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  const headerContent = (
    <div className="flex flex-wrap sm:flex-nowrap items-start sm:items-center justify-between gap-x-3 gap-y-2.5 w-full">
      <div className="min-w-0 flex-1 order-1">
        <div className="flex items-center gap-2 flex-wrap">
          {variant === "modal" ? (
            <ResponsiveRichOverlayTitle className="font-heading text-base sm:text-xl font-semibold tracking-tight text-foreground truncate">
              {submission.student?.full_name ?? "Student"}
            </ResponsiveRichOverlayTitle>
          ) : (
            <h1 className="font-heading text-base sm:text-xl md:text-2xl font-semibold tracking-tight text-foreground truncate">
              {submission.student?.full_name ?? "Student"}
            </h1>
          )}
          <SubmissionLifecycleControls submission={submission} variant="header" />
        </div>
        {variant === "modal" ? (
          <ResponsiveRichOverlayDescription className="text-xs text-muted-foreground mt-0.5 flex items-center gap-x-1.5 gap-y-0.5 flex-wrap">
            <span className="shrink-0">
              Uploaded by {submission.uploader_role === "parent" ? "Parent" : "Teacher"}
            </span>
            <span className="text-muted-foreground/60" aria-hidden="true">
              &middot;
            </span>
            <time
              dateTime={submission.created_at}
              title={formatDateFull(submission.created_at)}
              className="tabular-nums shrink-0"
            >
              {formatDateFull(submission.created_at)}
            </time>
          </ResponsiveRichOverlayDescription>
        ) : (
          <div className="text-xs text-muted-foreground mt-0.5 flex items-center gap-x-1.5 gap-y-0.5 flex-wrap">
            <span className="shrink-0">
              Uploaded by {submission.uploader_role === "parent" ? "Parent" : "Teacher"}
            </span>
            <span className="text-muted-foreground/60" aria-hidden="true">
              &middot;
            </span>
            <time
              dateTime={submission.created_at}
              title={formatDateFull(submission.created_at)}
              className="tabular-nums shrink-0"
            >
              {formatDateFull(submission.created_at)}
            </time>
          </div>
        )}
      </div>

      {pagerControl && (
        <div className="order-3 w-full sm:w-auto sm:order-2 flex items-center shrink-0">
          {pagerControl}
        </div>
      )}

      <div className="order-2 sm:order-3 shrink-0 flex items-center">
        {moreActionsMenu}
      </div>
    </div>
  );

  return (
    <>
      {variant === "page" && (
        <nav aria-label="Breadcrumb navigation" className="print:hidden pb-1 -ml-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onProtectedClose}
            className="text-xs text-muted-foreground hover:text-foreground font-medium group rounded-lg px-2 py-1.5 h-auto min-h-11 md:min-h-8 hover:bg-muted/50"
          >
            <ArrowLeft
              data-icon="inline-start"
              className="transition-transform group-hover:-translate-x-0.5 motion-reduce:transform-none motion-reduce:transition-none"
              aria-hidden="true"
            />
            <span className="truncate max-w-xs sm:max-w-md">
              {resolvedActivityTitle ? `Back to ${resolvedActivityTitle}` : "Back to Activity"}
            </span>
          </Button>
        </nav>
      )}

      {variant === "modal" ? (
        <ResponsiveRichOverlayHeader className="pb-2 sm:pb-3 shrink-0 text-left">
          {headerContent}
        </ResponsiveRichOverlayHeader>
      ) : (
        <header className="pb-2 sm:pb-3">{headerContent}</header>
      )}
    </>
  );
}
