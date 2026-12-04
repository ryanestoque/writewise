import Link from "next/link";
import { AssistiveNotice, type AssistiveNoticeAudience } from "@/components/shared/assistive-notice";
import { cn } from "@/lib/utils";

export interface PortalFooterProps {
  audience: Extract<AssistiveNoticeAudience, "teacher" | "parent">;
  className?: string;
}

export function PortalFooter({ audience, className }: PortalFooterProps) {
  return (
    <footer
      className={cn(
        "w-full border-t border-border/60 px-4 sm:px-6 py-4 text-xs text-muted-foreground print:hidden",
        className
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
          <span className="shrink-0">&copy; {new Date().getFullYear()} WriteWise</span>
          <span aria-hidden="true" className="hidden sm:inline text-border">
            &middot;
          </span>
          <AssistiveNotice
            audience={audience}
            variant="footer"
            showLink={false}
            as="span"
          />
        </div>
        <nav
          aria-label="Legal and support"
          className="flex flex-wrap items-center gap-x-4 gap-y-0 sm:gap-y-1 shrink-0"
        >
          <Link
            href="/privacy"
            className="inline-flex min-h-11 sm:min-h-0 items-center py-1 sm:py-0 hover:text-foreground transition-colors underline-offset-4 hover:underline focus-visible:rounded-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
          >
            Privacy Policy
          </Link>
          <Link
            href="/terms"
            className="inline-flex min-h-11 sm:min-h-0 items-center py-1 sm:py-0 hover:text-foreground transition-colors underline-offset-4 hover:underline focus-visible:rounded-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
          >
            Terms of Service
          </Link>
          <a
            href="mailto:info@writewise.tech"
            className="inline-flex min-h-11 sm:min-h-0 items-center py-1 sm:py-0 hover:text-foreground transition-colors underline-offset-4 hover:underline focus-visible:rounded-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
          >
            Support
          </a>
        </nav>
      </div>
    </footer>
  );
}
