import { useEffect, useRef, useState, type FormEvent } from "react";
import { useBlocker } from "react-router";
import { BanFields, readBanForm } from "@/components/ban-fields";
import { ErrorMessage } from "@/components/page";
import { Button } from "@/components/ui/button";
import { Dialog, DialogFooter } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  runBulkAction,
  type BulkAction,
  type BulkProgress,
  type BulkResult,
  type SelectedUser,
} from "../lib/bulk-users";
import { useAccess } from "../contexts/auth-context";
import { bulkUserApi } from "../lib/dashboard-api";

type Phase = "confirm" | "running" | "done";

function formatUsers(count: number) {
  return count === 1 ? "1 user" : `${count} users`;
}

const ACTION_COPY: Record<
  BulkAction,
  {
    title: (count: number) => string;
    description: string;
    running: (count: number) => string;
    confirm: (count: number) => string;
    past: string;
    isDestructive: boolean;
  }
> = {
  ban: {
    title: (count) => `Ban ${formatUsers(count)}?`,
    description: "They are signed out and cannot sign in while the ban lasts.",
    running: (count) => `Banning ${formatUsers(count)}…`,
    confirm: (count) => `Ban ${formatUsers(count)}`,
    past: "banned",
    isDestructive: true,
  },
  unban: {
    title: (count) => `Unban ${formatUsers(count)}?`,
    description: "They will be able to sign in again.",
    running: (count) => `Unbanning ${formatUsers(count)}…`,
    confirm: (count) => `Unban ${formatUsers(count)}`,
    past: "unbanned",
    isDestructive: false,
  },
  revoke: {
    title: (count) => `Sign out ${formatUsers(count)} everywhere?`,
    description: "All their sessions end. They can sign in again.",
    running: (count) => `Signing out ${formatUsers(count)}…`,
    confirm: () => "Sign out",
    past: "signed out",
    isDestructive: true,
  },
  delete: {
    title: (count) => `Delete ${formatUsers(count)}?`,
    description:
      "Their accounts and sessions are removed. This cannot be undone.",
    running: (count) => `Deleting ${formatUsers(count)}…`,
    confirm: (count) => `Delete ${formatUsers(count)}`,
    past: "deleted",
    isDestructive: true,
  },
};

export function BulkUserDialog({
  action,
  targets: initialTargets,
  onFinish,
  onClose,
}: {
  action: BulkAction;
  targets: SelectedUser[];
  onFinish: (result: BulkResult) => void;
  onClose: () => void;
}) {
  // Keep the list fixed while open so updating selection on completion does not clear it.
  const access = useAccess();
  const [targets] = useState(initialTargets);
  const [phase, setPhase] = useState<Phase>("confirm");
  const [typedCount, setTypedCount] = useState("");
  const [isStopping, setIsStopping] = useState(false);
  const [progress, setProgress] = useState<BulkProgress>({
    completed: 0,
    total: targets.length,
    retryWaitSeconds: null,
  });
  const [result, setResult] = useState<BulkResult | null>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);

  const isRunning = phase === "running";
  const blocker = useBlocker(isRunning);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      controllerRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!isRunning) {
      if (blocker.state === "blocked") blocker.reset();
      return;
    }
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [isRunning, blocker]);

  const copy = ACTION_COPY[action];
  const count = targets.length;
  const alreadyBannedCount =
    action === "ban" ? targets.filter((user) => user.banned).length : 0;

  const stop = () => {
    setIsStopping(true);
    controllerRef.current?.abort();
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const banInput = action === "ban" ? readBanForm(form) : null;
    const runOne = (userId: string) => {
      switch (action) {
        case "ban":
          return bulkUserApi.ban(
            userId,
            banInput?.banReason,
            banInput?.banExpiresIn
          );
        case "unban":
          return bulkUserApi.unban(userId);
        case "revoke":
          return bulkUserApi.revokeSessions(userId);
        case "delete":
          return bulkUserApi.remove(userId);
      }
    };

    const controller = new AbortController();
    controllerRef.current = controller;
    setPhase("running");
    setIsStopping(false);
    const outcome = await runBulkAction(targets, runOne, {
      signal: controller.signal,
      onProgress: (next) => {
        if (mountedRef.current) setProgress(next);
      },
    });
    if (!mountedRef.current) return;
    setResult(outcome);
    setPhase("done");
    onFinish(outcome);
  };

  const title =
    phase === "confirm"
      ? copy.title(count)
      : phase === "running"
        ? copy.running(count)
        : result?.stoppedByUser || result?.stopReason
          ? "Action stopped"
          : result && result.failures.length > 0
            ? "Finished with errors"
            : "Done";

  const canConfirm = action !== "delete" || typedCount.trim() === String(count);

  const percent =
    progress.total > 0
      ? Math.round((progress.completed / progress.total) * 100)
      : 0;

  return (
    <Dialog
      title={title}
      description={phase === "confirm" ? copy.description : undefined}
      onClose={() => !isRunning && onClose()}
    >
      {phase === "confirm" && (
        <form onSubmit={handleSubmit} className="grid gap-4">
          <ul
            aria-label="Selected users"
            className="bg-muted max-h-40 divide-y overflow-y-auto rounded-md border text-[13px]"
          >
            {targets.map((user) => (
              <li
                key={user.id}
                className="truncate px-3 py-1.5"
                title={user.email}
              >
                {user.email}
              </li>
            ))}
          </ul>
          {alreadyBannedCount > 0 && (
            <p className="bg-muted rounded-md border px-3 py-2 text-[13px]">
              {alreadyBannedCount === 1
                ? "1 selected user is already banned."
                : `${alreadyBannedCount} selected users are already banned.`}{" "}
              Banning them again changes their reason and end date.
            </p>
          )}
          {action === "ban" && (
            <BanFields hint="Saved with the ban. Users may see it." />
          )}
          {action === "delete" && access.hasApiKeys && (
            <p className="bg-muted rounded-md border px-3 py-2 text-[13px]">
              API keys of deleted users can keep working. Delete them on the
              user pages first.
            </p>
          )}
          {action === "delete" && (
            <Field label={`Type ${count} to confirm`}>
              {(control) => (
                <Input
                  {...control}
                  inputMode="numeric"
                  autoComplete="off"
                  value={typedCount}
                  onChange={(event) => setTypedCount(event.target.value)}
                />
              )}
            </Field>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant={copy.isDestructive ? "danger" : "default"}
              disabled={!canConfirm}
            >
              {copy.confirm(count)}
            </Button>
          </DialogFooter>
        </form>
      )}

      {phase === "running" && (
        <div className="grid gap-4">
          <div className="grid gap-2">
            <div className="flex items-center justify-between gap-2">
              <p role="status" className="font-medium">
                {progress.completed} of {progress.total}
              </p>
              <span className="text-muted-foreground font-mono text-[13px]">
                {percent}%
              </span>
            </div>
            <div
              role="progressbar"
              aria-valuenow={progress.completed}
              aria-valuemin={0}
              aria-valuemax={progress.total}
              className="bg-accent h-2 overflow-hidden rounded-sm"
            >
              <div className="bg-brand h-2" style={{ width: `${percent}%` }} />
            </div>
            {progress.retryWaitSeconds !== null && (
              <p className="text-muted-foreground text-[13px]">
                Too many requests.{" "}
                {progress.retryWaitSeconds >= 1
                  ? `Waiting ${Math.ceil(progress.retryWaitSeconds)} s before retrying…`
                  : "Waiting before retrying…"}
              </p>
            )}
          </div>
          {blocker.state === "blocked" && (
            <div className="bg-muted grid gap-3 rounded-md border p-3">
              <p className="text-[13px]">
                This action is still running. Leaving stops it; users already
                processed stay changed.
              </p>
              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => blocker.reset()}
                >
                  Stay
                </Button>
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => {
                    stop();
                    blocker.proceed();
                  }}
                >
                  Leave and stop
                </Button>
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={stop} disabled={isStopping}>
              {isStopping ? "Stopping…" : "Stop"}
            </Button>
          </DialogFooter>
        </div>
      )}

      {phase === "done" && result && (
        <div className="grid gap-4">
          <p>
            {result.failures.length === 0 && result.unprocessed.length === 0
              ? `${formatUsers(result.succeeded)} ${copy.past}.`
              : [
                  `${result.succeeded} succeeded`,
                  ...(result.failures.length > 0
                    ? [`${result.failures.length} failed`]
                    : []),
                  ...(result.unprocessed.length > 0
                    ? [`${result.unprocessed.length} not processed`]
                    : []),
                ].join(", ") + "."}
          </p>
          {result.stopReason && (
            <ErrorMessage>{result.stopReason}</ErrorMessage>
          )}
          {result.failures.length > 0 && (
            <ul
              aria-label="Failed users"
              className="border-destructive/40 bg-destructive/5 divide-destructive/20 max-h-56 divide-y overflow-y-auto rounded-md border text-[13px]"
            >
              {result.failures.map(({ user, reason }) => (
                <li key={user.id} className="grid gap-0.5 px-3 py-2">
                  <span className="truncate font-medium" title={user.email}>
                    {user.email}
                  </span>
                  <span className="text-destructive break-words">{reason}</span>
                </li>
              ))}
            </ul>
          )}
          {result.remaining.length > 0 && (
            <p className="text-muted-foreground text-[13px]">
              {result.failures.length > 0 && result.unprocessed.length > 0
                ? "Failed and unprocessed users stay selected so you can try again."
                : result.failures.length > 0
                  ? "Failed users stay selected so you can try again."
                  : "Unprocessed users stay selected so you can try again."}
            </p>
          )}
          <DialogFooter>
            <Button onClick={onClose}>Close</Button>
          </DialogFooter>
        </div>
      )}
    </Dialog>
  );
}
