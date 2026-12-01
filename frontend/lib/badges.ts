import type { Database } from "@/types/database";

export type BadgeType = Database["public"]["Enums"]["badge_type"];
export type StudentBadge = Database["public"]["Tables"]["student_badge"]["Row"];
export type BorderTier = 0 | 1 | 2 | 3 | 4 | 5;

export const BADGES = {
  first_steps: { label: "First Steps", tier: 1 },
  first_improvement: { label: "First Improvement", tier: 2 },
  on_a_roll: { label: "On a Roll", tier: 2 },
  well_rounded: { label: "Well-Rounded", tier: 2 },
  clean_sweep: { label: "Clean Sweep", tier: 3 },
  reached_developing: { label: "Reached Developing", tier: 3 },
  reached_satisfactory: { label: "Reached Satisfactory", tier: 3 },
  reached_excellent: { label: "Reached Excellent", tier: 4 },
  steady_hand: { label: "Steady Hand", tier: 4 },
  master_penman: { label: "Master Penman", tier: 5 },
} as const satisfies Record<BadgeType, { label: string; tier: BorderTier }>;

export const BORDER_NAMES = ["Default", "Starter", "Growing", "Strong", "Outstanding", "Mastery"];

export function getBorderTier(badgeTypes: readonly BadgeType[]): BorderTier {
  return badgeTypes.reduce<BorderTier>(
    (tier, badgeType) => (BADGES[badgeType].tier > tier ? BADGES[badgeType].tier : tier),
    0
  );
}
