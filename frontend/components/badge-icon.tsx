import type { ReactNode } from "react";
import { BADGES, type BadgeType, type BorderTier } from "@/lib/badges";
import { cn } from "@/lib/utils";

const TIER_STYLES: Record<BorderTier, { fill: string; stroke: string }> = {
  0: {
    fill: "var(--muted)",
    stroke: "var(--muted-foreground)",
  },
  1: {
    fill: "color-mix(in srgb, var(--primary) 16%, var(--surface))",
    stroke: "var(--primary)",
  },
  2: {
    fill: "color-mix(in srgb, var(--color-band-2) 18%, var(--surface))",
    stroke: "var(--color-band-2-text)",
  },
  3: {
    fill: "color-mix(in srgb, var(--color-band-3) 18%, var(--surface))",
    stroke: "var(--color-band-3-text)",
  },
  4: {
    fill: "color-mix(in srgb, var(--color-band-4) 16%, var(--surface))",
    stroke: "var(--color-band-4-text)",
  },
  5: {
    fill: "color-mix(in srgb, var(--color-band-2) 22%, var(--surface))",
    stroke: "var(--color-band-4-text)",
  },
};

const BADGE_GLYPHS: Record<BadgeType, ReactNode> = {
  first_steps: (
    <>
      <path d="M13 40h7v-8h8v-8h8v-8h9M36 16h9v9" />
      <path d="M17 25v-7m-3.5 3.5h7" />
    </>
  ),
  first_improvement: (
    <>
      <path d="m13 38 10-11 6 5 13-15m-11 0h11v11" />
      <path d="M15 44h28" />
    </>
  ),
  on_a_roll: (
    <>
      <path d="m12 40 9-11 5 4 6-13 5 4 8-10m-9 1 9-1 1 9" />
      <circle cx="15" cy="24" r="2" fill="currentColor" stroke="none" />
    </>
  ),
  well_rounded: (
    <>
      <circle cx="29" cy="28" r="13" />
      <path d="m23 27 4 4 8-9m6 15 4 5m-31-1 4-4M28 10v4" />
    </>
  ),
  clean_sweep: (
    <path d="m35 18 5-5 4 4-6 6m-4-5-14 12-4 12 11-2 12-14zM20 31l7 8m-12 7h24m-2-12v6m-3-3h6" />
  ),
  reached_developing: (
    <path d="M28 44V28m0 4c-9 0-14-6-14-14 9 0 14 5 14 14Zm0-2c0-9 6-14 14-14 0 8-4 14-14 14ZM20 44h16" />
  ),
  reached_satisfactory: (
    <path d="M13 43h30M17 38V28h8v10m-3-10v-7h9v17m0-17v-6h9v23M33 15h11" />
  ),
  reached_excellent: (
    <path d="M15 42 28 17l7 14 4-5 7 16H15Zm8-15 5 4 5-5M29 17v-5m0 0h9l-2 2 2 2h-8" />
  ),
  steady_hand: (
    <path d="M14 40h29M17 30l3 3 6-7m3 4 3 3 6-7M21 21h15M21 16h15" />
  ),
  master_penman: (
    <path d="M17 41c2-16 12-28 24-29-1 14-10 24-21 27m-5 6 19-24m-14 13 1-7m5 2 8-2M29 45h12M14 20v-6m-3 3h6" />
  ),
};

export function BadgeIcon({
  type,
  locked = false,
  className,
}: {
  type: BadgeType;
  locked?: boolean;
  className?: string;
}) {
  const palette = locked ? TIER_STYLES[0] : TIER_STYLES[BADGES[type].tier];

  return (
    <svg
      viewBox="0 0 56 56"
      aria-hidden="true"
      focusable="false"
      className={cn(
        "size-11 shrink-0 forced-colors:[&_path]:stroke-[CanvasText] forced-colors:[&_circle]:stroke-[CanvasText]",
        locked && "opacity-75 forced-colors:[&_path]:stroke-[GrayText] forced-colors:[&_circle]:stroke-[GrayText]",
        className
      )}
    >
      <path
        d="M28 3 49 14v28L28 53 7 42V14Z"
        fill={palette.fill}
        stroke={palette.stroke}
        strokeWidth="1.6"
        className="forced-colors:fill-[Canvas]"
      />
      <path
        d="M28 7 45 16v24l-17 9-17-9V16Z"
        fill="none"
        stroke={palette.stroke}
        strokeWidth=".8"
        opacity=".4"
      />
      <g
        fill="none"
        stroke={palette.stroke}
        color={palette.stroke}
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {BADGE_GLYPHS[type]}
      </g>
    </svg>
  );
}
