export function resolveAvatarSlug(
  avatarId: string,
  studentId: string,
  orderedLaunchSlugs: readonly string[],
): string | undefined {
  if (avatarId !== "auto") return avatarId;
  if (!studentId || orderedLaunchSlugs.length === 0) return undefined;

  // FNV-1a over the canonical UUID text. Keep this stable across portals.
  let hash = 0x811c9dc5;
  for (let index = 0; index < studentId.length; index++) {
    hash = Math.imul(hash ^ studentId.charCodeAt(index), 0x01000193);
  }
  return orderedLaunchSlugs[(hash >>> 0) % orderedLaunchSlugs.length];
}
