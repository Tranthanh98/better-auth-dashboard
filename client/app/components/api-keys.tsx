import { useState } from "react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { ErrorMessage, Loading } from "@/components/page";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/card";
import { Status } from "@/components/user-status";
import { userApiKeys, type ApiKey } from "../lib/dashboard-api";
import { formatDate, formatRelative, plural } from "../lib/format";
import { useQuery } from "../lib/hooks";

const isExpired = ({ expiresAt }: ApiKey) =>
  expiresAt !== null && new Date(expiresAt).getTime() <= Date.now();

function KeyStatus({ apiKey }: { apiKey: ApiKey }) {
  if (isExpired(apiKey)) return <Status tone="warning">Expired</Status>;
  if (!apiKey.isEnabled) return <Status tone="warning">Disabled</Status>;
  return <Status tone="success">Active</Status>;
}

/** Keys from the API key plugin. They load on their own, because they can fail on their own. */
export function ApiKeys({
  userId,
  version,
  isBanned,
  canChange,
  isBusy,
  onRun,
  onConfirm,
}: {
  userId: string;
  version: number;
  isBanned: boolean;
  canChange: boolean;
  isBusy: boolean;
  /** Runs an action without a dialog, and reloads the user. */
  onRun: (action: () => Promise<unknown>) => Promise<void>;
  /** Wraps the action of a dialog, and reloads the user. */
  onConfirm: (
    action: () => Promise<unknown>
  ) => (form: FormData) => Promise<void>;
}) {
  const { data, error, isLoading, reload } = useQuery(`${userId}:${version}`, () =>
    userApiKeys.list(userId)
  );
  // The buttons depend on the status, which is old until the list has reloaded.
  const isDisabled = isBusy || isLoading;
  const [deleting, setDeleting] = useState<ApiKey | null>(null);

  return (
    <Panel title="API keys">
      {error && (
        <div className="p-4">
          <ErrorMessage onRetry={reload}>{error}</ErrorMessage>
        </div>
      )}
      {!data && !error && <Loading />}
      {data && isBanned && data.active > 0 && (
        <p role="status" className="bg-muted border-b px-4 py-3">
          This user is banned, but {plural(data.active, "active API key")} can
          still work. Disable or delete keys that should stop.
        </p>
      )}
      {data?.total === 0 && (
        <p className="text-muted-foreground px-4 py-3">None</p>
      )}
      <ul className="divide-y">
        {data?.apiKeys.map((apiKey) => {
          const label = apiKey.name || "Unnamed key";
          return (
            <li
              key={apiKey.id}
              className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3"
            >
              <div className="min-w-48 flex-1">
                <p className="flex flex-wrap items-center gap-x-3">
                  <span className="font-medium break-all">{label}</span>
                  {apiKey.start && (
                    <span className="text-muted-foreground font-mono text-[13px] break-all">
                      {apiKey.start}…
                    </span>
                  )}
                  <span className="text-[13px]">
                    <KeyStatus apiKey={apiKey} />
                  </span>
                </p>
                <p className="text-muted-foreground text-[13px]">
                  Created {formatDate(apiKey.createdAt)} ·{" "}
                  {apiKey.lastUsedAt
                    ? `Last used ${formatRelative(apiKey.lastUsedAt)}`
                    : "Never used"}{" "}
                  ·{" "}
                  {apiKey.expiresAt
                    ? `${isExpired(apiKey) ? "Expired" : "Expires"} ${formatDate(apiKey.expiresAt)}`
                    : "Does not expire"}
                </p>
              </div>
              {canChange && (
                <div className="flex shrink-0 flex-wrap justify-end gap-2">
                  {!isExpired(apiKey) && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={isDisabled}
                      aria-label={`${apiKey.isEnabled ? "Disable" : "Enable"} ${label}`}
                      onClick={() =>
                        void onRun(() =>
                          apiKey.isEnabled
                            ? userApiKeys.disable(userId, apiKey.id)
                            : userApiKeys.enable(userId, apiKey.id)
                        )
                      }
                    >
                      {apiKey.isEnabled ? "Disable" : "Enable"}
                    </Button>
                  )}
                  <Button
                    variant="destructive"
                    size="sm"
                    disabled={isDisabled}
                    aria-label={`Delete ${label}`}
                    onClick={() => setDeleting(apiKey)}
                  >
                    Delete
                  </Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {data && data.total > data.apiKeys.length && (
        <p className="text-muted-foreground border-t px-4 py-3 text-[13px]">
          Showing the newest {data.apiKeys.length} of {plural(data.total, "key")}
        </p>
      )}

      {deleting && (
        <ConfirmDialog
          title={`Delete ${deleting.name || "this API key"}?`}
          description="Apps and scripts that use this key stop working. This cannot be undone. To stop it for now, disable it instead."
          confirmLabel="Delete API key"
          onClose={() => setDeleting(null)}
          onConfirm={async (form) => {
            await onConfirm(() => userApiKeys.remove(userId, deleting.id))(
              form
            );
            setDeleting(null);
          }}
        />
      )}
    </Panel>
  );
}
