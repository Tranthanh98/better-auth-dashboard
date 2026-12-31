import { useRef, useState, type FormEvent } from "react";
import {
  createCustomFieldsDraft,
  CustomFieldsInputs,
  parseActionFieldsDraft,
  type CustomFieldDraft,
} from "@/components/custom-fields";
import { ErrorMessage } from "@/components/page";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/card";
import { Dialog, DialogFooter } from "@/components/ui/dialog";
import type { CustomAction } from "../lib/dashboard-api";
import { getErrorMessage } from "../lib/hooks";

/**
 * Generates a v4 UUID for idempotency. `crypto.randomUUID` is missing on plain
 * HTTP outside localhost, so we fall back to `crypto.getRandomValues`.
 */
export function createRunId() {
  if (typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0"));
  return `${hex.slice(0, 4).join("")}-${hex.slice(4, 6).join("")}-${hex.slice(6, 8).join("")}-${hex.slice(8, 10).join("")}-${hex.slice(10).join("")}`;
}

export function ActionsPanel({
  actions,
  isLoading,
  error,
  isDisabled = false,
  onRetry,
  onRun,
  onSuccess,
  onCloseAfterFailure,
}: {
  actions: CustomAction[] | null;
  isLoading: boolean;
  error: string | null;
  isDisabled?: boolean;
  onRetry: () => void;
  onRun: (
    action: CustomAction,
    input: Record<string, unknown>,
    runId: string
  ) => Promise<{ message: string | null }>;
  onSuccess: (message: string) => Promise<void> | void;
  onCloseAfterFailure?: () => Promise<unknown> | void;
}) {
  const [selected, setSelected] = useState<{
    action: CustomAction;
    openKey: number;
  } | null>(null);

  if (error && !actions) {
    return (
      <Panel title="Actions">
        <div className="p-4">
          <ErrorMessage onRetry={onRetry}>{error}</ErrorMessage>
        </div>
      </Panel>
    );
  }
  if (isLoading && !actions) {
    return (
      <Panel title="Actions">
        <p
          role="status"
          className="text-muted-foreground px-4 py-3 text-[13px]"
        >
          Loading actions…
        </p>
      </Panel>
    );
  }
  if (!actions || actions.length === 0) return null;

  return (
    <>
      <Panel title="Actions">
        {error && (
          <div className="border-b p-4">
            <ErrorMessage onRetry={onRetry}>{error}</ErrorMessage>
          </div>
        )}
        {actions.map((action) => (
          <div
            key={action.id}
            className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b px-4 py-3 last:border-b-0"
          >
            <p className="text-muted-foreground min-w-0 flex-1 text-[13px] break-words">
              {action.description}
            </p>
            <Button
              variant={action.isDestructive ? "destructive" : "outline"}
              size="sm"
              className="h-auto min-h-8 max-w-full py-1.5 text-left whitespace-normal break-words"
              disabled={isDisabled}
              onClick={() =>
                setSelected((current) => ({
                  action,
                  openKey: (current?.openKey ?? 0) + 1,
                }))
              }
            >
              {action.label}
            </Button>
          </div>
        ))}
      </Panel>
      {selected && (
        <ActionDialog
          key={`${selected.action.id}:${selected.openKey}`}
          action={selected.action}
          onClose={(hadFailedRun) => {
            setSelected(null);
            if (hadFailedRun) void onCloseAfterFailure?.();
          }}
          onRun={(input, runId) => onRun(selected.action, input, runId)}
          onSuccess={async (message) => {
            setSelected(null);
            await onSuccess(message);
          }}
        />
      )}
    </>
  );
}

export function ActionDialog({
  action,
  onRun,
  onSuccess,
  onClose,
}: {
  action: CustomAction;
  onRun: (
    input: Record<string, unknown>,
    runId: string
  ) => Promise<{ message: string | null }>;
  onSuccess: (message: string) => Promise<void>;
  onClose: (hadFailedRun: boolean) => void;
}) {
  const [runId] = useState(createRunId);
  const [draft, setDraft] = useState<CustomFieldDraft>(() =>
    createCustomFieldsDraft(action.fields, {}, "edit")
  );
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const hasFailedRun = useRef(false);

  const handleClose = () => {
    if (isBusy) return;
    const shouldReload = hasFailedRun.current;
    hasFailedRun.current = false;
    onClose(shouldReload);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (isBusy) return;
    const parsed = parseActionFieldsDraft(action.fields, draft);
    if (Object.keys(parsed.errors).length > 0) {
      setFieldErrors(parsed.errors);
      setError(Object.values(parsed.errors)[0]);
      return;
    }
    setIsBusy(true);
    setError(null);
    setFieldErrors({});
    try {
      const result = await onRun(parsed.values, runId);
      await onSuccess(result.message || `${action.label}: done`);
    } catch (err) {
      hasFailedRun.current = true;
      setError(getErrorMessage(err));
      setIsBusy(false);
    }
  };

  return (
    <Dialog
      title={action.label}
      description={action.description ?? undefined}
      onClose={handleClose}
    >
      <form onSubmit={handleSubmit} className="grid gap-4">
        {action.fields.length > 0 && (
          <CustomFieldsInputs
            fields={action.fields}
            draft={draft}
            errors={fieldErrors}
            mode="edit"
            disabled={isBusy}
            onChange={(name, value) => {
              setDraft((current) => ({ ...current, [name]: value }));
              if (fieldErrors[name]) {
                setFieldErrors((current) => {
                  const next = { ...current };
                  delete next[name];
                  return next;
                });
              }
            }}
          />
        )}
        {error && <ErrorMessage>{error}</ErrorMessage>}
        <DialogFooter>
          <Button variant="outline" onClick={handleClose} disabled={isBusy}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant={action.isDestructive ? "danger" : "default"}
            className="h-auto min-h-9 max-w-full py-1.5 whitespace-normal break-words"
            disabled={isBusy}
          >
            {action.label}
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
}
