"use client";

import { useState, useEffect, useMemo } from "react";
import { useForm, Controller, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { AvatarPickerPopover } from "@/components/avatar-picker-popover";
import { StudentAvatar } from "@/components/student-avatar";
import {
  ResponsiveModal,
  ResponsiveModalBody,
  ResponsiveModalContent,
  ResponsiveModalDescription,
  ResponsiveModalFooter,
  ResponsiveModalHeader,
  ResponsiveModalTitle,
} from "@/components/shared/responsive-modal";
import { Spinner } from "@/components/ui/spinner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, FieldContent, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import {
  Combobox,
  ComboboxInput,
  ComboboxContent,
  ComboboxList,
  ComboboxItem } from "@/components/ui/combobox";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle } from "@/components/ui/alert-dialog";
import { useCreateStudent, useUpdateStudent, useStudents, Student } from "@/lib/hooks/use-students";
import { useSections } from "@/lib/hooks/use-sections";
import { Plus, Check } from "lucide-react";
import { toast } from "@/components/ui/toast";

const studentSchema = z.object({
  full_name: z.string().trim().min(1, "Name is required"),
  section: z.string().trim(),
  avatar_id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Choose an available avatar"),
  parent_email: z
    .string()
    .trim()
    .email("Invalid email address")
    .optional()
    .or(z.literal("")) });

type StudentFormValues = z.infer<typeof studentSchema>;

interface StudentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  student: Student | null;
  defaultSection?: string;
}

export function StudentDialog({ open, onOpenChange, student, defaultSection }: StudentDialogProps) {
  const isEditing = !!student;
  const sectionRequired = !student || Boolean(student.section.trim());
  const schema = useMemo(
    () => studentSchema.refine(({ section }) => !sectionRequired || Boolean(section), {
      path: ["section"],
      message: "Section is required",
    }),
    [sectionRequired],
  );
  
  const { mutate: createStudent, isPending: isCreating } = useCreateStudent();
  const { mutate: updateStudent, isPending: isUpdating } = useUpdateStudent();
  const { data: students } = useStudents();
  const { data: sectionEntities } = useSections();
  
  const isPending = isCreating || isUpdating;

  // Extract unique sections for the combobox (combining DB section entities + student sections)
  const existingSections = useMemo(() => {
    const secSet = new Set<string>();
    if (sectionEntities) {
      sectionEntities.forEach((s) => secSet.add(s.name));
    }
    if (students) {
      students.forEach((s) => s.section && secSet.add(s.section));
    }
    return Array.from(secSet).sort();
  }, [sectionEntities, students]);

  const [duplicateData, setDuplicateData] = useState<StudentFormValues | null>(null);
  const [pendingAddAnother, setPendingAddAnother] = useState(false);

  const form = useForm<StudentFormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      full_name: "",
      section: defaultSection || "",
      parent_email: "",
      avatar_id: "auto",
    },
  });

  const { isDirty } = form.formState;

  const currentFullName = useWatch({ control: form.control, name: "full_name" });
  const currentSection = useWatch({ control: form.control, name: "section" });
  const currentParentEmail = useWatch({ control: form.control, name: "parent_email" });
  const currentAvatar = useWatch({ control: form.control, name: "avatar_id" });

  const hasChanges = useMemo(() => {
    if (!isEditing || !student) return true;
    if (!isDirty) return false;

    const nameChanged = (currentFullName || "").trim() !== (student.full_name || "").trim();
    const sectionChanged = (currentSection || "").trim() !== (student.section || "").trim();
    const emailChanged = (currentParentEmail || "").trim() !== (student.parent_email || "").trim();

    return nameChanged || sectionChanged || emailChanged || currentAvatar !== student.avatar_id;
  }, [isEditing, student, isDirty, currentFullName, currentSection, currentParentEmail, currentAvatar]);

  useEffect(() => {
    if (open) {
      if (student) {
        form.reset({
          full_name: student.full_name,
          section: student.section,
          parent_email: student.parent_email || "",
          avatar_id: student.avatar_id,
        });
      } else {
        form.reset({
          full_name: "",
          section: defaultSection || "",
          parent_email: "",
          avatar_id: "auto",
        });
      }
    }
  }, [open, student, defaultSection, form]);

  const handleDialogOpenChange = (isOpen: boolean) => {
    if (!isOpen) {
      setDuplicateData(null);
      setPendingAddAnother(false);
    }
    onOpenChange(isOpen);
  };

  const handleSave = (data: StudentFormValues, addAnother = false) => {
    const trimmedName = data.full_name.trim();
    const trimmedSection = data.section.trim();
    const trimmedEmail = data.parent_email?.trim() || null;

    if (isEditing) {
      const payload = {
        ...(trimmedName !== student.full_name.trim() && { full_name: trimmedName }),
        ...(trimmedSection !== student.section.trim() && { section: trimmedSection }),
        ...(trimmedEmail !== (student.parent_email?.trim() || null) && { parent_email: trimmedEmail }),
        ...(data.avatar_id !== student.avatar_id && { avatar_id: data.avatar_id }),
      };

      updateStudent(
        { id: student.id, data: payload },
        {
          onSuccess: (res) => {
            if (payload.parent_email && !res.parent_invited && res.parent_invite_error) {
              toast.add({
                type: "warning",
                title: `Updated ${trimmedName}, but parent invite could not be sent: ${res.parent_invite_error}`,
              });
            } else {
              toast.add({ type: "success", title: `Updated ${trimmedName} successfully.` });
            }
            onOpenChange(false);
          },
          onError: (error: Error) => {
            toast.add({ type: "error", title: error.message || "Failed to update student." });
          } }
      );
    } else {
      const payload = {
        full_name: trimmedName,
        section: trimmedSection,
        parent_email: trimmedEmail || undefined,
        avatar_id: data.avatar_id,
      };

      createStudent(payload, {
        onSuccess: (res) => {
          if (trimmedEmail && !res.parent_invited && res.parent_invite_error) {
            toast.add({
              type: "warning",
              title: `Enrolled ${trimmedName}, but parent invite could not be sent: ${res.parent_invite_error}`,
            });
          } else {
            toast.add({ type: "success", title: `Enrolled ${trimmedName} in ${trimmedSection}.` });
          }
          if (addAnother) {
            form.reset({
              full_name: "",
              section: trimmedSection,
              parent_email: "",
              avatar_id: "auto",
            });
            setTimeout(() => {
              form.setFocus("full_name");
            }, 50);
          } else {
            onOpenChange(false);
          }
        },
        onError: (error: Error) => {
          toast.add({ type: "error", title: error.message || "Failed to add student." });
        } });
    }
  };

  const onSubmit = (data: StudentFormValues, addAnother = false) => {
    if (isEditing && !hasChanges) return;

    const trimmedName = data.full_name.trim().toLowerCase();
    const trimmedSection = data.section.trim().toLowerCase();
    const changesRosterIdentity = !student ||
      trimmedName !== student.full_name.trim().toLowerCase() ||
      trimmedSection !== student.section.trim().toLowerCase();

    const isDuplicate = changesRosterIdentity && students?.some((s) => {
      if (isEditing && s.id === student.id) return false;
      return (
        s.full_name.trim().toLowerCase() === trimmedName &&
        s.section.trim().toLowerCase() === trimmedSection
      );
    });

    if (isDuplicate) {
      setDuplicateData({
        full_name: data.full_name.trim(),
        section: data.section.trim(),
        parent_email: data.parent_email?.trim() || "",
        avatar_id: data.avatar_id,
      });
      setPendingAddAnother(addAnother);
      return;
    }

    handleSave(data, addAnother);
  };

  return (
    <>
      <ResponsiveModal open={open} onOpenChange={handleDialogOpenChange}>
        <ResponsiveModalContent
          className="w-[calc(100%-1.5rem)] max-w-lg sm:max-w-[460px] max-h-[min(92dvh,calc(100dvh-2rem))] flex flex-col p-5 sm:p-6 rounded-2xl sm:rounded-3xl gap-0 overflow-hidden shadow-warm border border-border/80 bg-card"
          drawerClassName="max-h-[92dvh]"
        >
          <ResponsiveModalHeader className="pb-3 sm:pb-4 shrink-0 text-left">
            <ResponsiveModalTitle className="font-heading text-lg sm:text-xl font-semibold tracking-tight text-foreground">
              {isEditing ? "Edit Student" : "Add Student"}
            </ResponsiveModalTitle>
            <ResponsiveModalDescription className="sr-only">
              {isEditing
                ? "Update the student's details and class section below."
                : "Enter the student's details to add them to your active class roster."}
            </ResponsiveModalDescription>
          </ResponsiveModalHeader>
          
          <form 
            onSubmit={form.handleSubmit((data) => onSubmit(data, false))} 
            onKeyDown={(e) => {
              if (!(e.target instanceof Node) || !e.currentTarget.contains(e.target)) return;
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                e.preventDefault();
                if (!isEditing) {
                  form.handleSubmit((data) => onSubmit(data, true))();
                } else {
                  form.handleSubmit((data) => onSubmit(data, false))();
                }
              }
            }}
            className="flex flex-col flex-1 min-h-0 overflow-hidden pt-1"
          >
            <ResponsiveModalBody className="overflow-x-hidden px-5 pb-2 md:px-1 md:py-1">
              <FieldGroup>
                <Field data-invalid={!!form.formState.errors.avatar_id}>
                  <FieldLabel htmlFor="student-avatar-choice" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Avatar <span className="font-normal lowercase tracking-normal">(optional)</span>
                  </FieldLabel>
                  <Controller
                    name="avatar_id"
                    control={form.control}
                    render={({ field }) => (
                      <AvatarPickerPopover
                        value={field.value}
                        onSelect={field.onChange}
                        trigger={
                          <Button
                            id="student-avatar-choice"
                            type="button"
                            variant="outline"
                            className="h-11 w-fit gap-2"
                            disabled={isPending}
                          >
                            <StudentAvatar
                              size="sm"
                              studentId={student?.id}
                              studentName={currentFullName}
                              avatarId={field.value}
                            />
                            {field.value === "auto" ? "Automatic" : "Change avatar"}
                          </Button>
                        }
                      />
                    )}
                  />
                  <FieldError errors={[form.formState.errors.avatar_id]} />
                </Field>

                {/* Full Name */}
                <Field data-invalid={!!form.formState.errors.full_name}>
                  <FieldLabel htmlFor="full_name" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Full Name <span className="text-destructive" aria-hidden="true">*</span>
                  </FieldLabel>
                  <FieldContent>
                    <Input 
                      id="full_name" 
                      {...form.register("full_name")}
                      aria-invalid={!!form.formState.errors.full_name}
                      aria-describedby={form.formState.errors.full_name ? "full_name-error" : undefined}
                      aria-required="true"
                      autoComplete="name"
                      autoCapitalize="words"
                      autoCorrect="off"
                      spellCheck={false}
                      placeholder="e.g. Juan Dela Cruz"
                      className="h-10 sm:h-9 text-base sm:text-sm rounded-lg sm:rounded-xl"
                    />
                  </FieldContent>
                  <FieldError id="full_name-error" errors={[form.formState.errors.full_name]} />
                </Field>

                {/* Section (Combobox) */}
                <Field data-invalid={!!form.formState.errors.section}>
                  <FieldLabel htmlFor="section" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Class Section {sectionRequired && <span className="text-destructive" aria-hidden="true">*</span>}
                  </FieldLabel>
                  <FieldContent>
                    <Controller
                      name="section"
                      control={form.control}
                      render={({ field }) => {
                        const trimmedInput = (field.value || "").trim();
                        const isCustomSection =
                          trimmedInput.length > 0 &&
                          !existingSections.some(
                            (sec) => sec.toLowerCase() === trimmedInput.toLowerCase()
                          );

                        return (
                          <Combobox 
                            value={field.value} 
                            onValueChange={(val: string | null) => field.onChange(val || "")}
                          >
                            <ComboboxInput 
                              id="section"
                              aria-label="Class Section"
                              placeholder="e.g. Section Rizal" 
                              value={field.value}
                              onChange={(e: React.ChangeEvent<HTMLInputElement>) => field.onChange(e.target.value)}
                              aria-invalid={!!form.formState.errors.section}
                              aria-describedby={
                                form.formState.errors.section
                                  ? "section-error section-hint"
                                  : "section-hint"
                              }
                              aria-required={sectionRequired}
                              autoCapitalize="words"
                              autoCorrect="off"
                              spellCheck={false}
                              className="h-10 sm:h-9 text-base sm:text-sm rounded-lg sm:rounded-xl"
                            />
                            {(existingSections.length > 0 || isCustomSection) && (
                              <ComboboxContent>
                                <ComboboxList>
                                  {existingSections.map((sec) => (
                                    <ComboboxItem key={sec} value={sec} className="py-2.5 px-3">
                                      {sec}
                                    </ComboboxItem>
                                  ))}
                                  {isCustomSection && (
                                    <ComboboxItem value={trimmedInput} className="py-2.5 px-3 text-primary font-medium">
                                      <Plus aria-hidden="true" />
                                      <span className="truncate max-w-full">
                                        Create section &ldquo;{trimmedInput}&rdquo;
                                      </span>
                                    </ComboboxItem>
                                  )}
                                </ComboboxList>
                              </ComboboxContent>
                            )}
                          </Combobox>
                        );
                      }}
                    />
                  </FieldContent>
                  <FieldDescription id="section-hint" className="text-xs mt-1">
                    Type a new section name or select from existing sections.
                  </FieldDescription>
                  <FieldError id="section-error" errors={[form.formState.errors.section]} />
                </Field>

                {/* Parent Email */}
                <Field data-invalid={!!form.formState.errors.parent_email}>
                  <FieldLabel htmlFor="parent_email" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Parent Email <span className="font-normal lowercase tracking-normal text-muted-foreground">(optional)</span>
                  </FieldLabel>
                  <FieldContent>
                    <Input 
                      id="parent_email" 
                      type="email"
                      inputMode="email"
                      autoComplete="email"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      {...form.register("parent_email")} 
                      aria-invalid={!!form.formState.errors.parent_email}
                      aria-describedby={
                        form.formState.errors.parent_email
                          ? "parent_email-error parent_email_hint"
                          : "parent_email_hint"
                      }
                      placeholder="parent@example.com"
                      className="h-10 sm:h-9 text-base sm:text-sm rounded-lg sm:rounded-xl"
                    />
                  </FieldContent>
                  <FieldDescription id="parent_email_hint" className="text-xs mt-1">
                    Parent will receive an invitation to access their child&apos;s handwriting progress portal.
                  </FieldDescription>
                  <FieldError id="parent_email-error" errors={[form.formState.errors.parent_email]} />
                </Field>
              </FieldGroup>
            </ResponsiveModalBody>
            
            <ResponsiveModalFooter className="pt-3.5 sm:pt-4 mt-2 border-t border-border sm:justify-between shrink-0">
              <Button 
                type="button" 
                variant="ghost" 
                onClick={() => handleDialogOpenChange(false)}
                className="h-10 sm:h-9 w-full sm:w-auto text-muted-foreground hover:text-foreground text-xs sm:text-sm rounded-lg sm:rounded-xl font-medium"
              >
                Cancel
              </Button>
              
              <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
                {!isEditing && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={isPending}
                    onClick={form.handleSubmit((data) => onSubmit(data, true))}
                    className="h-10 sm:h-9 w-full sm:w-auto text-xs font-medium rounded-lg sm:rounded-xl border-border hover:bg-muted/60"
                  >
                    {isCreating ? (
                      <Spinner data-icon="inline-start" />
                    ) : (
                      <Plus data-icon="inline-start" aria-hidden="true" />
                    )}
                    Save & Add Another
                  </Button>
                )}
                <Button 
                  type="submit" 
                  disabled={isPending || (isEditing && !hasChanges)}
                  className="h-10 sm:h-9 w-full sm:w-auto font-medium text-xs sm:text-sm rounded-lg sm:rounded-xl shadow-xs"
                >
                  {isPending ? (
                    <Spinner data-icon="inline-start" />
                  ) : (
                    <Check data-icon="inline-start" aria-hidden="true" />
                  )}
                  {isEditing ? "Save Changes" : "Add Student"}
                </Button>
              </div>
            </ResponsiveModalFooter>
          </form>
        </ResponsiveModalContent>
      </ResponsiveModal>

      {/* Duplicate Student Confirmation Dialog */}
      <AlertDialog open={!!duplicateData} onOpenChange={(isOpen) => !isOpen && setDuplicateData(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Duplicate Student Name?</AlertDialogTitle>
            <AlertDialogDescription>
              A student named <strong className="font-semibold text-foreground">{duplicateData?.full_name}</strong> is already enrolled in <strong className="font-semibold text-foreground">{duplicateData?.section}</strong>. Do you want to continue and add another student with this exact name?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setDuplicateData(null)}>
              Review Details
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (duplicateData) {
                  handleSave(duplicateData, pendingAddAnother);
                  setDuplicateData(null);
                }
              }}
            >
              Add Anyway
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
