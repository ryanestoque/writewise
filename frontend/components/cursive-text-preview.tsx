"use client";

import { useRef, useState } from "react";
import { XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import { cn } from "@/lib/utils";

const MAX_PREVIEW_CHARS = 120;
const DEFAULT_PREVIEW_TEXT = "The quick brown fox";

const SAMPLE_WORDS = [
  "apple",
  "butterfly",
  "sunshine",
  "WriteWise",
  "The quick brown fox",
] as const;

export function CursiveTextPreview() {
  const [text, setText] = useState(DEFAULT_PREVIEW_TEXT);
  const inputRef = useRef<HTMLInputElement>(null);

  const trimmedText = text.trim();

  const handleClear = () => {
    setText("");
    inputRef.current?.focus();
  };

  const handleSelectSample = (sample: string) => {
    setText(sample);
    inputRef.current?.focus();
  };

  return (
    <div className="flex w-full flex-col gap-5">
      {/* Custom Text Input */}
      <Field className="gap-2">
        <div className="flex items-center justify-between gap-2">
          <FieldLabel htmlFor="cursive-custom-text-input" className="text-xs font-semibold text-foreground">
            Input Text
          </FieldLabel>
          <span className="text-xs text-muted-foreground tabular-nums" aria-live="off">
            {text.length}/{MAX_PREVIEW_CHARS}
          </span>
        </div>

        <InputGroup className="h-11 rounded-xl border-input-border/70 bg-card shadow-2xs sm:h-10">
          <InputGroupInput
            id="cursive-custom-text-input"
            ref={inputRef}
            type="text"
            value={text}
            maxLength={MAX_PREVIEW_CHARS}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && text) {
                e.stopPropagation();
                setText("");
              }
            }}
            placeholder="Type a word, name, or short sentence..."
            autoComplete="off"
            className="px-3.5 text-base sm:text-sm"
          />
          {text.length > 0 && (
            <InputGroupAddon align="inline-end" className="pr-2">
              <InputGroupButton
                size="icon-sm"
                onClick={handleClear}
                aria-label="Clear custom text"
                title="Clear text"
                className="text-muted-foreground hover:text-foreground"
              >
                <XIcon aria-hidden="true" />
              </InputGroupButton>
            </InputGroupAddon>
          )}
        </InputGroup>

        {/* Quick Sample Words */}
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          <span className="text-xs font-medium text-muted-foreground">Try:</span>
          {SAMPLE_WORDS.map((sample) => {
            const isActive = trimmedText === sample;
            return (
              <Button
                key={sample}
                type="button"
                variant={isActive ? "secondary" : "outline"}
                size="xs"
                onClick={() => handleSelectSample(sample)}
                aria-pressed={isActive}
                className={cn(
                  "min-h-8 rounded-full px-3 text-xs font-medium sm:min-h-7",
                  isActive && "border-primary/40 text-primary"
                )}
              >
                {sample}
              </Button>
            );
          })}
        </div>
      </Field>

      {/* Ruled Cursive Preview Sheet */}
      <Card className="overflow-hidden border-border/80 bg-surface py-0 shadow-xs">
        <CardContent className="p-0 py-4 sm:py-5">
          <div
            aria-live="polite"
            aria-label={
              trimmedText
                ? `Cursive preview for: ${trimmedText}`
                : "Cursive preview is empty"
            }
            className={cn(
              "cursive-preview-rules min-h-[3em] w-full break-words px-5 py-0 text-[52px] leading-[1.5] text-foreground select-text sm:px-6 sm:text-[68px]",
              trimmedText ? "font-cursive" : "relative"
            )}
          >
            {trimmedText ? (
              text
            ) : (
              <div className="pointer-events-none flex min-h-[3em] items-center justify-center px-3 text-center">
                <span className="rounded-full bg-surface/90 px-3 py-1 font-sans text-xs text-muted-foreground sm:text-sm">
                  Type a word or pick a sample above to preview in cursive.
                </span>
              </div>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
