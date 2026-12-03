import type { WorkAttempt } from "@/lib/utils/activity-work";
import { useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createClient } from "../supabase/client";
import { getBandFromScore, computeCompositeFromCriteria, type ScoreBand } from "../utils/scoring";
import { extractGuideLines, type GuideLines } from "@/components/shared/guide-line-overlay";
import {
  extractDiagnosticOverlay,
  type DiagnosticOverlayData,
} from "@/components/shared/diagnostic-overlay";
import type { StudentScoreHistoryItem } from "./use-dashboard";
import type { ActivityWorkState } from "./use-activity-work";
import type { ParentNotificationTarget } from "@/lib/notifications/data";
import { notificationKeys } from "@/lib/notifications/query-keys";
import type { Database } from "@/types/database";
import type { components } from "@/types/api";
import { accountRequestSignal, withAccountScope } from "@/lib/supabase/account-scope";
import { handleApiResponse } from "@/lib/utils/api-error";
import {
  extractWritingTipMeasurement,
  type WritingTipMeasurementInput,
} from "../utils/writing-tips";

// --- Types ---

export interface LinkedChild {
  id: string;
  fullName: string;
  avatarId: string;
  section: string;
}

type LinkedChildRow = Pick<
  Database["public"]["Tables"]["student"]["Row"],
  "id" | "full_name" | "section" | "avatar_id"
>;

export interface ChildLatestScores {
  submissionId: string;
  submissionDate: string;
  activityText: string;
  imagePath: string | null;
  scoreSource: "manual" | "calibrated" | "none";
  scores: {
    letter_formation: number | null;
    size_consistency: number | null;
    spacing: number | null;
    slant: number | null;
    baseline_alignment: number | null;
    composite: number | null;
  };
  bands: {
    letter_formation: ScoreBand | null;
    size_consistency: ScoreBand | null;
    spacing: ScoreBand | null;
    slant: ScoreBand | null;
    baseline_alignment: ScoreBand | null;
    composite: ScoreBand | null;
  };
  guideLines: GuideLines | null;
  overlay: DiagnosticOverlayData | null;
  measurement: WritingTipMeasurementInput | null;
  canDelete?: boolean;
}

export interface TakeHomeActivitySubmission {
  submissionId: string;
  status: string;
  rejectionCode: string | null;
  imagePath?: string | null;
  compositeScore: number | null;
  compositeBand: ScoreBand | null;
  canDelete?: boolean;
}

export interface TakeHomeActivity {
  workState: ActivityWorkState | null;
  latestSubmission: TakeHomeActivitySubmission | null;
  title: string;
  instructions: string | null;
  isTakeHome: boolean;
  dueAt: string | null;
  closeAfterDue: boolean;
  attempts: WorkAttempt[];
  id: string;
  targetText: string;
  createdAt: string;
  submission?: TakeHomeActivitySubmission | null;
}

// --- Hooks ---

export function useLinkedChildren(userId: string, badgeTargetChildId?: string) {
  return useQuery({
    queryKey: badgeTargetChildId
      ? ["parent-linked-children", userId, badgeTargetChildId]
      : ["parent-linked-children", userId],
    ...(badgeTargetChildId && { staleTime: 0, refetchOnMount: "always" as const }),
    queryFn: ({ signal }): Promise<LinkedChild[]> => {
      const request = accountRequestSignal(userId, signal);
      return withAccountScope(userId, request, async (caller) => {
        const { data, error } = await caller
          .from("student_parent")
          .select("student:student_id(id, full_name, section, avatar_id)")
          .order("created_at")
          .abortSignal(request);

        if (error) throw new Error(error.message);

        return (data ?? [])
          .map((row) => {
            const nested = Array.isArray(row.student) ? row.student[0] : row.student;
            const student = nested as LinkedChildRow | null;
            if (!student) return null;
            return {
              id: student.id,
              fullName: student.full_name,
              section: student.section,
              avatarId: student.avatar_id,
            };
          })
          .filter((child): child is LinkedChild => child !== null);
      });
    },
  });
}

export function useUpdateChildAvatar(userId: string) {
  const client = useQueryClient();
  const queryKey = ["parent-linked-children", userId];
  const mutationKey = ["student-avatar", userId];
  const isSavingAvatar = useIsMutating({ mutationKey }) > 0;

  const { mutateAsync: saveChildAvatar } = useMutation({
    mutationKey,
    mutationFn: ({ childId, avatarId }: { childId: string; avatarId: string }) => {
      const signal = accountRequestSignal(userId);
      return withAccountScope(userId, signal, async (_caller, token) => {
        const response = await fetch(`/api/students/${childId}/avatar`, {
          method: "PATCH",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ avatar_id: avatarId }),
          signal,
        });
        return handleApiResponse<components["schemas"]["StudentAvatarResponse"]>(response);
      });
    },
    onSuccess: ({ id, avatar_id }) => {
      client.setQueriesData<LinkedChild[]>({ queryKey }, (children) =>
        children?.map((child) => child.id === id ? { ...child, avatarId: avatar_id } : child),
      );
      void client.invalidateQueries({ queryKey });
      void client.invalidateQueries({ queryKey: ["student-badges", userId, "worksheet"] });
    },
  });

  return { saveChildAvatar, isSavingAvatar };
}

export function useChildLatestScores(
  childId: string | null,
  options?: { hasPendingSubmission?: boolean }
) {
  const hasPendingSubmission = options?.hasPendingSubmission ?? false;

  return useQuery<ChildLatestScores | null>({
    queryKey: ["parent-child-latest-scores", childId],
    refetchInterval: (query) => (hasPendingSubmission || query.state.data === null ? 15000 : 60000),
    queryFn: async (): Promise<ChildLatestScores | null> => {
      if (!childId) return null;
      const supabase = createClient();

      const { data, error } = await supabase
        .from("active_submission")
        .select(`
          id,
          created_at,
          status,
          image_path,
          uploader_role,
          activity:activity_id(
            id,
            target_text
          ),
          manual_score(
            letter_formation_band,
            letter_formation_score,
            size_consistency_band,
            size_consistency_score,
            spacing_band,
            spacing_score,
            slant_band,
            slant_score,
            baseline_alignment_band,
            baseline_alignment_score
          ),
          measurement(
            letter_formation_score,
            size_consistency_score,
            spacing_score,
            slant_score,
            baseline_alignment_score,
            composite_score,
            slant_mean,
            slant_std,
            word_spacing_mean,
            word_spacing_std,
            letter_spacing_mean,
            letter_spacing_std,
            baseline_deviation_mean,
            baseline_deviation_std,
            size_consistency_mean,
            size_consistency_std,
            letter_formation_mean,
            letter_formation_std,
            raw_output,
            overlay
          )
        `)
        .eq("student_id", childId)
        .eq("status", "completed")
        .not("released_at", "is", null)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(5);

      if (error) throw new Error(error.message);

      // Find the latest completed submission that has scores
      for (const row of data || []) {
        const m = Array.isArray(row.measurement) ? row.measurement[0] : row.measurement;
        const ms = Array.isArray(row.manual_score) ? row.manual_score[0] : row.manual_score;
        const computedCalibratedComp = computeCompositeFromCriteria(m);
        const hasCalibrated = Boolean(m && (m.composite_score != null || computedCalibratedComp != null));
        if (!hasCalibrated && !ms) continue;

        const rawActivity = Array.isArray(row.activity) ? row.activity[0] : row.activity;
        const isCalibrated = hasCalibrated;

        let scores: ChildLatestScores["scores"];
        let bands: ChildLatestScores["bands"];

        if (isCalibrated) {
          const compScore = m.composite_score != null ? Number(m.composite_score) : computedCalibratedComp;
          scores = {
            letter_formation: m.letter_formation_score != null ? Number(m.letter_formation_score) : null,
            size_consistency: m.size_consistency_score != null ? Number(m.size_consistency_score) : null,
            spacing: m.spacing_score != null ? Number(m.spacing_score) : null,
            slant: m.slant_score != null ? Number(m.slant_score) : null,
            baseline_alignment: m.baseline_alignment_score != null ? Number(m.baseline_alignment_score) : null,
            composite: compScore,
          };
          bands = {
            letter_formation: getBandFromScore(scores.letter_formation),
            size_consistency: getBandFromScore(scores.size_consistency),
            spacing: getBandFromScore(scores.spacing),
            slant: getBandFromScore(scores.slant),
            baseline_alignment: getBandFromScore(scores.baseline_alignment),
            composite: getBandFromScore(scores.composite),
          };
        } else if (ms) {
          const lfScore = ms.letter_formation_score != null ? Number(ms.letter_formation_score) : null;
          const scScore = ms.size_consistency_score != null ? Number(ms.size_consistency_score) : null;
          const spScore = ms.spacing_score != null ? Number(ms.spacing_score) : null;
          const slScore = ms.slant_score != null ? Number(ms.slant_score) : null;
          const baScore = ms.baseline_alignment_score != null ? Number(ms.baseline_alignment_score) : null;
          const compScore =
            lfScore !== null && scScore !== null && spScore !== null && slScore !== null && baScore !== null
              ? (lfScore + scScore + spScore + slScore + baScore) / 5
              : null;

          scores = {
            letter_formation: lfScore,
            size_consistency: scScore,
            spacing: spScore,
            slant: slScore,
            baseline_alignment: baScore,
            composite: compScore,
          };
          bands = {
            letter_formation: ms.letter_formation_band ?? null,
            size_consistency: ms.size_consistency_band ?? null,
            spacing: ms.spacing_band ?? null,
            slant: ms.slant_band ?? null,
            baseline_alignment: ms.baseline_alignment_band ?? null,
            composite: compScore !== null ? getBandFromScore(compScore) : null,
          };
        } else {
          continue;
        }

        return {
          submissionId: row.id,
          submissionDate: row.created_at,
          activityText: (rawActivity as { target_text: string } | null)?.target_text || "Handwriting Activity",
          imagePath: (row.image_path as string) || null,
          scoreSource: isCalibrated ? "calibrated" : "manual",
          scores,
          bands,
          guideLines: extractGuideLines(m),
          overlay: extractDiagnosticOverlay(m),
          measurement: extractWritingTipMeasurement(m as Record<string, unknown> | null),
          canDelete: row.uploader_role === "parent" && !ms,
        };
      }

      return null;
    },
    enabled: !!childId,
  });
}

export function useParentNotificationWork(userId: string, target: ParentNotificationTarget | null) {
  type Activity = Pick<Database["public"]["Tables"]["activity"]["Row"],
    "id" | "title" | "target_text" | "instructions" | "is_take_home" | "is_archived" | "due_at" | "close_after_due">;
  const history = useChildScoreHistory(target?.submissionId ? target.childId : null,
    target?.submissionId ? { activityId: target.activityId, submissionId: target.submissionId, accountId: userId } : undefined);
  const meta = useQuery({
    queryKey: [...notificationKeys.account(userId), "work", target?.childId, target?.activityId, target?.submissionId],
    enabled: !!target,
    refetchOnMount: "always",
    refetchInterval: 15_000,
    queryFn: async ({ signal }) => {
      if (!target) return null;
      const supabase = createClient();
      const [activity, work, assigned] = await Promise.all([
        supabase.from("activity").select("id,title,target_text,instructions,is_take_home,is_archived,due_at,close_after_due")
          .eq("id", target.activityId).abortSignal(signal).maybeSingle(),
        supabase.from("activity_work_state").select("*").eq("activity_id", target.activityId)
          .eq("student_id", target.childId).abortSignal(signal).maybeSingle(),
        supabase.rpc("is_assigned", { target_activity_id: target.activityId, target_student_id: target.childId }).abortSignal(signal),
      ]);
      if (activity.error) throw activity.error;
      if (work.error) throw work.error;
      if (assigned.error) throw assigned.error;
      return { activity: activity.data as Activity | null, work: work.data as ActivityWorkState | null,
        assigned: Boolean(assigned.data) };
    },
  });
  const retry = () => { void meta.refetch(); if (target?.submissionId) void history.refetch(); };
  if (!target) return { status: "unavailable" as const, retry };
  if (meta.isError || (target.submissionId && history.isError)) return { status: "error" as const, retry };
  if (!meta.isFetchedAfterMount || (target.submissionId && !history.isFetchedAfterMount))
    return { status: "loading" as const, retry };
  const item = target.submissionId ? history.data?.find((row) =>
    row.submissionId === target.submissionId && row.activityId === target.activityId) ?? null : null;
  if (!meta.data?.activity || !meta.data.work || (target.submissionId && !item))
    return { status: "unavailable" as const, retry };
  return { status: "ready" as const, retry, activity: meta.data.activity,
    work: meta.data.work, assigned: meta.data.assigned, item };
}

export function useSubmissionDiagnostics(submissionId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ["submission-diagnostics", submissionId],
    enabled: Boolean(submissionId) && enabled,
    staleTime: 5 * 60 * 1000,
    queryFn: async ({ signal }) => {
      if (!submissionId) return null;
      const supabase = createClient();
      const { data, error } = await supabase
        .from("measurement")
        .select(
          "raw_output, overlay, slant_mean, slant_std, word_spacing_mean, word_spacing_std, letter_spacing_mean, letter_spacing_std, baseline_deviation_mean, baseline_deviation_std, size_consistency_mean, size_consistency_std, letter_formation_mean, letter_formation_std"
        )
        .eq("submission_id", submissionId)
        .abortSignal(signal)
        .maybeSingle();
      if (error) throw new Error(error.message);
      if (!data) return { guideLines: null, overlay: null, measurement: null };
      return {
        guideLines: extractGuideLines(data),
        overlay: extractDiagnosticOverlay(data),
        measurement: extractWritingTipMeasurement(data as Record<string, unknown>),
      };
    },
  });
}

export function useChildScoreHistory(childId: string | null,
  target?: { activityId: string; submissionId: string; accountId: string }) {
  return useQuery<StudentScoreHistoryItem[]>({
    queryKey: target ? [...notificationKeys.account(target.accountId), "work-attempt", childId,
      target.activityId, target.submissionId] : ["parent-child-score-history", childId],
    refetchInterval: (query) => {
      if (target) return 15000;
      const rows = query.state.data;
      const hasPending = rows?.some(
        (row) =>
          row.isActiveAttempt &&
          (row.status === "processing" || (row.status === "completed" && !row.releasedAt))
      );
      return hasPending ? 15000 : 60000;
    },
    refetchOnMount: target ? "always" : true,
    queryFn: async ({ signal }): Promise<StudentScoreHistoryItem[]> => {
      if (!childId) return [];
      const supabase = createClient();
      const measurementSelect = target
        ? `
            letter_formation_score,
            size_consistency_score,
            spacing_score,
            slant_score,
            baseline_alignment_score,
            composite_score,
            slant_mean,
            slant_std,
            word_spacing_mean,
            word_spacing_std,
            letter_spacing_mean,
            letter_spacing_std,
            baseline_deviation_mean,
            baseline_deviation_std,
            size_consistency_mean,
            size_consistency_std,
            letter_formation_mean,
            letter_formation_std,
            raw_output,
            overlay
          `
        : `
            letter_formation_score,
            size_consistency_score,
            spacing_score,
            slant_score,
            baseline_alignment_score,
            composite_score
          `;

      let historyQuery = supabase
        .from("submission")
        .select(`
          id,
          created_at,
          status,
          image_path,
          uploader_role,
          released_at, returned_at, return_reason, return_note,
          activity:activity_id(
            id,
            target_text,
            is_take_home
          ),
          manual_score(
            letter_formation_band,
            letter_formation_score,
            size_consistency_band,
            size_consistency_score,
            spacing_band,
            spacing_score,
            slant_band,
            slant_score,
            baseline_alignment_band,
            baseline_alignment_score
          ),
          measurement(${measurementSelect})
        `)
        .eq("student_id", childId)
        .order("created_at", { ascending: true }).order("id", { ascending: true }).abortSignal(signal);
      if (target) historyQuery = historyQuery.eq("activity_id", target.activityId).eq("id", target.submissionId);
      const [historyResult, activeResult] = await Promise.all([historyQuery,
        supabase.from("active_submission").select("id").eq("student_id", childId).abortSignal(signal),
      ]);

      const { data, error } = historyResult;
      if (activeResult.error) throw activeResult.error;
      const activeIds = new Set((activeResult.data ?? []).map((row) => row.id));

      if (error) throw new Error(error.message);

      const history: StudentScoreHistoryItem[] = [];

      for (const row of data || []) {
        const rawMeasurement = Array.isArray(row.measurement) ? row.measurement[0] : row.measurement;
        const rawManual = Array.isArray(row.manual_score) ? row.manual_score[0] : row.manual_score;
        const rawActivity = Array.isArray(row.activity) ? row.activity[0] : row.activity;

        const computedCalibratedComp = computeCompositeFromCriteria(rawMeasurement);
        const isCalibrated = Boolean(rawMeasurement && (rawMeasurement.composite_score != null || computedCalibratedComp != null));

        let lfScore: number | null = null;
        let scScore: number | null = null;
        let spScore: number | null = null;
        let slScore: number | null = null;
        let baScore: number | null = null;
        let compScore: number | null = null;

        let lfBand: ScoreBand | null = null;
        let scBand: ScoreBand | null = null;
        let spBand: ScoreBand | null = null;
        let slBand: ScoreBand | null = null;
        let baBand: ScoreBand | null = null;

        if (isCalibrated) {
          lfScore = rawMeasurement.letter_formation_score != null ? Number(rawMeasurement.letter_formation_score) : null;
          scScore = rawMeasurement.size_consistency_score != null ? Number(rawMeasurement.size_consistency_score) : null;
          spScore = rawMeasurement.spacing_score != null ? Number(rawMeasurement.spacing_score) : null;
          slScore = rawMeasurement.slant_score != null ? Number(rawMeasurement.slant_score) : null;
          baScore = rawMeasurement.baseline_alignment_score != null ? Number(rawMeasurement.baseline_alignment_score) : null;
          compScore = rawMeasurement.composite_score != null ? Number(rawMeasurement.composite_score) : computedCalibratedComp;
          lfBand = getBandFromScore(lfScore);
          scBand = getBandFromScore(scScore);
          spBand = getBandFromScore(spScore);
          slBand = getBandFromScore(slScore);
          baBand = getBandFromScore(baScore);
        } else if (rawManual) {
          lfScore = rawManual.letter_formation_score != null ? Number(rawManual.letter_formation_score) : null;
          scScore = rawManual.size_consistency_score != null ? Number(rawManual.size_consistency_score) : null;
          spScore = rawManual.spacing_score != null ? Number(rawManual.spacing_score) : null;
          slScore = rawManual.slant_score != null ? Number(rawManual.slant_score) : null;
          baScore = rawManual.baseline_alignment_score != null ? Number(rawManual.baseline_alignment_score) : null;
          lfBand = rawManual.letter_formation_band ?? null;
          scBand = rawManual.size_consistency_band ?? null;
          spBand = rawManual.spacing_band ?? null;
          slBand = rawManual.slant_band ?? null;
          baBand = rawManual.baseline_alignment_band ?? null;
          if (lfScore !== null && scScore !== null && spScore !== null && slScore !== null && baScore !== null) {
            compScore = (lfScore + scScore + spScore + slScore + baScore) / 5;
          }
        }

        const compBand = compScore !== null ? getBandFromScore(compScore) : null;

        history.push({
          status: row.status,
          isActiveAttempt: activeIds.has(row.id),
          releasedAt: row.released_at,
          returnedAt: row.returned_at,
          returnReason: row.return_reason,
          returnNote: row.return_note,
          submissionId: row.id,
          submissionDate: row.created_at,
          activityId: (rawActivity as { id: string } | null)?.id || "",
          targetText: (rawActivity as { target_text: string } | null)?.target_text || "Handwriting Activity",
          isTakeHome: Boolean((rawActivity as { is_take_home?: boolean } | null)?.is_take_home),
          imagePath: (row.image_path as string) || null,
          scoreSource: isCalibrated ? "calibrated" : rawManual ? "manual" : "none",
          compositeScore: compScore,
          compositeBand: compBand,
          scores: {
            letter_formation: lfScore,
            size_consistency: scScore,
            spacing: spScore,
            slant: slScore,
            baseline_alignment: baScore,
          },
          bands: {
            letter_formation: lfBand,
            size_consistency: scBand,
            spacing: spBand,
            slant: slBand,
            baseline_alignment: baBand,
          },
          guideLines: target ? extractGuideLines(rawMeasurement) : undefined,
          overlay: target ? extractDiagnosticOverlay(rawMeasurement) : undefined,
          measurement: target
            ? extractWritingTipMeasurement(rawMeasurement as Record<string, unknown> | null)
            : undefined,
          canDelete: row.uploader_role === "parent" && !rawManual,
        });
      }

      return history;
    },
    enabled: !!childId,
  });
}

export function useTakeHomeActivities(childId: string | null) {
  return useQuery({
    queryKey: ["parent-take-home-activities", childId],
    queryFn: async (): Promise<TakeHomeActivity[]> => {
      if (!childId) return [];
      const supabase = createClient();

      // 1. Fetch teacher(s) and student section in parallel
      const [teacherRes, childRes] = await Promise.all([
        supabase.from("teacher_student").select("teacher_id").eq("student_id", childId),
        supabase.from("student").select("section_id").eq("id", childId).single(),
      ]);

      if (teacherRes.error) throw new Error(teacherRes.error.message);
      if (childRes.error) throw childRes.error;

      const teacherIds = (teacherRes.data || []).map((t) => t.teacher_id);
      if (teacherIds.length === 0) return [];

      // 2. Scope targets to this child before reading activities. RLS alone is a sibling union.
      const match = childRes.data.section_id
        ? `student_id.eq.${childId},section_id.eq.${childRes.data.section_id}`
        : `student_id.eq.${childId}`;
      const { data: targets, error: targetsError } = await supabase.from("activity_assignment")
        .select("activity_id").or(match);
      if (targetsError) throw targetsError;
      const assignedIds = [...new Set((targets ?? []).map((t) => t.activity_id))];
      if (!assignedIds.length) return [];

      // 3. Both assigned modes are visible; only take-home allows parent uploads.
      const { data: activitiesData, error } = await supabase
        .from("activity")
        .select("id, title, instructions, target_text, is_take_home, due_at, close_after_due, created_at, created_by")
        .in("id", assignedIds)
        .eq("is_archived", false)
        .in("created_by", teacherIds)
        .order("created_at", { ascending: false }).order("id", { ascending: false });

      if (error) throw new Error(error.message);
      if (!activitiesData || activitiesData.length === 0) return [];

      const activityIds = activitiesData.map((a) => a.id);

      // 4. Fetch work states and submissions in parallel
      const [workResult, subsResult] = await Promise.all([
        supabase
          .from("activity_work_state")
          .select("*")
          .eq("student_id", childId)
          .in("activity_id", activityIds),
        supabase
          .from("submission")
          .select(`
            id,
            activity_id,
            status,
            rejection_code,
            image_path,
            created_at,
            uploader_role,
            released_at,
            manual_score(id),
            measurement(
              composite_score,
              letter_formation_score,
              size_consistency_score,
              spacing_score,
              slant_score,
              baseline_alignment_score
            )
          `)
          .eq("student_id", childId)
          .in("activity_id", activityIds)
          .order("created_at", { ascending: false }).order("id", { ascending: false }),
      ]);

      if (workResult.error) throw workResult.error;
      if (subsResult.error) throw subsResult.error;

      const workByActivity = new Map((workResult.data as ActivityWorkState[] ?? [])
        .map((row) => [row.activity_id, row]));

      const submissionsMap: Record<string, TakeHomeActivitySubmission> = {};
      const submissionsById = new Map<string, TakeHomeActivitySubmission>();
      const attemptsMap: Record<string, WorkAttempt[]> = {};
      const subsData = subsResult.data;
      if (subsData) {
        for (const sub of subsData) {
          (attemptsMap[sub.activity_id] ??= []).push({ id: sub.id, status: sub.status, created_at: sub.created_at });
          // Since sorted created_at desc, the first time we see an activity_id is the latest
          const isReleased = Boolean(sub.released_at) || workByActivity.get(sub.activity_id)?.work_status === "Released";
          const m = Array.isArray(sub.measurement) ? sub.measurement[0] : sub.measurement;
          const rawScore = m?.composite_score != null
            ? Number(m.composite_score)
            : computeCompositeFromCriteria(m);
          const compositeScore = isReleased ? rawScore : null;
          const hasManualScore = Array.isArray(sub.manual_score)
            ? sub.manual_score.length > 0
            : !!sub.manual_score;
          const model: TakeHomeActivitySubmission = {
            submissionId: sub.id,
            status: sub.status,
            rejectionCode: sub.rejection_code,
            imagePath: sub.image_path,
            compositeScore,
            compositeBand: compositeScore != null ? getBandFromScore(compositeScore) : null,
            canDelete: sub.uploader_role === "parent" && !hasManualScore,
          };
          submissionsById.set(sub.id, model);
          submissionsMap[sub.activity_id] ??= model;
        }
      }

      return activitiesData.map((row) => ({
        id: row.id,
        title: row.title, instructions: row.instructions, isTakeHome: row.is_take_home,
        dueAt: workByActivity.get(row.id)?.effective_due_at ?? row.due_at,
        workState: workByActivity.get(row.id) ?? null,
        closeAfterDue: row.close_after_due, attempts: attemptsMap[row.id] ?? [],
        targetText: row.target_text,
        createdAt: row.created_at,
        latestSubmission: submissionsMap[row.id] ?? null,
        submission: submissionsById.get(workByActivity.get(row.id)?.active_submission_id ?? "")
          ?? submissionsMap[row.id] ?? null,
      }));
    },
    enabled: !!childId,
    // Auto-poll every 3s if any activity submission is currently processing
    refetchInterval: (query) => {
      const data = query.state.data;
      const hasProcessing = data?.some((a) => a.latestSubmission?.status === "processing");
      return hasProcessing ? 3000 : 60000;
    },
  });
}

export function useChildSubmissionForActivity(
  childId: string | null,
  activityId: string
) {
  return useQuery({
    queryKey: ["parent-child-submission", childId, activityId],
    queryFn: async (): Promise<TakeHomeActivitySubmission | null> => {
      if (!childId || !activityId) return null;
      const supabase = createClient();

      const { data: work, error: workError } = await supabase.from("activity_work_state")
        .select("active_submission_id,latest_submission_id").eq("student_id", childId)
        .eq("activity_id", activityId).maybeSingle();
      if (workError) throw workError;
      const submissionId = work?.active_submission_id ?? work?.latest_submission_id;
      if (!submissionId) return null;

      const { data, error } = await supabase
        .from("submission")
        .select(`
          id,
          status,
          rejection_code,
          uploader_role,
          manual_score(id),
          measurement(
            composite_score,
            letter_formation_score,
            size_consistency_score,
            spacing_score,
            slant_score,
            baseline_alignment_score
          )
        `)
        .eq("student_id", childId)
        .eq("activity_id", activityId)
        .eq("id", submissionId)
        .limit(1);

      if (error) throw new Error(error.message);

      if (!data || data.length === 0) return null;

      const row = data[0];
      const m = Array.isArray(row.measurement) ? row.measurement[0] : row.measurement;
      const compositeScore = m?.composite_score != null
        ? Number(m.composite_score)
        : computeCompositeFromCriteria(m);
      const hasManualScore = Array.isArray(row.manual_score)
        ? row.manual_score.length > 0
        : !!row.manual_score;

      return {
        submissionId: row.id as string,
        status: row.status as string,
        rejectionCode: row.rejection_code as string | null,
        compositeScore,
        compositeBand: getBandFromScore(compositeScore),
        canDelete: row.uploader_role === "parent" && !hasManualScore,
      };
    },
    enabled: !!childId && !!activityId,
    // Auto-poll every 3s if submission is currently processing
    refetchInterval: (query) => {
      return query.state.data?.status === "processing" ? 3000 : false;
    },
  });
}
