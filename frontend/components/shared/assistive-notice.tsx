import Link from "next/link";
import { cn } from "@/lib/utils";

export type AssistiveNoticeAudience = "teacher" | "parent" | "public";
export type AssistiveNoticeVariant = "inline" | "rubric" | "footer";

const COPY: Record<AssistiveNoticeAudience, Record<AssistiveNoticeVariant, string>> = {
  teacher: {
    inline:
      "WriteWise is an assistive diagnostic tool. Review results alongside your professional judgment.",
    rubric:
      "WriteWise is an assistive diagnostic tool and does not replace educator judgment. Photo quality, handwriting style, and model limitations can affect automated measurements, so review results in classroom context.",
    footer: "Assistive diagnostic tool: supports, not replaces, teacher judgment.",
  },
  parent: {
    inline:
      "WriteWise is a practice aid to highlight handwriting skills. Your child’s teacher guides their overall progress.",
    rubric:
      "WriteWise is a practice aid to help spot handwriting skills at home; it does not replace your child’s teacher. Photo quality and handwriting style can affect automated readings, and your child’s teacher guides their overall progress.",
    footer: "Practice aid for cursive handwriting. Your child’s teacher guides overall progress.",
  },
  public: {
    inline:
      "WriteWise is designed to assist teachers and families, not replace educator judgment.",
    rubric:
      "WriteWise assists handwriting review and does not replace educator judgment.",
    footer: "Designed to assist teachers and families, not replace educator judgment.",
  },
};

export interface AssistiveNoticeProps {
  audience: AssistiveNoticeAudience;
  variant?: AssistiveNoticeVariant;
  showLink?: boolean;
  as?: "p" | "span";
  className?: string;
}

export function AssistiveNotice({
  audience,
  variant = "inline",
  showLink = variant !== "footer",
  as = "p",
  className,
}: AssistiveNoticeProps) {
  const Component = as;
  const text = COPY[audience][variant];

  return (
    <Component
      className={cn(
        "text-xs leading-relaxed text-muted-foreground",
        className
      )}
    >
      {text}
      {showLink && (
        <>
          {" "}
          <Link
            href="/terms#assessment"
            className="font-medium text-foreground/80 underline decoration-border underline-offset-4 transition-colors hover:text-primary hover:decoration-primary focus-visible:rounded-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
          >
            How assessments work
          </Link>
          .
        </>
      )}
    </Component>
  );
}
