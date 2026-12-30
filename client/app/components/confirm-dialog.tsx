import { useState, type FormEvent, type ReactNode } from "react";
import { ErrorMessage } from "@/components/page";
import { Button } from "@/components/ui/button";
import { Dialog, DialogFooter } from "@/components/ui/dialog";
import { getErrorMessage } from "@/lib/hooks";

/**
 * Asks before a change, runs it and stays open if it fails. Closing it is up to
 * `onConfirm`, which gets the values of the form fields in `children`.
 */
export function ConfirmDialog({
  title,
  description,
  confirmLabel,
  isDestructive = true,
  onConfirm,
  onClose,
  children,
}: {
  title: string;
  description?: ReactNode;
  confirmLabel: string;
  isDestructive?: boolean;
  onConfirm: (form: FormData) => Promise<unknown>;
  onClose: () => void;
  children?: ReactNode;
}) {
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setIsBusy(true);
    setError(null);
    try {
      await onConfirm(form);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <Dialog
      title={title}
      description={description}
      onClose={() => !isBusy && onClose()}
    >
      <form onSubmit={handleSubmit} className="grid gap-4">
        {children}
        {error && <ErrorMessage>{error}</ErrorMessage>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={isBusy}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant={isDestructive ? "danger" : "default"}
            disabled={isBusy}
          >
            {confirmLabel}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
}
