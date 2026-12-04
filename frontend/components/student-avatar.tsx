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

  return (
    <Avatar
      aria-hidden="true"
      size={size}
      className={cn(borderTier === 1 && "ring-2 ring-primary", borderTier > 1 && "after:border-transparent", className)}
    >
      {option && <AvatarImage src={option.path} alt="" />}
      <AvatarFallback>{initials || <UserRound className="size-3.5" />}</AvatarFallback>
      {borderTier >= 2 && (
        <span
          aria-hidden="true"
          className={cn("student-avatar-frame", borderTier === 5 && "student-avatar-frame-mastery")}
          style={{ "--avatar-frame": `url('/avatars/frames/tier-${borderTier}.svg')` } as CSSProperties}
        >
          {borderTier === 5 && <span className="student-avatar-frame-shimmer" />}
        </span>
      )}
    </Avatar>
  );
}
