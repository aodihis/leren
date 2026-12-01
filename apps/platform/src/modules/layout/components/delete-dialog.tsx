import {
  Alert,
  AlertDescription,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@leren/ui";
import { useState } from "react";
import type { ReactNode } from "react";

interface DeleteDialogProps {
  title: string;
  description: string;
  confirmLabel: string;
  failureMessage: string;
  onDelete: () => Promise<{ ok: boolean }>;
  onClose: () => void;
  onDeleted: () => Promise<void>;
  children?: ReactNode;
}

/**
 * Asks before something is deleted. The dialog stays open while `onDelete` runs and accepts no
 * second confirmation until it settles. A rejected or failed request shows `failureMessage`, so
 * `onDeleted` runs only after a successful delete.
 */
export function DeleteDialog({
  title,
  description,
  confirmLabel,
  failureMessage,
  onDelete,
  onClose,
  onDeleted,
  children,
}: DeleteDialogProps) {
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState(false);

  async function handleDelete() {
    setPending(true);
    setFailed(false);

    let ok = false;

    try {
      ({ ok } = await onDelete());
    } catch {
      ok = false;
    }

    if (!ok) {
      setFailed(true);
      setPending(false);

      return;
    }

    await onDeleted();
  }

  return (
    <AlertDialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        {children}
        {failed && (
          <Alert variant="destructive">
            <AlertDescription>{failureMessage}</AlertDescription>
          </Alert>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={pending}
            onClick={(event) => {
              event.preventDefault();
              void handleDelete();
            }}
          >
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
