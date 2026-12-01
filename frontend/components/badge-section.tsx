"use client";

import { createContext, useContext, useEffect, type ReactNode } from "react";
import { Award } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { BADGES, type StudentBadge } from "@/lib/badges";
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

  const firstSteps = awards.find((award) => award.badge_type === "first_steps");
  return (
    <div className="flex items-start gap-3">
      <span className="bg-secondary text-secondary-foreground grid size-10 shrink-0 place-items-center rounded-full">
        <Award className="size-5" aria-hidden="true" />
      </span>
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-medium">{BADGES.first_steps.label}</p>
          {firstSteps ? (
            <Badge variant="secondary">
              Earned {awardDate.format(new Date(firstSteps.earned_at))}
            </Badge>
          ) : (
            <Badge variant="outline">Locked</Badge>
          )}
        </div>
        <p className="text-muted-foreground text-sm">
          Earned when a teacher shares the first qualifying handwriting assessment.
        </p>
      </div>
    </div>
  );
}

export function BadgeSection({ studentId }: { studentId: string }) {
  return (
    <Card id="growth-badges" className="scroll-mt-28" role="region" aria-label="Growth badges">
      <CardHeader>
        <CardTitle>Growth badges</CardTitle>
      </CardHeader>
      <CardContent>
        <BadgeCollection studentId={studentId} />
      </CardContent>
    </Card>
  );
}
