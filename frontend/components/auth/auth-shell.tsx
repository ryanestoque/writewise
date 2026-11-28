import * as React from "react";
import Link from "next/link";
import { HandwritingGuidelineBackground } from "@/components/auth/handwriting-guideline-background";
import { AuthBackNav } from "@/components/auth/auth-back-nav";
import { cn } from "@/lib/utils";

export interface AuthShellProps {
  children: React.ReactNode;
  backHref?: string;
  backLabel?: string;
  className?: string;
}

/**
 * AuthShell wraps WriteWise authentication surfaces (Login, Sign up, Reset password)
 * with the signature handwriting guidelines background, back navigation to landing,
 * and choreographed entrance motion.
 */
export function AuthShell({
  children,
  backHref = "/",
  backLabel = "Back to home",
  className,
}: AuthShellProps) {
  return (
    <div className="relative isolate flex min-h-svh flex-col bg-background antialiased selection:bg-brand-200 selection:text-brand-900">
      <HandwritingGuidelineBackground />

      {/* Top Navigation Bar with Back Action */}
      <header className="w-full max-w-5xl mx-auto px-4 sm:px-6 pt-4 sm:pt-6 pb-2 flex items-center justify-between z-20 animate-auth-nav">
        <AuthBackNav href={backHref} label={backLabel} />
      </header>

      {/* Centered Main Auth Content */}
      <main
        id="auth-content"
        className={cn(
          "flex-1 flex items-center justify-center px-4 py-4 sm:py-8 z-10",
          className
        )}
      >
        <div className="w-full max-w-md animate-auth-card view-transition-auth-card">
          {children}
        </div>
      </main>

      {/* Quiet Baseline Footer */}
      <footer className="relative z-10 w-full max-w-5xl mx-auto px-4 sm:px-6 pb-5 pt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
        <span>&copy; {new Date().getFullYear()} WriteWise</span>
        <nav aria-label="Legal" className="flex items-center gap-4">
          <Link
            href="/privacy"
            className="hover:text-foreground transition-colors underline-offset-4 hover:underline"
          >
            Privacy Policy
          </Link>
          <Link
            href="/terms"
            className="hover:text-foreground transition-colors underline-offset-4 hover:underline"
          >
            Terms of Service
          </Link>
        </nav>
      </footer>
    </div>
  );
}

/**
 * Card-shaped loading placeholder matching AuthShell's centered auth card geometry
 * so Suspense boundaries around useSearchParams() do not cause layout shift.
 */
export function AuthCardSkeleton({
  variant = "login",
}: {
  variant?: "login" | "signup";
}) {
  return (
    <div
      role="status"
      aria-label="Loading form"
      className={cn(
        "w-full max-w-md rounded-xl border border-border/80 bg-card/95 p-4 sm:p-6 shadow-warm flex flex-col justify-between gap-6",
        variant === "signup" ? "min-h-[600px]" : "min-h-[450px]"
      )}
    >
      <div className="flex flex-col items-center gap-3 pt-2">
        <div className="size-14 rounded-2xl bg-muted animate-pulse" />
        <div className="h-7 w-44 rounded-md bg-muted animate-pulse" />
        <div className="h-4 w-56 rounded-md bg-muted animate-pulse" />
      </div>
      <div className="space-y-4">
        <div className="space-y-1.5">
          <div className="h-3.5 w-24 rounded bg-muted animate-pulse" />
          <div className="h-10 sm:h-9 w-full rounded-lg bg-muted animate-pulse" />
        </div>
        <div className="space-y-1.5">
          <div className="h-3.5 w-20 rounded bg-muted animate-pulse" />
          <div className="h-10 sm:h-9 w-full rounded-lg bg-muted animate-pulse" />
        </div>
        {variant === "signup" && (
          <div className="space-y-1.5">
            <div className="h-3.5 w-28 rounded bg-muted animate-pulse" />
            <div className="h-10 sm:h-9 w-full rounded-lg bg-muted animate-pulse" />
          </div>
        )}
        <div className="h-11 sm:h-9 w-full rounded-lg bg-muted animate-pulse mt-2" />
      </div>
      <div className="h-8 w-full rounded-md bg-muted/60 animate-pulse" />
    </div>
  );
}
