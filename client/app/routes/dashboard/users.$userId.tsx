import { useState, type ReactNode } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { ApiKeys } from "@/components/api-keys";
import { AuditHistory } from "@/components/audit-history";
import { Avatar } from "@/components/avatar";
import { BanFields, readBanForm } from "@/components/ban-fields";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { ActionsPanel } from "@/components/custom-actions";
import { CustomFieldsPanel } from "@/components/custom-fields";
import {
  CustomSections,
  useCustomSections,
} from "@/components/custom-sections";
import {
  ErrorMessage,
  Loading,
  PageHeader,
  StatusMessage,
} from "@/components/page";
import { Button } from "@/components/ui/button";
import { Card, Panel } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { UserSecurity } from "@/components/user-security";
import { UserStatus } from "@/components/user-status";
import { useAccess, useAuth } from "../../contexts/auth-context";
import { adminApi, type Session, type User } from "../../lib/auth-client";
import {
  can,
  customActions,
  customSections,
  fetchUser,
  fetchUserSummary,
  unwrap,
  userCustomFields,
  type UserSummary,
} from "../../lib/dashboard-api";
import {
  describeDevice,
  formatDate,
  formatDateTime,
  formatRelative,
  getCountryName,
  getProviderName,
} from "../../lib/format";
import { getErrorMessage, useQuery } from "../../lib/hooks";

type DialogType = "edit" | "password" | "ban" | "delete" | "sessions";

export default function UserDetailPage() {
  const { userId } = useParams();
  return <UserDetail key={userId} userId={userId!} />;
}

function UserDetail({ userId }: { userId: string }) {
  const access = useAccess();
  const { refresh: refreshAuth } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const {
    data: user,
    error,
    reload,
  } = useQuery(userId, () => fetchUser(userId));
  const summary = useQuery(userId, async () =>
    access.hasPlugin ? fetchUserSummary(userId) : null
  );
  const shouldLoadActions = access.hasPlugin && access.actions.hasUser;
  const userActions = useQuery(
    shouldLoadActions ? userId : "disabled",
    async () => (shouldLoadActions ? customActions.listForUser(userId) : null)
  );
  const shouldLoadSections = access.hasPlugin && access.sections.hasUser;
  const userSections = useCustomSections(
    shouldLoadSections ? userId : null,
    (sectionId) => customSections.listForUser(userId, sectionId)
  );
  const [dialog, setDialog] = useState<DialogType | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionStatus, setActionStatus] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  /** Reloads the history and sessions after a change. */
  const [version, setVersion] = useState(0);

  if (!user) {
    return error ? (
      <div className="grid gap-4">
        <PageHeader title="User" back={{ to: "/users", label: "Users" }} />
        <ErrorMessage onRetry={reload}>{error}</ErrorMessage>
      </div>
    ) : (
      <Loading />
    );
  }

  const refresh = async () => {
    setVersion((current) => current + 1);
    // A new role can change what is possible with this user.
    await Promise.all([
      reload(),
      summary.reload(),
      shouldLoadActions ? userActions.reload() : Promise.resolve(),
      shouldLoadSections ? userSections.reload() : Promise.resolve(),
    ]);
  };
  /** For dialogs: they show errors themselves. */
  const confirm =
    (action: (form: FormData) => Promise<unknown>) =>
    async (form: FormData) => {
      try {
        await action(form);
      } catch (err) {
        setVersion((current) => current + 1);
        throw err;
      }
      setDialog(null);
      setActionError(null);
      await refresh();
    };
  /** For buttons without a dialog. */
  const run = async (action: () => Promise<unknown>) => {
    setIsBusy(true);
    setActionError(null);
    try {
      await action();
    } catch (err) {
      setActionError(getErrorMessage(err));
    }
    await refresh();
    setIsBusy(false);
  };
  const impersonate = async () => {
    if (import.meta.env.VITE_DEMO) {
      setIsBusy(true);
      setActionError(null);
      try {
        await unwrap(adminApi.impersonateUser({ userId }));
        await refreshAuth();
      } catch (err) {
        setActionError(getErrorMessage(err));
        setIsBusy(false);
      }
      return;
    }
    await run(async () => {
      await unwrap(adminApi.impersonateUser({ userId }));
      window.location.href = "/";
    });
  };

  const name = user.name || user.email;
  const canUser = (action: string) => can(access, "user", action);
  const canRevoke = can(access, "session", "revoke");
  const isSelf = user.id === access.user.id;
  // Without the plugin, only the default admin role is known.
  const isProtected = summary.data?.isProtected ?? false;
  const canImpersonate = access.hasPlugin
    ? (summary.data?.canImpersonate ?? true)
    : user.role !== "admin";
  /** Actions wait until it is known whether the user is protected. */
  const isLocked =
    isBusy || isProtected || (summary.isLoading && !summary.data);
  const hasDangerZone = canUser("ban") || canUser("delete") || canRevoke;
  const showActionsPanel =
    shouldLoadActions &&
    !isProtected &&
    (userActions.isLoading ||
      Boolean(userActions.error) ||
      (userActions.data?.length ?? 0) > 0);
  const hasSideColumn = hasDangerZone || showActionsPanel;
  const tabs = [
    { id: "overview", label: "Overview" },
    ...(can(access, "session", "list") && !isProtected
      ? [{ id: "sessions", label: "Sessions" }]
      : []),
    ...(access.organizations
      ? [{ id: "organizations", label: "Organizations" }]
      : []),
    ...(access.canViewAuditLog ? [{ id: "history", label: "History" }] : []),
  ];
  const tab = tabs.find(({ id }) => id === params.get("tab"))?.id ?? "overview";

  return (
    <div className="grid gap-4">
      <PageHeader
        title={name}
        back={{ to: "/users", label: "Users" }}
        detail={
          <span className="flex flex-wrap items-center gap-x-3">
            {user.name && <span className="break-all">{user.email}</span>}
            <UserStatus user={user} />
          </span>
        }
        actions={
          <>
            {(canUser("update") || canUser("set-role")) && (
              <Button
                variant="outline"
                disabled={isLocked}
                onClick={() => setDialog("edit")}
              >
                Edit
              </Button>
            )}
            {canUser("set-password") && (
              <Button
                variant="outline"
                disabled={isLocked}
                onClick={() => setDialog("password")}
              >
                Set password
              </Button>
            )}
            {canUser("impersonate") && (
              <Button
                onClick={impersonate}
                disabled={isLocked || isSelf || !canImpersonate}
                title={
                  !isLocked && !isSelf && !canImpersonate
                    ? "Admins cannot be impersonated"
                    : undefined
                }
              >
                Impersonate
              </Button>
            )}
          </>
        }
      />
      {actionError && <ErrorMessage>{actionError}</ErrorMessage>}
      {actionStatus && (
        <StatusMessage onDismiss={() => setActionStatus(null)}>
          {actionStatus}
        </StatusMessage>
      )}
      {isProtected && (
        <p className="bg-muted border px-4 py-3">
          You can only view this user, because they have permissions that you do
          not have.
        </p>
      )}
      <nav aria-label="User" className="flex gap-5 overflow-x-auto border-b">
        {tabs.map(({ id, label }) => (
          <Link
            key={id}
            to={id === "overview" ? "?" : `?tab=${id}`}
            replace
            aria-current={id === tab ? "page" : undefined}
            className="text-muted-foreground hover:text-foreground aria-[current=page]:border-brand aria-[current=page]:text-foreground flex h-10 items-center border-b-2 border-transparent focus-visible:-outline-offset-2 aria-[current=page]:font-medium"
          >
            {label}
          </Link>
        ))}
      </nav>

      {tab === "overview" && (
        <div
          className={
            hasSideColumn
              ? "grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_24rem]"
              : undefined
          }
        >
          <div className="grid gap-4">
            <Account user={user} summary={summary.data} />
            {summary.data && (
              <CustomFieldsPanel
                fields={access.customFields.user}
                values={summary.data.customFields}
                canEdit={canUser("update") && !isProtected}
                isDisabled={isLocked}
                onSave={async (fields) => {
                  try {
                    await userCustomFields.update(userId, fields);
                  } catch (err) {
                    setVersion((current) => current + 1);
                    throw err;
                  }
                  setActionError(null);
                  await refresh();
                }}
              />
            )}
            {summary.data && (
              <UserSecurity
                userId={userId}
                name={name}
                summary={summary.data}
                canChange={canUser("set-password") && !isProtected && !isSelf}
                isBusy={isBusy}
                onRun={run}
                onConfirm={confirm}
              />
            )}
            {access.hasPlugin && access.hasApiKeys && (
              <ApiKeys
                userId={userId}
                version={version}
                isBanned={Boolean(user.banned)}
                canChange={canRevoke && !isProtected}
                isBusy={isLocked}
                onRun={run}
                onConfirm={confirm}
              />
            )}
            {shouldLoadSections && (
              <CustomSections
                sections={userSections.data}
                isLoading={userSections.isLoading}
                error={userSections.error}
                retryingIds={userSections.retryingIds}
                onRetryAll={userSections.reload}
                onRetrySection={userSections.retrySection}
              />
            )}
          </div>
          {hasSideColumn && (
            <div className="grid gap-4">
              {showActionsPanel && (
                <ActionsPanel
                  actions={userActions.data}
                  isLoading={userActions.isLoading}
                  error={userActions.error}
                  isDisabled={isLocked}
                  onRetry={userActions.reload}
                  onRun={(action, input, runId) =>
                    customActions.runForUser(userId, action.id, input, runId)
                  }
                  onCloseAfterFailure={refresh}
                  onSuccess={async (message) => {
                    setActionError(null);
                    setActionStatus(message);
                    await refresh();
                  }}
                />
              )}
              {hasDangerZone && (
                <Panel title="Danger zone">
                  {canUser("ban") && (
                    <DangerAction
                      title={user.banned ? "Unban user" : "Ban user"}
                      note={
                        user.banned
                          ? "Lets them sign in again."
                          : "Blocks sign-in and ends their sessions."
                      }
                      disabled={isLocked || (isSelf && !user.banned)}
                      onClick={() =>
                        user.banned
                          ? void run(() =>
                              unwrap(adminApi.unbanUser({ userId }))
                            )
                          : setDialog("ban")
                      }
                    />
                  )}
                  {canRevoke && (
                    <DangerAction
                      title="Sign out everywhere"
                      note="Ends all their sessions."
                      disabled={isLocked}
                      onClick={() => setDialog("sessions")}
                    />
                  )}
                  {canUser("delete") && (
                    <DangerAction
                      title="Delete user"
                      note="Removes the account. This cannot be undone."
                      disabled={isLocked || isSelf}
                      onClick={() => setDialog("delete")}
                    />
                  )}
                  {isSelf && (canUser("ban") || canUser("delete")) && (
                    <p className="text-muted-foreground px-4 py-3 text-[13px]">
                      You cannot ban or delete your own account.
                    </p>
                  )}
                </Panel>
              )}
            </div>
          )}
        </div>
      )}
      {tab === "sessions" && (
        <Sessions userId={userId} version={version} onChanged={refresh} />
      )}
      {tab === "organizations" && <Organizations summary={summary} />}
      {tab === "history" && (
        <AuditHistory targetId={userId} version={version} isUser />
      )}

      {dialog === "edit" && (
        <EditDialog
          user={user}
          onClose={() => setDialog(null)}
          onConfirm={confirm}
        />
      )}
      {dialog === "password" && (
        <ConfirmDialog
          title={`Set password for ${name}`}
          description="Their current password stops working."
          confirmLabel="Set password"
          isDestructive={false}
          onClose={() => setDialog(null)}
          onConfirm={confirm((form) => {
            const newPassword = String(form.get("password"));
            if (newPassword !== form.get("confirmPassword")) {
              return Promise.reject(new Error("Passwords do not match"));
            }
            return unwrap(adminApi.setUserPassword({ userId, newPassword }));
          })}
        >
          <Field label="New password" hint="At least 8 characters">
            {(control) => (
              <Input
                {...control}
                name="password"
                type="password"
                autoComplete="new-password"
                minLength={8}
                required
              />
            )}
          </Field>
          <Field label="Confirm password">
            {(control) => (
              <Input
                {...control}
                name="confirmPassword"
                type="password"
                autoComplete="new-password"
                required
              />
            )}
          </Field>
        </ConfirmDialog>
      )}
      {dialog === "ban" && (
        <ConfirmDialog
          title={`Ban ${name}?`}
          description="They are signed out and cannot sign in while the ban lasts."
          confirmLabel="Ban user"
          onClose={() => setDialog(null)}
          onConfirm={confirm((form) =>
            unwrap(adminApi.banUser({ userId, ...readBanForm(form) }))
          )}
        >
          <BanFields />
        </ConfirmDialog>
      )}
      {dialog === "sessions" && (
        <ConfirmDialog
          title={`Sign out ${name} everywhere?`}
          description="All their sessions end. They can sign in again."
          confirmLabel="Sign out"
          onClose={() => setDialog(null)}
          onConfirm={confirm(() =>
            unwrap(adminApi.revokeUserSessions({ userId }))
          )}
        />
      )}
      {dialog === "delete" && (
        <ConfirmDialog
          title={`Delete ${name}?`}
          description={`The account and its sessions are removed. This cannot be undone.${
            access.hasPlugin && access.hasApiKeys
              ? " API keys can keep working, so delete those first."
              : ""
          }`}
          confirmLabel="Delete user"
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            await unwrap(adminApi.removeUser({ userId }));
            navigate("/users");
          }}
        />
      )}
    </div>
  );
}

function DangerAction({
  title,
  note,
  disabled,
  onClick,
}: {
  title: string;
  note: string;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 border-b px-4 py-3 last:border-b-0">
      <p className="text-muted-foreground text-[13px]">{note}</p>
      <Button
        variant="destructive"
        size="sm"
        disabled={disabled}
        onClick={onClick}
      >
        {title}
      </Button>
    </div>
  );
}

function Account({
  user,
  summary,
}: {
  user: User;
  summary: UserSummary | null;
}) {
  const facts: [string, ReactNode][] = [
    ["User ID", <span className="font-mono text-[13px]">{user.id}</span>],
    [
      "Email",
      `${user.email} (${user.emailVerified ? "verified" : "not verified"})`,
    ],
    ["Role", user.role || "user"],
    ...(summary
      ? [
          [
            "Sign-in methods",
            summary.signInMethods.map(getProviderName).join(", ") || "None",
          ] as [string, ReactNode],
        ]
      : []),
    ...(summary?.activity
      ? ([
          [
            "Last seen",
            summary.activity.lastSeenAt
              ? formatRelative(summary.activity.lastSeenAt)
              : "Not recorded",
          ],
          ...(summary.activity.country
            ? [["Country", getCountryName(summary.activity.country)]]
            : []),
        ] as [string, ReactNode][])
      : []),
    ["Joined", formatDateTime(user.createdAt)],
    ["Updated", formatDateTime(user.updatedAt)],
    ...(user.banned
      ? ([
          ["Ban reason", user.banReason || "None given"],
          [
            "Ban ends",
            user.banExpires ? formatDateTime(user.banExpires) : "When unbanned",
          ],
        ] as [string, ReactNode][])
      : []),
  ];
  return (
    <Panel title="Account">
      <dl className="divide-y">
        {facts.map(([label, value]) => (
          <div
            key={label}
            className="grid gap-x-4 px-4 py-2.5 sm:grid-cols-[10rem_1fr]"
          >
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="break-words">{value}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}

function EditDialog({
  user,
  onClose,
  onConfirm,
}: {
  user: User;
  onClose: () => void;
  onConfirm: (
    action: (form: FormData) => Promise<unknown>
  ) => (form: FormData) => Promise<void>;
}) {
  const access = useAccess();
  const { userRoles } = access;
  const canUpdate = can(access, "user", "update");
  const canSetEmail = canUpdate && can(access, "user", "set-email");
  const canSetRole = can(access, "user", "set-role");
  const currentRole = user.role || "user";
  // Custom roles and combinations such as "admin,support".
  const roles = userRoles.includes(currentRole)
    ? userRoles
    : [currentRole, ...userRoles];
  return (
    <ConfirmDialog
      title="Edit user"
      confirmLabel="Save"
      isDestructive={false}
      onClose={onClose}
      onConfirm={onConfirm(async (form) => {
        if (canUpdate) {
          await unwrap(
            adminApi.updateUser({
              userId: user.id,
              data: {
                name: String(form.get("name")),
                ...(canSetEmail && {
                  email: String(form.get("email")),
                  emailVerified: form.get("emailVerified") === "on",
                }),
              },
            })
          );
        }
        const role = String(form.get("role"));
        if (canSetRole && role !== currentRole) {
          await unwrap(
            adminApi.setRole({
              userId: user.id,
              role: role as "user" | "admin",
            })
          );
        }
      })}
    >
      {canUpdate && (
        <Field label="Name">
          {(control) => (
            <Input {...control} name="name" defaultValue={user.name ?? ""} />
          )}
        </Field>
      )}
      {canSetEmail && (
        <>
          <Field label="Email address">
            {(control) => (
              <Input
                {...control}
                name="email"
                type="email"
                defaultValue={user.email}
                required
              />
            )}
          </Field>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              name="emailVerified"
              defaultChecked={user.emailVerified}
              className="accent-brand size-4"
            />
            Email verified
          </label>
        </>
      )}
      {canSetRole && (
        <Field label="Role">
          {(control) => (
            <Select {...control} name="role" defaultValue={currentRole}>
              {roles.map((role) => (
                <option key={role}>{role}</option>
              ))}
            </Select>
          )}
        </Field>
      )}
    </ConfirmDialog>
  );
}

function Sessions({
  userId,
  version,
  onChanged,
}: {
  userId: string;
  version: number;
  onChanged: () => Promise<void>;
}) {
  const canRevoke = can(useAccess(), "session", "revoke");
  const { data, error, reload } = useQuery(`${userId}:${version}`, async () => {
    const { sessions } = await unwrap(adminApi.listUserSessions({ userId }));
    return sessions as Session[];
  });
  const [busyToken, setBusyToken] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const revoke = async (sessionToken: string) => {
    setBusyToken(sessionToken);
    setActionError(null);
    try {
      await unwrap(adminApi.revokeUserSession({ sessionToken }));
    } catch (err) {
      setActionError(getErrorMessage(err));
    }
    await onChanged();
    setBusyToken(null);
  };

  return (
    <div className="grid gap-4">
      {error && <ErrorMessage onRetry={reload}>{error}</ErrorMessage>}
      {actionError && <ErrorMessage>{actionError}</ErrorMessage>}
      {!data && !error && <Loading />}
      {data && (
        <Card>
          {data.length === 0 && (
            <p className="text-muted-foreground p-8 text-center">
              No active sessions
            </p>
          )}
          <ul className="divide-y">
            {data.map((session) => (
              <li
                key={session.id}
                className="flex items-center gap-4 px-4 py-2.5"
              >
                <div className="min-w-0 flex-1">
                  <p
                    className="truncate font-medium"
                    title={session.userAgent ?? undefined}
                  >
                    {describeDevice(session.userAgent)}
                  </p>
                  <p className="text-muted-foreground text-[13px]">
                    {session.ipAddress || "Unknown IP address"} · Signed in{" "}
                    {formatRelative(session.createdAt)} · Expires{" "}
                    {formatDate(session.expiresAt)}
                  </p>
                </div>
                {canRevoke && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busyToken !== null}
                    onClick={() => void revoke(session.token)}
                  >
                    Sign out
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

function Organizations({
  summary,
}: {
  summary: {
    data: UserSummary | null;
    error: string | null;
    reload: () => void;
  };
}) {
  if (summary.error) {
    return (
      <ErrorMessage onRetry={summary.reload}>{summary.error}</ErrorMessage>
    );
  }
  if (!summary.data) return <Loading />;
  const organizations = summary.data.organizations ?? [];
  return (
    <Card>
      {organizations.length === 0 && (
        <p className="text-muted-foreground p-8 text-center">
          Not a member of any organization
        </p>
      )}
      <ul className="divide-y">
        {organizations.map((organization) => (
          <li key={organization.id}>
            <Link
              to={`/organizations/${encodeURIComponent(organization.id)}`}
              className="hover:bg-muted flex items-center gap-3 px-4 py-2.5 focus-visible:-outline-offset-2"
            >
              <Avatar name={organization.name} />
              <span className="min-w-0 flex-1 truncate">
                <span className="font-medium">{organization.name}</span>{" "}
                <span className="text-muted-foreground">
                  {organization.slug}
                </span>
              </span>
              <span>{organization.role}</span>
              <span className="text-muted-foreground text-[13px]">
                Joined {formatDate(organization.joinedAt)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}
