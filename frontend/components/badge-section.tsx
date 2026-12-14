"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { BadgeIcon } from "@/components/badge-icon";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { BADGES, BADGE_TYPES, BORDER_NAMES, getBorderTier, type StudentBadge } from "@/lib/badges";
import { useStudentBadges } from "@/lib/hooks/use-student-badges";
import { usePortalAccountId } from "@/components/providers";
import { cn } from "@/lib/utils";

const StudentBadgesContext = createContext<ReturnType<typeof useStudentBadges> | null>(null);
const NO_BADGES: StudentBadge[] = [];
const awardDate = new Intl.DateTimeFormat("en", { dateStyle: "medium" });

export function StudentBadgeScope({
  studentIds,
  refreshKey,
  children,
}: {
  studentIds: readonly string[];
  refreshKey?: string;
  children: ReactNode;
}) {
  const accountId = usePortalAccountId();
  const query = useStudentBadges(accountId, studentIds);
  const { refetch } = query;
  useEffect(() => {
    if (refreshKey && accountId) void refetch();
  }, [accountId, refreshKey, refetch]);
  return <StudentBadgesContext.Provider value={query}>{children}</StudentBadgesContext.Provider>;
}

export function useStudentBadgeView(studentId: string) {
  const query = useContext(StudentBadgesContext);
  return {
    awards: query?.data?.[studentId] ?? NO_BADGES,
    pending: query?.isPending ?? false,
    failed: query?.isError ?? false,
    retry: query?.refetch,
  };
}

export function BadgeCollection({ studentId }: { studentId: string }) {
  const { awards, pending, failed, retry } = useStudentBadgeView(studentId);
  if (pending) {
    return <Skeleton role="status" aria-label="Loading growth badges" className="h-16 w-full" />;
  }
  if (failed) {
    return (
      <Alert variant="destructive">
        <AlertDescription className="flex flex-col items-start gap-2">
          <p>Couldn’t load growth badges.</p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void retry?.()}
            className="h-11 sm:h-9 cursor-pointer touch-manipulation"
          >
            Try again
          </Button>
        </AlertDescription>
      </Alert>
    );
  }

  const byType = new Map(awards.map((award) => [award.badge_type, award]));
  return (
    <ul aria-label="Badge collection" className="grid gap-3 @min-[38rem]:grid-cols-2">
      {BADGE_TYPES.map((type) => {
        const award = byType.get(type);
        const badge = BADGES[type];
        return (
          <li key={type} className="flex items-start gap-2.5 border-t border-border/70 pt-3">
            <BadgeIcon type={type} locked={!award} />
            <div className="flex min-w-0 flex-col gap-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <p className="font-medium">{badge.label}</p>
                {award ? (
                  <Badge variant="secondary" className="tabular-nums">
                    Earned {awardDate.format(new Date(award.earned_at))}
                  </Badge>
                ) : (
                  <Badge variant="outline">Locked</Badge>
                )}
              </div>
              <p className="text-muted-foreground text-sm">{badge.requirement}</p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function BadgeSection({
  studentId,
  autoExpand = false,
}: {
  studentId: string;
  autoExpand?: boolean;
}) {
  const { awards, pending, failed, retry } = useStudentBadgeView(studentId);
  const [userToggled, setUserToggled] = useState<{ studentId: string; open: boolean } | null>(null);
  const open = userToggled?.studentId === studentId ? userToggled.open : autoExpand;

  const byType = new Map(awards.map((award) => [award.badge_type, award]));
  const tier = getBorderTier(awards.map(({ badge_type }) => badge_type));

  return (
    <Collapsible
      open={open}
      onOpenChange={(nextOpen) => setUserToggled({ studentId, open: nextOpen })}
    >
      <Card
        id="growth-badges"
        size="sm"
        className="scroll-mt-28"
        role="region"
        aria-label="Growth badges"
      >
        <CardHeader className="items-center">
          <CardTitle>Growth badges</CardTitle>
          {!pending && !failed && (
            <CardDescription className="text-xs sm:text-sm">
              <span className="font-medium text-foreground tabular-nums">
                {awards.length} of {BADGE_TYPES.length}
              </span>{" "}
              earned{tier > 0 ? ` · ${BORDER_NAMES[tier]} border` : ""}
            </CardDescription>
          )}
          {!pending && !failed && (
            <CardAction className="self-center">
              <CollapsibleTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="min-h-11 sm:min-h-9 gap-1 px-2.5 text-xs font-medium text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    <span>{open ? "Hide details" : "View all"}</span>
                    <ChevronDown
                      data-icon="inline-end"
                      className={cn(
                        "size-4 transition-transform duration-200",
                        open && "rotate-180"
                      )}
                      aria-hidden="true"
                    />
                  </Button>
                }
              />
            </CardAction>
          )}
        </CardHeader>

        <CardContent className="@container">
          {pending ? (
            <div
              role="status"
              aria-label="Loading growth badges"
              className="grid grid-cols-5 gap-2 @min-[34rem]:grid-cols-10"
            >
              {BADGE_TYPES.map((type) => (
                <Skeleton key={type} className="h-12 w-full rounded-lg" />
              ))}
            </div>
          ) : failed ? (
            <Alert variant="destructive">
              <AlertDescription className="flex flex-col items-start gap-2">
                <p>Couldn’t load growth badges.</p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void retry?.()}
                  className="h-11 sm:h-9 cursor-pointer touch-manipulation"
                >
                  Try again
                </Button>
              </AlertDescription>
            </Alert>
          ) : (
            <>
              <ul
                aria-label="Growth badge icons"
                className="grid grid-cols-5 gap-2 @min-[34rem]:grid-cols-10"
              >
                {BADGE_TYPES.map((type) => {
                  const award = byType.get(type);
                  const badge = BADGES[type];
                  const statusLabel = award
                    ? `Earned ${awardDate.format(new Date(award.earned_at))}`
                    : "Locked";

                  return (
                    <li key={type} className="min-w-0">
                      <Popover>
                        <PopoverTrigger
                          render={
                            <Button
                              type="button"
                              variant="ghost"
                              aria-label={`${badge.label} (${statusLabel})`}
                              className={cn(
                                "h-12 w-full rounded-lg p-1.5 transition-colors cursor-pointer",
                                award
                                  ? "border border-primary/25 bg-secondary/50 hover:bg-secondary/80"
                                  : "border border-dashed border-border/80 hover:bg-muted/70"
                              )}
                            >
                              <BadgeIcon type={type} locked={!award} className="size-8 sm:size-9" />
                            </Button>
                          }
                        />
                        <PopoverContent
                          align="center"
                          side="bottom"
                          className="w-72 gap-2.5 rounded-2xl p-4"
                        >
                          <div className="flex items-start gap-3">
                            <BadgeIcon type={type} locked={!award} className="size-10" />
                            <div className="flex min-w-0 flex-col gap-1">
                              <PopoverTitle className="text-sm font-medium leading-snug">
                                {badge.label}
                              </PopoverTitle>
                              <Badge
                                variant={award ? "secondary" : "outline"}
                                className="w-fit tabular-nums"
                              >
                                {statusLabel}
                              </Badge>
                            </div>
                          </div>
                          <PopoverDescription className="text-sm leading-relaxed">
                            {badge.requirement}
                          </PopoverDescription>
                        </PopoverContent>
                      </Popover>
                    </li>
                  );
                })}
              </ul>

              <CollapsibleContent className="pt-4">
                <BadgeCollection studentId={studentId} />
              </CollapsibleContent>
            </>
          )}
        </CardContent>
      </Card>
    </Collapsible>
  );
}
