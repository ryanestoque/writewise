import type { NotificationRow } from "./data";
import { commentThreadHref } from "@/lib/comments/targets";
import { BADGES, type BadgeType } from "@/lib/badges";

const COPY: Record<NotificationRow["type"], string> = {
  activity_assigned: "New handwriting activity assigned",
  due_soon: "Handwriting activity due soon",
  submission_returned: "Teacher requested another practice attempt",
  submission_rejected: "Worksheet photo unclear: Tap for retake tips",
  score_released: "Handwriting assessment ready",
  activity_missing: "Pending worksheet: Ready for submission",
  resubmitted_after_return: "New cursive worksheet submitted",
  comment_posted: "New note on worksheet",
  badge_earned: "New handwriting badge earned",
};

export function notificationCopy(
  type: NotificationRow["type"],
  badgeType?: BadgeType | null,
  studentName = "Your child",
): string {
  if (type === "badge_earned" && badgeType) {
    return `${studentName} earned the ‘${BADGES[badgeType].label}’ badge!`;
  }
  return COPY[type];
}

export function notificationHref(row: NotificationRow, role: "teacher" | "parent"): string {
  if (row.type === "badge_earned" && role === "parent") {
    const params = new URLSearchParams({ child: row.student_id });
    return `/progress?${params}#growth-badges`;
  }
  if (row.type === "comment_posted") {
    if (!row.submission_id) return role === "teacher" ? `/activities/${row.activity_id}` : "/progress";
    return commentThreadHref({ activityId: row.activity_id, studentId: row.student_id, submissionId: row.submission_id }, role);
  }
  if (role === "teacher")
    return row.submission_id
      ? `/activities/${row.activity_id}/submissions/${row.submission_id}`
      : `/activities/${row.activity_id}`;
  const params = new URLSearchParams({ child: row.student_id, activity: row.activity_id });
  if (row.submission_id) params.set("submission", row.submission_id);
  if (row.type === "score_released" && !row.submission_id) params.set("tab", "grades");
  return `/progress?${params}`;
}
