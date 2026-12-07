"use client";

import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { ApiError } from "@/lib/utils/api-error";
import {
  readEmailPreference,
  saveEmailPreference,
  type PreferenceRole } from "@/lib/notifications/preferences";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Spinner } from "@/components/ui/spinner";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle } from "@/components/ui/card";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/toast";

interface NotificationSettingsCardProps {
  accountId: string;
  role: PreferenceRole;
  initialEnabled: boolean | null;
}

export function NotificationSettingsCard({
  accountId,
  role,
  initialEnabled }: NotificationSettingsCardProps) {
  const [supabase] = useState(createClient);
  const router = useRouter();
  const headingId = useId();
  const controlId = useId();
  const descriptionId = useId();
  const [savedEnabled, setSavedEnabled] = useState(initialEnabled);
  const [draftEnabled, setDraftEnabled] = useState(initialEnabled);
  const [isLoading, setIsLoading] = useState(initialEnabled === null);
  const [isSaving, setIsSaving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const generation = useRef(0);
  const pending = useRef<AbortController | null>(null);
  const saving = useRef(false);

  const beginRequest = useCallback(() => {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    return { controller, id: ++generation.current };
  }, []);

  const load = useCallback(async () => {
    const { controller, id } = beginRequest();
    try {
      const value = await readEmailPreference(supabase, accountId, role, controller.signal);
      if (controller.signal.aborted || generation.current !== id) return;
      setSavedEnabled(value);
      setDraftEnabled(value);
      setFailure(null);
    } catch (error) {
      if (controller.signal.aborted || generation.current !== id) return;
      setFailure(
        error instanceof ApiError && error.code === "UNAUTHORIZED"
          ? "Sign in again to update email settings."
          : "We couldn't load your email settings. Please try again."
      );
    } finally {
      if (!controller.signal.aborted && generation.current === id) setIsLoading(false);
    }
  }, [accountId, beginRequest, role, supabase]);

  useEffect(() => {
    if (initialEnabled === null) {
      const { controller, id } = beginRequest();
      void readEmailPreference(supabase, accountId, role, controller.signal)
        .then((value) => {
          if (controller.signal.aborted || generation.current !== id) return;
          setSavedEnabled(value);
          setDraftEnabled(value);
          setFailure(null);
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted || generation.current !== id) return;
          setFailure(
            error instanceof ApiError && error.code === "UNAUTHORIZED"
              ? "Sign in again to update email settings."
              : "We couldn't load your email settings. Please try again."
          );
        })
        .finally(() => {
          if (!controller.signal.aborted && generation.current === id) setIsLoading(false);
        });
    }
    return () => {
      generation.current += 1;
      pending.current?.abort();
    };
  }, [accountId, beginRequest, initialEnabled, role, supabase]);

  useEffect(() => {
    const {
      data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user.id === accountId) return;
      generation.current += 1;
      pending.current?.abort();
      saving.current = false;
      setIsSaving(false);
      setIsLoading(false);
      setSavedEnabled(null);
      setDraftEnabled(null);
      setFailure("Sign in again to update email settings.");
    });
    return () => subscription.unsubscribe();
  }, [accountId, supabase]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current || isLoading || draftEnabled === null || draftEnabled === savedEnabled)
      return;
    saving.current = true;
    setIsSaving(true);
    setFailure(null);
    const { controller, id } = beginRequest();
    try {
      const value = await saveEmailPreference(
        supabase,
        accountId,
        role,
        draftEnabled,
        controller.signal
      );
      if (controller.signal.aborted || generation.current !== id) return;
      setSavedEnabled(value);
      setDraftEnabled(value);
      toast.add({ type: "success", title: "Email settings saved." });
      router.refresh();
    } catch (error) {
      if (controller.signal.aborted || generation.current !== id) return;
      setDraftEnabled(savedEnabled);
      setFailure(
        error instanceof ApiError && error.code === "UNAUTHORIZED"
          ? "Sign in again to update email settings."
          : "We couldn't confirm the update. Reload settings and try again."
      );
    } finally {
      if (!controller.signal.aborted && generation.current === id) {
        saving.current = false;
        setIsSaving(false);
      }
    }
  }

  const busy = isLoading || isSaving;
  const isDirty = draftEnabled !== null && draftEnabled !== savedEnabled;
  return (
    <section
      aria-labelledby={headingId}
      className="grid grid-cols-1 gap-x-8 gap-y-6 md:grid-cols-[280px_1fr] lg:grid-cols-[320px_1fr]"
    >
      <h2 id={headingId} className="font-heading text-lg font-semibold">
        Notifications
      </h2>
      <Card className="gap-0 pb-0">
        <form onSubmit={save} aria-busy={busy} className="flex flex-col">
          <CardHeader className="pb-4">
            <CardTitle as="h3">Email updates</CardTitle>
            <CardDescription>
              {role === "parent"
                ? "Choose when WriteWise emails you about your child's practice worksheets."
                : "Manage your classroom email preferences."}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4 pb-6">
            {isLoading ? (
              <div
                role="status"
                aria-live="polite"
                aria-label="Loading email settings"
                className="flex items-start justify-between gap-4"
              >
                <span className="sr-only">Loading email settings</span>
                <div aria-hidden="true" className="flex flex-col gap-1.5 flex-1">
                  <Skeleton className="h-4 w-24 rounded-md" />
                  <Skeleton className="h-3.5 w-64 max-w-full rounded-md" />
                </div>
                <Skeleton aria-hidden="true" className="h-5 w-11 rounded-full shrink-0" />
              </div>
            ) : draftEnabled !== null ? (
              <FieldGroup>
                <Field orientation="horizontal" data-disabled={busy || undefined}>
                  <FieldContent>
                    <FieldLabel htmlFor={controlId}>Email me</FieldLabel>
                    <FieldDescription id={descriptionId} className="text-xs">
                      {role === "parent"
                        ? "Get email when work needs another attempt or an activity is due soon. In-app notifications stay on."
                        : "Opt in for upcoming classroom email summaries. Immediate activity updates always appear in-app."}
                    </FieldDescription>
                  </FieldContent>
                  <Switch
                    id={controlId}
                    checked={draftEnabled}
                    disabled={busy}
                    aria-describedby={descriptionId}
                    onCheckedChange={(value) => {
                      setDraftEnabled(value);
                      setFailure(null);
                    }}
                  />
                </Field>
              </FieldGroup>
            ) : null}
            {failure && (
              <Alert variant="destructive">
                <AlertTitle>Email settings need attention</AlertTitle>
                <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                  <span className="min-w-0 flex-1">{failure}</span>
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    disabled={busy}
                    className="h-11 px-3 md:h-8 md:px-2.5 touch-manipulation cursor-pointer shrink-0"
                    onClick={() => {
                      setIsLoading(true);
                      setFailure(null);
                      void load();
                    }}
                  >
                    Try again
                  </Button>
                </AlertDescription>
              </Alert>
            )}
          </CardContent>
          <CardFooter className="flex flex-col-reverse sm:flex-row justify-end gap-2 border-t border-border bg-muted/20 py-4 [.border-t]:pt-4">
            {isDirty && (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setDraftEnabled(savedEnabled);
                  setFailure(null);
                }}
                disabled={busy}
                className="w-full sm:w-auto h-11 sm:h-9 text-xs sm:text-sm font-medium touch-manipulation cursor-pointer"
              >
                Discard
              </Button>
            )}
            <Button
              type="submit"
              className="w-full sm:w-auto h-11 sm:h-9 px-4 sm:px-5 text-xs sm:text-sm font-medium shadow-warm-sm touch-manipulation cursor-pointer"
              disabled={busy || !isDirty}
            >
              {isSaving ? (
                <>
                  <Spinner data-icon="inline-start" aria-hidden="true" />
                  Saving...
                </>
              ) : (
                <>
                  <Check data-icon="inline-start" aria-hidden="true" />
                  Save changes
                </>
              )}
            </Button>
          </CardFooter>
        </form>
      </Card>
    </section>
  );
}
