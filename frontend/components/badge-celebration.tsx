"use client";

import { useEffect, useRef } from "react";
import { BadgeIcon } from "@/components/badge-icon";
import { usePortalAccountId } from "@/components/providers";
import { StudentAvatar } from "@/components/student-avatar";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Badge } from "@/components/ui/badge";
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
        <p className="font-medium text-foreground">{badge.label}</p>
        <p className="text-muted-foreground text-sm">{badge.requirement}</p>
      </div>
    </li>
  );
}

export function BadgeCelebration({
  submissionId,
  studentName,
  visible,
  defaultOpen = false,
}: {
  submissionId?: string;
  studentName: string;
  visible: boolean;
  defaultOpen?: boolean;
}) {
  const accountId = usePortalAccountId();
  const { data: awards } = useWorksheetBadgeAwards(accountId, submissionId, visible);
  if (!visible || !accountId || !awards?.length) return null;

  const { student, student_id } = awards[0];
  const tier = getBorderTier((student?.awards ?? awards).map(({ badge_type }) => badge_type));
  const heading = awards.length === 1 ? "Growth badge earned" : "Growth badges earned";
  const maxPreviewBadges = 3;
  const previewAwards = awards.slice(0, maxPreviewBadges);
  const overflowCount = awards.length - previewAwards.length;

  return (
    <section className="@container" aria-label={heading}>
      <Accordion
        key={submissionId ?? "badges"}
        multiple
        defaultValue={defaultOpen ? ["badges"] : []}
        className="rounded-2xl border-primary/20 bg-secondary/45"
      >
        <AccordionItem value="badges" className="border-0 data-open:bg-transparent">
          <AccordionTrigger className="items-center gap-3 px-4 py-3 cursor-pointer hover:no-underline hover:bg-secondary/70 transition-colors focus-visible:ring-primary/40">
            <span className="flex min-w-0 flex-1 items-center gap-3">
              <StudentAvatar
                size="lg"
                studentId={student_id}
                studentName={studentName}
                avatarId={student?.avatar_id}
                borderTier={tier}
              />
              <span className="block min-w-0">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-heading text-sm font-semibold leading-snug text-foreground">
                    {heading}
                  </span>
                  <Badge
                    variant="outline"
                    className="border-primary/20 bg-background/80 text-primary font-sans tabular-nums"
                  >
                    {awards.length}
                  </Badge>
                </span>
                <span className="block text-muted-foreground text-xs sm:text-sm font-normal">
                  {BORDER_NAMES[tier]} border
                </span>
              </span>
            </span>
            <span
              aria-hidden="true"
              className="hidden @min-[28rem]:inline-flex items-center gap-1.5 shrink-0 group-aria-expanded/accordion-trigger:hidden"
            >
              {previewAwards.map((award) => (
                <BadgeIcon
                  key={award.id}
                  type={award.badge_type}
                  className="size-7"
                />
              ))}
              {overflowCount > 0 && (
                <span className="text-xs font-medium text-muted-foreground tabular-nums">
                  +{overflowCount}
                </span>
              )}
            </span>
          </AccordionTrigger>
          <AccordionContent className="border-t border-primary/15 pt-3.5 pb-4 [&_p:not(:last-child)]:mb-0">
            <ul className="grid gap-3 @min-[38rem]:grid-cols-2">
              {awards.map((award) => (
                <AwardReveal
                  key={award.id}
                  accountId={accountId}
                  awardId={award.id}
                  type={award.badge_type}
                />
              ))}
            </ul>
          </AccordionContent>
        </AccordionItem>
      </Accordion>
    </section>
  );
}
