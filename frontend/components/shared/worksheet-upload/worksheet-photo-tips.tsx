"use client";

import { ChevronDownIcon, LightbulbIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";

interface WorksheetPhotoTipsProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  variant: "teacher" | "parent";
}

const TEACHER_TIPS = [
  {
    title: "90° Overhead Angle",
    description: "Hold camera flat directly above the paper.",
  },
  {
    title: "Even Light",
    description: "Avoid shadows and strong glare on words.",
  },
  {
    title: "Clear Ruling",
    description: "Keep headline, midline & baseline visible.",
  },
  {
    title: "Sharp Focus",
    description: "Tap screen on cursive ink before snapping.",
  },
] as const;

const PARENT_TIPS = [
  {
    title: "1. 3-line penmanship paper",
    description:
      "Use standard 3-line paper with top line, midline, and baseline clearly visible.",
  },
  {
    title: "2. Connected cursive",
    description:
      "Words must be written in connected cursive strokes, not separated print letters.",
  },
  {
    title: "3. Flat paper & even light",
    description:
      "Hold your phone straight above the page. Avoid strong glare, shadows, or camera angles.",
  },
  {
    title: "4. Sharp focus",
    description:
      "Tap your phone screen on the ink before snapping so writing lines stay crisp.",
  },
] as const;

export function WorksheetPhotoTips({
  open,
  onOpenChange,
  variant,
}: WorksheetPhotoTipsProps) {
  const tips = variant === "parent" ? PARENT_TIPS : TEACHER_TIPS;

  return (
    <Collapsible
      open={open}
      onOpenChange={onOpenChange}
      className="rounded-xl bg-muted/30 overflow-hidden text-xs"
    >
      <CollapsibleTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            className="w-full min-h-11 md:min-h-9 h-auto justify-between rounded-none px-4 py-2 hover:bg-muted/50 text-left font-medium text-foreground cursor-pointer touch-manipulation"
          />
        }
      >
        <span className="flex items-center gap-2">
          {variant === "teacher" && (
            <LightbulbIcon
              data-icon="inline-start"
              className="text-primary shrink-0"
              aria-hidden="true"
            />
          )}
          <span className="text-xs sm:text-sm font-semibold">
            Photo quality tips
          </span>
        </span>
        <span className="flex items-center gap-1 text-muted-foreground text-xs font-medium">
          <span>{open ? "Hide tips" : "Show tips"}</span>
          <ChevronDownIcon
            data-icon="inline-end"
            className={cn(
              "size-3.5 transition-transform duration-200",
              open && "rotate-180"
            )}
            aria-hidden="true"
          />
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent className="px-3.5 pb-3.5 pt-1.5 border-t border-border/40 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs animate-in fade-in-50 duration-150 motion-reduce:animate-none">
        {tips.map((tip) => (
          <Card key={tip.title} size="sm" className="rounded-lg bg-card py-0 shadow-none">
            <CardContent className="p-2.5 flex flex-col gap-0.5">
              <p className="font-semibold text-foreground text-xs sm:text-sm">
                {tip.title}
              </p>
              <p className="text-xs text-muted-foreground leading-relaxed">
                {tip.description}
              </p>
            </CardContent>
          </Card>
        ))}
      </CollapsibleContent>
    </Collapsible>
  );
}
