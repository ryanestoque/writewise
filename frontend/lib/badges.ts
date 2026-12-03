import type { Database } from "@/types/database";

export type BadgeType = Database["public"]["Enums"]["badge_type"];
export type StudentBadge = Database["public"]["Tables"]["student_badge"]["Row"];
export type BorderTier = 0 | 1 | 2 | 3 | 4 | 5;

export const BADGES: Record<BadgeType, { label: string; tier: BorderTier; requirement: string }> = {
  first_steps: {
    label: "First Steps",
    tier: 1,
    requirement: "Have your teacher release the score for a counted worksheet.",
  },
  first_improvement: {
    label: "First Improvement",
    tier: 2,
    requirement: "Earn a higher overall score than on your previous counted worksheet.",
  },
  on_a_roll: {
    label: "On a Roll",
    tier: 2,
    requirement: "Improve your overall score three times in a row across four counted worksheets.",
  },
  well_rounded: {
    label: "Well-Rounded",
    tier: 2,
    requirement: "Improve in at least three skills compared with your previous counted worksheet.",
  },
  clean_sweep: {
    label: "Clean Sweep",
    tier: 3,
    requirement: "Improve in all five skills compared with your previous counted worksheet.",
  },
  reached_developing: {
    label: "Reached Developing",
    tier: 3,
    requirement: "Move from Needs Improvement into Developing on a counted worksheet.",
  },
  reached_satisfactory: {
    label: "Reached Satisfactory",
    tier: 3,
    requirement: "Move up into Satisfactory on a counted worksheet.",
  },
  reached_excellent: {
    label: "Reached Excellent",
    tier: 4,
    requirement: "Move up into Excellent on a counted worksheet.",
  },
  steady_hand: {
    label: "Steady Hand",
    tier: 4,
    requirement: "Score Satisfactory or higher on three counted worksheets in a row.",
  },
  master_penman: {
    label: "Master Penman",
    tier: 5,
    requirement: "Score Excellent on three counted worksheets in a row.",
  },
};

export const BADGE_TYPES = Object.keys(BADGES) as BadgeType[];

export const BORDER_NAMES = ["Default", "Starter", "Growing", "Strong", "Outstanding", "Mastery"];

export function getBorderTier(badgeTypes: readonly BadgeType[]): BorderTier {
  return badgeTypes.reduce<BorderTier>(
    (tier, badgeType) => (BADGES[badgeType].tier > tier ? BADGES[badgeType].tier : tier),
    0
  );
}
