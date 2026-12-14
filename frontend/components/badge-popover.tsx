"use client";

import type { ComponentProps, ReactNode } from "react";
import { BadgeCollection, useStudentBadgeView } from "@/components/badge-section";
import { StudentAvatar } from "@/components/student-avatar";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { BORDER_NAMES, getBorderTier } from "@/lib/badges";

type BadgePopoverProps = Omit<ComponentProps<typeof StudentAvatar>, "studentId" | "borderTier"> & {
  studentId: string;
  actions?: ReactNode;
};

export function BadgePopover({ studentId, actions, ...avatar }: BadgePopoverProps) {
  const { awards, pending, failed } = useStudentBadgeView(studentId);
  const tier = getBorderTier(awards.map(({ badge_type }) => badge_type));
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="relative size-auto min-h-11 min-w-11 rounded-full [@media(hover:hover)_and_(pointer:fine)]:min-h-0 [@media(hover:hover)_and_(pointer:fine)]:min-w-0"
            aria-label={`View growth badges for ${avatar.studentName}`}
            onClick={(event) => event.stopPropagation()}
          >
            <StudentAvatar {...avatar} studentId={studentId} borderTier={tier} />
          </Button>
        }
      />
      <PopoverContent
        align="start"
        finalFocus
        className="w-[min(22rem,calc(100vw-2rem))] max-h-[min(31rem,72dvh)] overflow-y-auto overscroll-contain"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center gap-3">
          <StudentAvatar {...avatar} size="lg" studentId={studentId} borderTier={tier} />
          <div className="min-w-0">
            <PopoverTitle className="wrap-anywhere">{avatar.studentName}</PopoverTitle>
            {pending ? (
              <Skeleton className="mt-1 h-4 w-24" aria-hidden="true" />
            ) : !failed ? (
              <p className="text-muted-foreground text-sm">{BORDER_NAMES[tier]} border</p>
            ) : null}
          </div>
        </div>
        {actions}
        <BadgeCollection studentId={studentId} />
      </PopoverContent>
    </Popover>
  );
}
