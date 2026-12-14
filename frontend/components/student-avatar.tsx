"use client";

import type { CSSProperties } from "react";
import { UserRound } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { resolveAvatarSlug } from "@/lib/avatar-utils";
import { useAvatars } from "@/lib/hooks/use-avatars";
import type { BorderTier } from "@/lib/badges";
import { cn } from "@/lib/utils";

interface StudentAvatarProps {
  studentId?: string;
  studentName: string;
  avatarId?: string;
  borderTier?: BorderTier;
  size?: "sm" | "default" | "lg";
  className?: string;
}

function AvatarFrameSvg({ tier }: { tier: 2 | 3 | 4 | 5 }) {
  return (
    <svg
      viewBox="0 0 72 72"
      aria-hidden="true"
      focusable="false"
      className="size-full forced-colors:[&_circle]:stroke-[Highlight] forced-colors:[&_path]:stroke-[Highlight]"
    >
      {tier === 2 && (
        <g fill="none" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="36" cy="36" r="29" stroke="var(--color-band-2)" strokeWidth="2.1" />
          <path d="M10 28Q5 12 21 10m41 34q5 16-11 18" stroke="var(--color-band-2)" strokeWidth="1.8" />
          <path d="M12 16l5 1-2 5m45 34-5-1 2-5" stroke="var(--color-band-2-text)" strokeWidth="1.5" />
        </g>
      )}
      {tier === 3 && (
        <g fill="none" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="36" cy="36" r="29" stroke="var(--color-band-3)" strokeWidth="2.5" />
          <path
            d="M8 34c3-3 5-7 5-11-5 2-6 6-5 11Zm56 4c-3 3-5 7-5 11 5-2 6-6 5-11ZM30 8l6 6 6-6m-12 56 6-6 6 6"
            stroke="var(--color-band-3)"
            strokeWidth="1.6"
          />
          <path d="M16 14l4-1 1 4m35 41-4 1-1-4" stroke="var(--color-band-3-text)" strokeWidth="1.5" />
        </g>
      )}
      {tier === 4 && (
        <g fill="none" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="36" cy="36" r="29" stroke="var(--color-band-4)" strokeWidth="5" opacity=".25" />
          <circle cx="36" cy="36" r="29" stroke="var(--color-band-4)" strokeWidth="2.6" />
          <path
            d="M17 12q19-12 38 0m5 5q12 19 0 38m-5 5q-19 12-38 0m-5-5Q0 36 12 17"
            stroke="var(--color-band-3)"
            strokeWidth="1.9"
          />
          <path
            d="M36 9v7m-3.5-3.5h7M36 56v7m-3.5-3.5h7M9 36h7m40 0h7"
            stroke="var(--color-band-4)"
            strokeWidth="1.8"
          />
        </g>
      )}
      {tier === 5 && (
        <g fill="none" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="36" cy="36" r="29" stroke="var(--color-band-4)" strokeWidth="2.85" />
          <path
            d="M11 23 16 13l11-4m18 0 11 4 5 10m0 26-5 10-11 4m-18 0-11-4-5-10"
            stroke="var(--color-band-2)"
            strokeWidth="2.3"
          />
          <path
            d="m36 3 4 6-4 6-4-6zM36 57l4 6-4 6-4-6zM3 36l6-4 6 4-6 4zM57 36l6-4 6 4-6 4z"
            fill="var(--color-band-2)"
            stroke="var(--color-band-4)"
            strokeWidth="1.5"
          />
        </g>
      )}
    </svg>
  );
}

export function StudentAvatar({
  studentId = "",
  studentName,
  avatarId = "auto",
  borderTier = 0,
  size,
  className,
}: StudentAvatarProps) {
  const { data: catalog } = useAvatars();
  const slug = resolveAvatarSlug(avatarId, studentId, catalog?.launchSlugs ?? []);
  const option = slug ? catalog?.bySlug.get(slug) : undefined;
  const initials = studentName
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => Array.from(part)[0] ?? "")
    .join("")
    .toLocaleUpperCase();
  const showMasteryShimmer = borderTier === 5 && size === "lg";

  return (
    <Avatar
      aria-hidden="true"
      size={size}
      className={cn(
        borderTier === 1 && "ring-2 ring-primary",
        borderTier > 1 && "after:border-transparent",
        className
      )}
    >
      {option && <AvatarImage src={option.path} alt="" />}
      <AvatarFallback>{initials || <UserRound className="size-3.5" />}</AvatarFallback>
      {borderTier >= 2 && (
        <span
          aria-hidden="true"
          className={cn("student-avatar-frame", showMasteryShimmer && "student-avatar-frame-mastery")}
          style={
            showMasteryShimmer
              ? ({ "--avatar-frame": "url('/avatars/frames/tier-5.svg')" } as CSSProperties)
              : undefined
          }
        >
          <AvatarFrameSvg tier={borderTier as 2 | 3 | 4 | 5} />
          {showMasteryShimmer && <span className="student-avatar-frame-shimmer" />}
        </span>
      )}
    </Avatar>
  );
}
