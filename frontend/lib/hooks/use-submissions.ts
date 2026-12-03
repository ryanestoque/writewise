import { useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { createClient } from "../supabase/client";
import { getAuthToken } from "../supabase/auth-helper";
import { handleApiResponse, ApiError } from "../utils/api-error";
import { invalidateWorkQueries } from "./use-activity-work";
import { clearDeletedSubmissionComments } from "@/lib/comments/invalidation";

export type ScoreBand =
  | "needs_improvement"
  | "developing"
  | "satisfactory"
  | "excellent";

export interface ManualScore {
  letter_formation_band: ScoreBand;
  letter_formation_score?: number | null;
  size_consistency_band: ScoreBand;
  size_consistency_score?: number | null;
  spacing_band: ScoreBand | null;
  spacing_score?: number | null;
  slant_band: ScoreBand;
  slant_score?: number | null;
  baseline_alignment_band: ScoreBand;
  baseline_alignment_score?: number | null;
}

export interface ManualScorePayload {
  letter_formation_band: ScoreBand;
  size_consistency_band: ScoreBand;
  spacing_band: ScoreBand | null;
  slant_band: ScoreBand;
  baseline_alignment_band: ScoreBand;
}

export interface Submission {
  id: string;
  activity_id: string;
  student_id: string;
  image_path: string;
  status: "processing" | "completed" | "rejected" | "returned";
  released_at: string | null;
  returned_at: string | null;
  returned_by: string | null;
  return_reason: string | null;
  return_note: string | null;
  uploader_id: string;
  uploader_role: "teacher" | "parent";
  rejection_code: string | null;
  rejection_details?: string | Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
  student: {
    full_name: string;
    avatar_id: string;
  };
  activity?: {
    target_text?: string;
  } | null;
  measurement?: {
    composite_score: number | null;
    letter_formation_score: number | null;
    size_consistency_score: number | null;
    spacing_score: number | null;
    slant_score: number | null;
    baseline_alignment_score: number | null;
    slant_mean: number | null;
    slant_std: number | null;
    word_spacing_mean: number | null;
    word_spacing_std: number | null;
    letter_spacing_mean: number | null;
    letter_spacing_std: number | null;
    baseline_deviation_mean: number | null;
    baseline_deviation_std: number | null;
    size_consistency_mean: number | null;
    size_consistency_std: number | null;
    letter_formation_mean: number | null;
    letter_formation_std: number | null;
    raw_output?: Record<string, unknown> | null;
    overlay?: Record<string, unknown> | null;
  } | null;
  manual_score?: ManualScore | null;
}

export function useSubmissions(activityId: string) {
  const supabase = createClient();

  return useQuery({
    queryKey: ["submissions", activityId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("submission")
        .select(
          `id, activity_id, student_id, image_path, status, uploader_id,
           uploader_role, rejection_code, rejection_details, created_at, updated_at,
           released_at, returned_at, returned_by, return_reason, return_note,
           student:student_id(full_name, avatar_id),
           activity:activity_id(target_text),
           measurement(
             composite_score, letter_formation_score, size_consistency_score,
             spacing_score, slant_score, baseline_alignment_score,
             slant_mean, slant_std, word_spacing_mean, word_spacing_std,
             letter_spacing_mean, letter_spacing_std, baseline_deviation_mean,
             baseline_deviation_std, size_consistency_mean, size_consistency_std,
             letter_formation_mean, letter_formation_std, raw_output, overlay
           ),
           manual_score(
             letter_formation_band, letter_formation_score,
             size_consistency_band, size_consistency_score,
             spacing_band, spacing_score,
             slant_band, slant_score,
             baseline_alignment_band, baseline_alignment_score
           )`
        )
        .eq("activity_id", activityId)
        .order("created_at", { ascending: false });

      if (error) {
        throw new Error(error.message);
      }

      return (data || []).map((row: Record<string, unknown>) => ({
        ...row,
        activity: Array.isArray(row.activity)
          ? row.activity[0] ?? null
          : (row.activity ?? null),
        measurement: Array.isArray(row.measurement)
          ? row.measurement[0] ?? null
          : (row.measurement ?? null),
        manual_score: Array.isArray(row.manual_score)
          ? row.manual_score[0] ?? null
          : (row.manual_score ?? null),
      })) as unknown as Submission[];
    },
    enabled: !!activityId,
  });
}


export function useUploadSubmission() {
  const supabase = createClient();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      image,
      activityId,
      studentId,
      bypassTextCheck = false,
    }: {
      image: File;
      activityId: string;
      studentId: string;
      bypassTextCheck?: boolean;
    }) => {
      const token = await getAuthToken(supabase);

      const formData = new FormData();
      formData.append("image", image);
      formData.append("activity_id", activityId);
      formData.append("student_id", studentId);
      if (bypassTextCheck) {
        formData.append("bypass_text_check", "true");
      }

      // No Content-Type header — let the browser set multipart/form-data
      // with the correct boundary automatically.
      let response: Response;
      try {
        response = await fetch("/api/submissions", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
          },
          body: formData,
        });
      } catch (networkErr) {
        throw new ApiError({
          code: "NETWORK_ERROR",
          message:
            networkErr instanceof Error && networkErr.name === "AbortError"
              ? "Upload timed out. Please try again."
              : "Unable to reach the server. Please check your internet connection or dev tunnel.",
          details: {
            originalError: networkErr instanceof Error ? networkErr.message : String(networkErr),
          },
        });
      }

      return handleApiResponse(response);
    },
    onSuccess: () => invalidateWorkQueries(queryClient),
    onError: (error) => {
      if (error instanceof ApiError && typeof error.details?.submission_id === "string") {
        invalidateWorkQueries(queryClient);
      }
    },
  });
}

export function useSubmissionImageUrl(imagePath: string | null) {
  const supabase = createClient();

  return useQuery({
    queryKey: ["submission-image", imagePath],
    queryFn: async () => {
      if (!imagePath) return null;

      const { data, error } = await supabase.storage
        .from("submission-images")
        .createSignedUrl(imagePath, 3600); // 1-hour signed URL

      if (error) {
        throw new Error(error.message);
      }

      return data.signedUrl;
    },
    enabled: !!imagePath,
    // Cache for 30 minutes — well within the 1-hour signing window
    staleTime: 30 * 60 * 1000,
  });
}

export function useSubmissionImageUrls(imagePaths: (string | null | undefined)[]) {
  const supabase = createClient();
  const validPaths = useMemo(
    () => Array.from(new Set(imagePaths.filter((p): p is string => Boolean(p)))),
    [imagePaths]
  );
  const cacheKey = useMemo(() => [...validPaths].sort().join(","), [validPaths]);

  return useQuery({
    queryKey: ["submission-images-batch", cacheKey],
    queryFn: async (): Promise<Map<string, string>> => {
      const urlMap = new Map<string, string>();
      if (validPaths.length === 0) return urlMap;

      const { data, error } = await supabase.storage
        .from("submission-images")
        .createSignedUrls(validPaths, 3600);

      if (error) {
        throw new Error(error.message);
      }

      for (const item of data ?? []) {
        if (item.path && item.signedUrl) {
          urlMap.set(item.path, item.signedUrl);
        }
      }

      return urlMap;
    },
    enabled: validPaths.length > 0,
    staleTime: 30 * 60 * 1000,
  });
}

export function useSubmitManualScore() {
  const supabase = createClient();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      submissionId,
      scores,
    }: {
      submissionId: string;
      scores: ManualScorePayload;
    }) => {
      const token = await getAuthToken(supabase);

      const response = await fetch(`/api/submissions/${submissionId}/manual-score`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(scores),
      });

      return handleApiResponse(response);
    },
    onSuccess: () => invalidateWorkQueries(queryClient),
  });
}

export function useDeleteSubmission() {
  const supabase = createClient();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (submissionId: string) => {
      const token = await getAuthToken(supabase);

      const response = await fetch(`/api/submissions/${submissionId}`, {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      try {
        return await handleApiResponse<{ id: string; deleted: boolean }>(response);
      } catch (error) {
        if (error instanceof ApiError && error.code === "SUBMISSION_ALREADY_GRADED") {
          throw new ApiError({ code: error.code,
            message: "That worksheet cannot be deleted right now. Refresh to see available actions.", details: {} });
        }
        throw error;
      }
    },
    onError: (error) => {
      if (error instanceof ApiError && error.code === "SUBMISSION_ALREADY_GRADED") invalidateWorkQueries(queryClient);
    },
    onSuccess: async result => {
      await clearDeletedSubmissionComments(queryClient, [result.id]);
      invalidateWorkQueries(queryClient);
    },
  });
}

export function useBatchDeleteSubmissions() {

  const supabase = createClient();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (submissionIds: string[]) => {
      const token = await getAuthToken(supabase);

      const response = await fetch("/api/submissions/batch-delete", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ submission_ids: submissionIds }),
      });

      return handleApiResponse<{ deleted_count: number; deleted_ids: string[] }>(
        response
      );
    },
    onSuccess: async result => {
      await clearDeletedSubmissionComments(queryClient, result.deleted_ids);
      invalidateWorkQueries(queryClient);
    },
  });
}
