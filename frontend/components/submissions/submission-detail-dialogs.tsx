"use client";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Spinner } from "@/components/ui/spinner";
import type { Submission } from "@/lib/hooks/use-submissions";

export interface SubmissionDetailDialogsProps {
  studentName?: string | null;
  pendingNavTarget: Submission | null;
  onCancelNavTarget: () => void;
  onConfirmDiscardAndNavigate: (target: Submission) => void;
  isDeleteDialogOpen: boolean;
  onDeleteDialogOpenChange: (open: boolean) => void;
  isDeleting: boolean;
  onConfirmDelete: () => void;
  isConfirmingClose: boolean;
  onConfirmingCloseChange: (open: boolean) => void;
  onConfirmDiscardAndClose: () => void;
}

export function SubmissionDetailDialogs({
  studentName,
  pendingNavTarget,
  onCancelNavTarget,
  onConfirmDiscardAndNavigate,
  isDeleteDialogOpen,
  onDeleteDialogOpenChange,
  isDeleting,
  onConfirmDelete,
  isConfirmingClose,
  onConfirmingCloseChange,
  onConfirmDiscardAndClose,
}: SubmissionDetailDialogsProps) {
  const displayName = studentName ?? "this student";

  return (
    <>
      <AlertDialog
        open={Boolean(pendingNavTarget)}
        onOpenChange={(isOpen) => {
          if (!isOpen) onCancelNavTarget();
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Discard unsaved rubric ratings?</AlertDialogTitle>
            <AlertDialogDescription>
              You have unsaved ratings for{" "}
              <strong className="font-semibold text-foreground">{displayName}</strong>. Navigating to
              another student will discard them.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={onCancelNavTarget} className="min-h-11 md:min-h-9 rounded-lg">
              Stay here
            </AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (pendingNavTarget) {
                  onConfirmDiscardAndNavigate(pendingNavTarget);
                }
              }}
              className="min-h-11 md:min-h-9 rounded-lg cursor-pointer"
            >
              Discard &amp; continue
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={isDeleteDialogOpen} onOpenChange={onDeleteDialogOpenChange}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this attempt?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete the uploaded worksheet photo, its comments, computer
              vision analysis, and rubric scores for{" "}
              <strong className="font-semibold text-foreground">{displayName}</strong>. This action
              cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              disabled={isDeleting}
              onClick={() => onDeleteDialogOpenChange(false)}
              className="min-h-11 md:min-h-9 rounded-lg"
            >
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={isDeleting}
              onClick={(e) => {
                e.preventDefault();
                onConfirmDelete();
              }}
              variant="destructive"
              className="min-h-11 md:min-h-9 rounded-lg gap-2 cursor-pointer"
            >
              {isDeleting ? (
                <>
                  <Spinner data-icon="inline-start" aria-hidden="true" />
                  <span>Deleting...</span>
                </>
              ) : (
                "Delete Attempt"
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={isConfirmingClose} onOpenChange={onConfirmingCloseChange}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Discard unsaved rubric ratings?</AlertDialogTitle>
            <AlertDialogDescription>
              You have unsaved ratings for{" "}
              <strong className="font-semibold text-foreground">{displayName}</strong>. Leaving this
              worksheet will discard your changes.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              onClick={() => onConfirmingCloseChange(false)}
              className="min-h-11 md:min-h-9 rounded-lg"
            >
              Stay here
            </AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={onConfirmDiscardAndClose}
              className="min-h-11 md:min-h-9 rounded-lg cursor-pointer"
            >
              Discard &amp; leave
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
