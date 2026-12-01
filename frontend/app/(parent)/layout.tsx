import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { ParentPortalProvider } from "@/components/parent-portal-provider";
import { QueryProvider } from "@/components/providers";
import { ParentPortalPageSkeleton } from "@/components/parent/parent-portal-skeletons";
import { Suspense } from "react";

export default async function ParentLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // Middleware should have caught this, but guard defensively
  if (!user) {
    redirect("/login");
  }

  // Fetch parent profile name
  const { data: parentProfile } = await supabase
    .from("parent")
    .select("full_name")
    .eq("id", user.id)
    .single();

  const fullName =
    parentProfile?.full_name ||
    (user.user_metadata?.full_name as string) ||
    user.email ||
    "Parent";
  const email = user.email || "";

  return (
    <Suspense fallback={<ParentPortalPageSkeleton includeTopNavPlaceholder />}>
      <QueryProvider key={user.id} accountId={user.id}>
        <ParentPortalProvider user={{ id: user.id, fullName, email }}>
          {children}
        </ParentPortalProvider>
      </QueryProvider>
    </Suspense>
  );
}
