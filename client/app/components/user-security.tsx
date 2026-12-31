import { useState } from "react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { StatusMessage } from "@/components/page";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/card";
import { Status } from "@/components/user-status";
import {
  userSecurity,
  type Passkey,
  type UserSummary,
} from "../lib/dashboard-api";
import { formatDate, formatDateTime } from "../lib/format";

const ROW_CLASS =
  "flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3";

/** Two-factor authentication and passkeys, if the app uses them. */
export function UserSecurity({
  userId,
  name,
  summary: { security, signInMethods },
  canChange,
  isBusy,
  onRun,
  onConfirm,
}: {
  userId: string;
  name: string;
  summary: UserSummary;
  canChange: boolean;
  isBusy: boolean;
  /** Runs an action without a dialog, and reloads the user. */
  onRun: (action: () => Promise<unknown>) => Promise<void>;
  /** Wraps the action of a dialog, and reloads the user. */
  onConfirm: (
    action: () => Promise<unknown>
  ) => (form: FormData) => Promise<void>;
}) {
  const [dialog, setDialog] = useState<"two-factor" | Passkey | null>(null);
  const [keepsDevices, setKeepsDevices] = useState(false);
  const { twoFactor, passkeys } = security;
  if (!twoFactor && !passkeys) return null;

  const close = () => setDialog(null);
  const confirm =
    (action: () => Promise<unknown>) => async (form: FormData) => {
      await onConfirm(action)(form);
      close();
    };
  const isLastMethod = signInMethods.length === 0 && passkeys?.length === 1;

  return (
    <Panel title="Sign-in security">
      {keepsDevices && (
        <div className="p-4 pb-1">
          <StatusMessage onDismiss={() => setKeepsDevices(false)}>
            Two-factor is off, but this app stores trusted devices where they
            cannot be removed. If the user turns it on again, devices that they
            trusted before still skip the code until that trust ends. If a device
            was stolen, also set a new password.
          </StatusMessage>
        </div>
      )}
      <div className="divide-y">
        {twoFactor && (
          <div className={ROW_CLASS}>
            <div className="min-w-56 flex-1">
              <p className="font-medium">Two-factor authentication</p>
              <p className="text-muted-foreground text-[13px]">
                {twoFactor.lockedUntil ? (
                  <Status tone="warning">
                    Locked until {formatDateTime(twoFactor.lockedUntil)} after
                    too many wrong codes
                  </Status>
                ) : twoFactor.isEnabled ? (
                  <Status tone="success">On</Status>
                ) : (
                  "Off"
                )}
              </p>
            </div>
            {canChange && twoFactor.isEnabled && (
              <div className="flex shrink-0 flex-wrap justify-end gap-2">
                {twoFactor.lockedUntil && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={isBusy}
                    onClick={() =>
                      void onRun(() => userSecurity.unlockTwoFactor(userId))
                    }
                  >
                    Unlock
                  </Button>
                )}
                <Button
                  variant="destructive"
                  size="sm"
                  disabled={isBusy}
                  onClick={() => setDialog("two-factor")}
                >
                  Turn off
                </Button>
              </div>
            )}
          </div>
        )}
        {passkeys?.length === 0 && (
          <div className={ROW_CLASS}>
            <div>
              <p className="font-medium">Passkeys</p>
              <p className="text-muted-foreground text-[13px]">None</p>
            </div>
          </div>
        )}
        {passkeys?.map((passkey) => (
          <div key={passkey.id} className={ROW_CLASS}>
            <div className="min-w-48 flex-1">
              <p className="font-medium break-words">
                {passkey.name || "Unnamed passkey"}
              </p>
              <p className="text-muted-foreground text-[13px]">
                Passkey ·{" "}
                {passkey.isSynced ? "Synced between devices" : "On one device"}
                {passkey.createdAt &&
                  ` · Added ${formatDate(passkey.createdAt)}`}
              </p>
            </div>
            {canChange && (
              <Button
                variant="destructive"
                size="sm"
                disabled={isBusy}
                aria-label={`Delete ${passkey.name || "unnamed passkey"}`}
                onClick={() => setDialog(passkey)}
              >
                Delete
              </Button>
            )}
          </div>
        ))}
      </div>

      {dialog === "two-factor" && (
        <ConfirmDialog
          title={`Turn off two-factor for ${name}?`}
          description="Make sure that the request really comes from this user. They can then sign in without a code, and need to set it up again. If their phone was stolen, also sign them out everywhere."
          confirmLabel="Turn off"
          onClose={close}
          onConfirm={confirm(async () => {
            const { hasForgottenDevices } =
              await userSecurity.disableTwoFactor(userId);
            setKeepsDevices(!hasForgottenDevices);
          })}
        />
      )}
      {dialog && dialog !== "two-factor" && (
        <ConfirmDialog
          title={`Delete ${dialog.name || "this passkey"}?`}
          description={
            isLastMethod
              ? "The user has no password or linked account. Without this passkey, they may lose access."
              : "The user can no longer sign in with it. They can add a new one."
          }
          confirmLabel="Delete passkey"
          onClose={close}
          onConfirm={confirm(() =>
            userSecurity.deletePasskey(userId, dialog.id)
          )}
        />
      )}
    </Panel>
  );
}
