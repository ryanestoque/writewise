import { useQuery } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import { getAuthToken } from "@/lib/supabase/auth-helper";
import { handleApiResponse } from "@/lib/utils/api-error";
import type { components } from "@/types/api";

type AvatarOption = components["schemas"]["AvatarOption"];

// New selectable avatars may follow the launch pool without changing Automatic.
const LAUNCH_AVATAR_COUNT = 16;

function selectCatalog(options: AvatarOption[]) {
  return {
    options,
    launchSlugs: options.slice(0, LAUNCH_AVATAR_COUNT).map(({ slug }) => slug),
    bySlug: new Map(options.map((option) => [option.slug, option])),
  };
}

export function useAvatars() {
  return useQuery({
    queryKey: ["avatar-catalog"],
    staleTime: 60 * 60 * 1000,
    queryFn: async ({ signal }) => {
      const token = await getAuthToken(createClient());
      const response = await fetch("/api/avatars", {
        headers: { Authorization: `Bearer ${token}` },
        signal,
      });
      return handleApiResponse<AvatarOption[]>(response);
    },
    select: selectCatalog,
  });
}
