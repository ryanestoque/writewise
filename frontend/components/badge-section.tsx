"use client";

import { createContext, useContext, useEffect, type ReactNode } from "react";
import { BadgeIcon } from "@/components/badge-icon";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { BADGES, BADGE_TYPES, type StudentBadge } from "@/lib/badges";
import { useStudentBadges } from "@/lib/hooks/use-student-badges";
import { usePortalAccountId } from "@/components/providers";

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
          <Button type="button" size="sm" variant="outline" onClick={() => void retry?.()}>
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
                  <Badge variant="secondary">Earned {awardDate.format(new Date(award.earned_at))}</Badge>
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

export function BadgeSection({ studentId }: { studentId: string }) {
  return (
    <Card id="growth-badges" className="scroll-mt-28" role="region" aria-label="Growth badges">
      <CardHeader>
        <CardTitle>Growth badges</CardTitle>
      </CardHeader>
      <CardContent className="@container">
        <BadgeCollection studentId={studentId} />
      </CardContent>
    </Card>
  );
}
