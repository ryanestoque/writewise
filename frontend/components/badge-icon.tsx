import Image from "next/image";
import type { BadgeType } from "@/lib/badges";
import { cn } from "@/lib/utils";

export function BadgeIcon({
  type,
  locked = false,
  className,
}: {
  type: BadgeType;
  locked?: boolean;
  className?: string;
}) {
  return (
    <Image
      src={`/badges/${type}.svg`}
      width={44}
      height={44}
      alt=""
      unoptimized
      className={cn("size-11 shrink-0", locked && "grayscale opacity-60", className)}
    />
  );
}
