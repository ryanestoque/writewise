"use client";

import { useRef, useState, type KeyboardEvent, type ReactElement } from "react";
import { Check, Shuffle } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import { useAvatars } from "@/lib/hooks/use-avatars";
import { ApiError } from "@/lib/utils/api-error";

const COLUMNS = 4;
const AUTOMATIC = { slug: "auto", label: "Automatic", path: null };

interface AvatarPickerPopoverProps {
  value: string;
  trigger: ReactElement;
  onSelect: (avatarId: string) => void | Promise<void>;
}

export function AvatarPickerPopover({ value, trigger, onSelect }: AvatarPickerPopoverProps) {
  const [open, setOpen] = useState(false);
  const [activeSlug, setActiveSlug] = useState(value);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const buttonRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const { data, isError, refetch } = useAvatars();
  const choices = [AUTOMATIC, ...(data?.options ?? [])];
  const focusIndex = Math.max(0, choices.findIndex(({ slug }) => slug === activeSlug));

  function moveFocus(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const lastIndex = choices.length - 1;
    const destinations: Record<string, number> = {
      ArrowLeft: index === 0 ? lastIndex : index - 1,
      ArrowRight: index === lastIndex ? 0 : index + 1,
      ArrowUp: Math.max(0, index - COLUMNS),
      ArrowDown: Math.min(lastIndex, index + COLUMNS),
      Home: 0,
      End: lastIndex,
    };
    const destination = destinations[event.key];
    if (typeof destination !== "number") return;
    event.preventDefault();
    buttonRefs.current[destination]?.focus();
  }

  async function choose(slug: string) {
    if (saving) return;
    setSaveError("");
    if (slug === value) {
      setOpen(false);
      return;
    }
    setSaving(true);
    try {
      await onSelect(slug);
      setOpen(false);
    } catch (error) {
      setSaveError(
        error instanceof ApiError && error.code === "NOT_FOUND"
          ? "This child is no longer linked to your account."
          : "Couldn’t save the avatar. Choose an avatar to try again.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Popover
      open={open}
      onOpenChange={(nextOpen) => {
        if (nextOpen) {
          setActiveSlug(value);
          setSaveError("");
        }
        if (nextOpen || !saving) setOpen(nextOpen);
      }}
    >
      <PopoverTrigger render={trigger} />
      <PopoverContent
        align="start"
        finalFocus
        className="max-h-[min(26rem,70dvh)] w-[min(22rem,calc(100vw-2rem))] gap-3 overflow-y-auto"
      >
        <PopoverTitle>Choose an avatar</PopoverTitle>
        <div className="grid grid-cols-4 gap-1" aria-busy={saving}>
          {choices.map((choice, index) => (
            <Button
              key={choice.slug}
              ref={(button) => { buttonRefs.current[index] = button; }}
              type="button"
              variant={value === choice.slug ? "secondary" : "ghost"}
              className="relative h-auto min-h-16 min-w-0 flex-col gap-1 whitespace-normal p-1 text-center text-xs leading-tight"
              tabIndex={focusIndex === index ? 0 : -1}
              aria-pressed={value === choice.slug}
              aria-disabled={saving || undefined}
              onFocus={() => setActiveSlug(choice.slug)}
              onKeyDown={(event) => moveFocus(event, index)}
              onClick={() => void choose(choice.slug)}
            >
              <Avatar aria-hidden="true">
                {choice.path && <AvatarImage src={choice.path} alt="" />}
                <AvatarFallback>
                  {choice.slug === "auto" ? <Shuffle /> : choice.label.charAt(0)}
                </AvatarFallback>
              </Avatar>
              {choice.label}
              {value === choice.slug && (
                <Check aria-hidden="true" className="absolute right-1 top-1 size-3" />
              )}
            </Button>
          ))}
        </div>
        {!data && (isError ? (
          <Alert variant="destructive">
            <AlertDescription>
              <p>Couldn’t load the avatar choices.</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void refetch()}
                className="h-11 sm:h-9 cursor-pointer touch-manipulation"
              >
                Try again
              </Button>
            </AlertDescription>
          </Alert>
        ) : (
          <div role="status" className="flex items-center gap-2 text-muted-foreground">
            <Spinner /> Loading avatars
          </div>
        ))}
        {saving && (
          <div role="status" className="flex items-center gap-2 text-muted-foreground">
            <Spinner /> Saving avatar
          </div>
        )}
        {saveError && (
          <Alert variant="destructive">
            <AlertDescription>{saveError}</AlertDescription>
          </Alert>
        )}
      </PopoverContent>
    </Popover>
  );
}
