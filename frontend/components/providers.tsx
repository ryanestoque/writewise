"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createContext, useContext, useState } from "react";
import { Toaster } from "@/components/ui/toast";
import { TooltipProvider } from "@/components/ui/tooltip";

const PortalAccountContext = createContext<string | null>(null);

export function usePortalAccountId() {
  return useContext(PortalAccountContext);
}

export function QueryProvider({
  accountId = null,
  children,
}: { accountId?: string | null; children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 60 * 1000, // 1 minute
          },
        },
      })
  );

  return (
    <QueryClientProvider client={queryClient}>
      <PortalAccountContext.Provider value={accountId}>{children}</PortalAccountContext.Provider>
    </QueryClientProvider>
  );
}

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <QueryProvider>
      <TooltipProvider delay={200} closeDelay={150}>
        {children}
        <Toaster />
      </TooltipProvider>
    </QueryProvider>
  );
}
