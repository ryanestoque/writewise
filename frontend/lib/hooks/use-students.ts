import { useQuery, useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import type { components } from "@/types/api";
import { usePortalAccountId } from "@/components/providers";
import { createClient } from "../supabase/client";
import { getAuthToken } from "../supabase/auth-helper";
import { handleApiResponse } from "../utils/api-error";

// Define the basic types based on the schema and API specs
export interface Student {
  id: string;
  full_name: string;
  section: string;
  avatar_id: string;
  section_id?: string | null;
  created_at: string;
  parent_email?: string | null;
  parent_status?: "pending" | "active" | null;
  status?: string; // from parent invitation status if joined
}

export function useStudents() {
  const supabase = createClient();

  return useQuery({
    queryKey: ["students"],
    queryFn: async () => {
      // API_SPEC says list endpoints are direct Supabase reads using supabase-js
      // We're querying the student table, RLS (is_teacher_of_student) should handle filtering
      const { data, error } = await supabase
        .from("student")
        .select(`
          id,
          full_name,
          section,
          avatar_id,
          section_id,
          parent_email,
          parent_status,
          created_at
        `)
        .order("full_name");

      if (error) {
        throw new Error(error.message);
      }

      // Return typed data
      return data as unknown as Student[];
    },
  });
}

// Write mutations (FastAPI)
type StudentCreate = components["schemas"]["StudentCreate"];
type StudentUpdate = components["schemas"]["StudentUpdate"];
type StudentWriteResponse = components["schemas"]["StudentWriteResponse"];

function refreshStudentViews(client: QueryClient) {
  for (const key of ["students", "sections", "dashboard-scores", "submissions"]) {
    void client.invalidateQueries({ queryKey: [key] });
  }
}

export function useCreateStudent() {
  const supabase = createClient();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (studentData: StudentCreate) => {
      const token = await getAuthToken(supabase);

      const response = await fetch("/api/students", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(studentData),
      });

      return handleApiResponse<StudentWriteResponse>(response);
    },
    onSuccess: () => {
      refreshStudentViews(queryClient);
    },
  });
}

export function useUpdateStudent() {
  const supabase = createClient();
  const queryClient = useQueryClient();
  const accountId = usePortalAccountId();

  return useMutation({
    mutationFn: async ({ id, data: updateData }: { id: string; data: StudentUpdate }) => {
      const token = await getAuthToken(supabase);

      const response = await fetch(`/api/students/${id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(updateData),
      });

      return handleApiResponse<StudentWriteResponse>(response);
    },
    onSuccess: (_student, { data }) => {
      refreshStudentViews(queryClient);
      if (data.avatar_id !== undefined && accountId) {
        void queryClient.invalidateQueries({ queryKey: ["student-badges", accountId, "worksheet"] });
      }
    },
  });
}

export function useRemoveStudent() {
  const supabase = createClient();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: string) => {
      const token = await getAuthToken(supabase);

      const response = await fetch(`/api/students/${id}/teacher-link`, {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      await handleApiResponse(response);
      return true;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["students"] });
      queryClient.invalidateQueries({ queryKey: ["sections"] });
    },
  });
}

export function useResendParentInvite() {
  const supabase = createClient();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (studentId: string) => {
      const token = await getAuthToken(supabase);

      const response = await fetch(`/api/students/${studentId}/resend-invite`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
      });

      return handleApiResponse(response);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["students"] });
    },
  });
}
