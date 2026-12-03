import { useQuery } from "@tanstack/react-query";
import type { StudentBadge } from "@/lib/badges";
import { accountRequestSignal, withAccountScope } from "@/lib/supabase/account-scope";

// At most ten awards per student keeps each batch within the Data API row limit.
const BATCH_SIZE = 100;

export function useStudentBadges(accountId: string | null, studentIds: readonly string[]) {
  const ids = [...new Set(studentIds)].sort();
  return useQuery({
    queryKey: ["student-badges", accountId, ids],
    enabled: Boolean(accountId && ids.length),
    queryFn: ({ signal }) => {
      const request = accountRequestSignal(accountId!, signal);
      return withAccountScope(accountId!, request, async (caller) => {
        const grouped: Record<string, StudentBadge[]> = {};
        for (let offset = 0; offset < ids.length; offset += BATCH_SIZE) {
          const { data, error } = await caller
            .from("student_badge")
            .select("*")
            .in("student_id", ids.slice(offset, offset + BATCH_SIZE))
            .order("earned_at", { ascending: true })
            .abortSignal(request);
          if (error) throw error;
          for (const award of data) {
            (grouped[award.student_id] ??= []).push(award);
          }
        }
        return grouped;
      });
    },
  });
}

export function useWorksheetBadgeAwards(
  accountId: string | null,
  submissionId: string | undefined,
  enabled: boolean,
) {
  return useQuery({
    queryKey: ["student-badges", accountId, "worksheet", submissionId],
    enabled: Boolean(enabled && submissionId && accountId),
    queryFn: ({ signal }) => {
      const request = accountRequestSignal(accountId!, signal);
      return withAccountScope(accountId!, request, async (caller) => {
        const { data, error } = await caller.from("student_badge")
          .select(`
            id, badge_type, student_id,
            student:student!student_badge_student_id_fkey(
              avatar_id, awards:student_badge!student_badge_student_id_fkey(badge_type)
            ),
            published:submission!student_badge_triggered_by_submission_id_fkey!inner(released_at)
          `)
          .eq("triggered_by_submission_id", submissionId!)
          .not("published.released_at", "is", null)
          .eq("published.status", "completed")
          .order("earned_at")
          .order("badge_type")
          .abortSignal(request);
        if (error) throw error;
        return data;
      });
    },
  });
}
