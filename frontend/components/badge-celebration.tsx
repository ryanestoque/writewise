"use client";

import { useEffect, useRef } from "react";
import { BadgeIcon } from "@/components/badge-icon";
import { usePortalAccountId } from "@/components/providers";
import { StudentAvatar } from "@/components/student-avatar";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { BADGES, BORDER_NAMES, getBorderTier, type BadgeType } from "@/lib/badges";
import { useWorksheetBadgeAwards } from "@/lib/hooks/use-student-badges";

function AwardReveal({ accountId, awardId, type }: {
  accountId: string;
  awardId: string;
  type: BadgeType;
}) {
  const ref = useRef<HTMLLIElement>(null);
  const badge = BADGES[type];
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const key = `writewise:growth-badge:${accountId}:${awardId}`;
    if (!window.IntersectionObserver) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      observer.disconnect();
      try {
        if (sessionStorage.getItem(key)) return;
        sessionStorage.setItem(key, "1");
      } catch {
        return;
      }
      if (!element.animate || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      element.animate(
        [{ transform: "translateY(6px)", opacity: 0.55 }, { transform: "translateY(0)", opacity: 1 }],
        { duration: 340, easing: "cubic-bezier(.2,.75,.25,1)" },
      );
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [accountId, awardId]);

  return (
    <li ref={ref} className="flex min-w-0 items-start gap-3">
      <BadgeIcon type={type} />
      <div className="min-w-0">
        <p className="font-medium">{badge.label}</p>
        <p className="text-muted-foreground text-sm">{badge.requirement}</p>
      </div>
    </li>
  );
}

export function BadgeCelebration({ submissionId, studentName, visible }: {
  submissionId?: string;
  studentName: string;
  visible: boolean;
}) {
  const accountId = usePortalAccountId();
  const { data: awards } = useWorksheetBadgeAwards(accountId, submissionId, visible);
  if (!visible || !accountId || !awards?.length) return null;

  const { student, student_id } = awards[0];
  const tier = getBorderTier((student?.awards ?? awards).map(({ badge_type }) => badge_type));
  return (
    <Card className="@container border-primary/20 bg-secondary/45" role="region" aria-label="Growth badges earned">
      <CardHeader>
        <div className="flex items-center gap-3">
          <StudentAvatar
            size="lg"
            studentId={student_id}
            studentName={studentName}
            avatarId={student?.avatar_id}
            borderTier={tier}
          />
          <div className="min-w-0">
            <CardTitle>{awards.length === 1 ? "Growth badge earned" : "Growth badges earned"}</CardTitle>
            <p className="text-muted-foreground text-sm">{BORDER_NAMES[tier]} border</p>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <ul className="grid gap-3 @min-[38rem]:grid-cols-2">
          {awards.map((award) => (
            <AwardReveal key={award.id} accountId={accountId} awardId={award.id} type={award.badge_type} />
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
