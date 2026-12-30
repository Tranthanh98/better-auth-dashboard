import { useState, type ReactNode } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { AuditHistory } from "@/components/audit-history";
import { Avatar } from "@/components/avatar";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { ErrorMessage, Loading, PageHeader } from "@/components/page";
import { Button } from "@/components/ui/button";
import { Card, Panel } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { UserStatus } from "@/components/user-status";
import { useAccess } from "../../contexts/auth-context";
import { adminApi, type Session, type User } from "../../lib/auth-client";
import {
  fetchUser,
  fetchUserSummary,
  unwrap,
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

const DAY_SECONDS = 24 * 60 * 60;
type DialogType = "edit" | "password" | "ban" | "delete" | "sessions";

export default function UserDetailPage() {
  const { userId } = useParams();
  return <UserDetail key={userId} userId={userId!} />;
}

function UserDetail({ userId }: { userId: string }) {
  const access = useAccess();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { data: user, error, reload } = useQuery(userId, () => fetchUser(userId));
  const summary = useQuery(userId, async () =>
    access.hasPlugin ? fetchUserSummary(userId) : null
  );
  const [dialog, setDialog] = useState<DialogType | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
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
    await reload();
  };
  /** For dialogs: they show errors themselves. */
  const confirm = (action: (form: FormData) => Promise<unknown>) =>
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
  const impersonate = () =>
    run(async () => {
      await unwrap(adminApi.impersonateUser({ userId }));
      window.location.href = "/";
    });

  const name = user.name || user.email;
  const isAdmin = user.role === "admin";
  const tabs = [
    { id: "overview", label: "Overview" },
    { id: "sessions", label: "Sessions" },
    ...(access.organizations ? [{ id: "organizations", label: "Organizations" }] : []),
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
            <Button variant="outline" onClick={() => setDialog("edit")}>
              Edit
            </Button>
            <Button variant="outline" onClick={() => setDialog("password")}>
              Set password
            </Button>
            <Button
              onClick={impersonate}
              disabled={isAdmin || isBusy}
              title={isAdmin ? "Admins cannot be impersonated" : undefined}
            >
              Impersonate
            </Button>
          </>
        }
      />
      {actionError && <ErrorMessage>{actionError}</ErrorMessage>}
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
        <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_24rem]">
          <Account user={user} summary={summary.data} />
          <Panel title="Danger zone">
            <DangerAction
              title={user.banned ? "Unban user" : "Ban user"}
              note={
                user.banned
                  ? "Lets them sign in again."
                  : "Blocks sign-in and ends their sessions."
              }
              disabled={isBusy || (isAdmin && !user.banned)}
              onClick={() =>
                user.banned
                  ? void run(() => unwrap(adminApi.unbanUser({ userId })))
                  : setDialog("ban")
              }
            />
            <DangerAction
              title="Sign out everywhere"
              note="Ends all their sessions."
              disabled={isBusy}
              onClick={() => setDialog("sessions")}
            />
            <DangerAction
              title="Delete user"
              note="Removes the account. This cannot be undone."
              disabled={isBusy || isAdmin}
              onClick={() => setDialog("delete")}
            />
            {isAdmin && (
              <p className="text-muted-foreground px-4 py-3 text-[13px]">
                Admins cannot be banned, deleted or impersonated. Change the role
                first.
              </p>
            )}
          </Panel>
        </div>
      )}
      {tab === "sessions" && (
        <Sessions userId={userId} version={version} onChanged={refresh} />
      )}
      {tab === "organizations" && <Organizations summary={summary} />}
      {tab === "history" && <AuditHistory targetId={userId} version={version} />}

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
            unwrap(
              adminApi.banUser({
                userId,
                banReason: String(form.get("reason")).trim() || undefined,
                banExpiresIn: Number(form.get("days")) * DAY_SECONDS || undefined,
              })
            )
          )}
        >
          <Field label="Reason" hint="Saved with the ban. The user may see it.">
            {(control) => <Textarea {...control} name="reason" />}
          </Field>
          <Field label="Duration">
            {(control) => (
              <Select {...control} name="days" defaultValue="0">
                <option value="0">Until unbanned</option>
                <option value="1">1 day</option>
                <option value="7">7 days</option>
                <option value="30">30 days</option>
              </Select>
            )}
          </Field>
        </ConfirmDialog>
      )}
      {dialog === "sessions" && (
        <ConfirmDialog
          title={`Sign out ${name} everywhere?`}
          description="All their sessions end. They can sign in again."
          confirmLabel="Sign out"
          onClose={() => setDialog(null)}
          onConfirm={confirm(() => unwrap(adminApi.revokeUserSessions({ userId })))}
        />
      )}
      {dialog === "delete" && (
        <ConfirmDialog
          title={`Delete ${name}?`}
          description="The account and its sessions are removed. This cannot be undone."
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
      <Button variant="destructive" size="sm" disabled={disabled} onClick={onClick}>
        {title}
      </Button>
    </div>
  );
}

function Account({ user, summary }: { user: User; summary: UserSummary | null }) {
  const facts: [string, ReactNode][] = [
    ["User ID", <span className="font-mono text-[13px]">{user.id}</span>],
    ["Email", `${user.email} (${user.emailVerified ? "verified" : "not verified"})`],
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
          <div key={label} className="grid gap-x-4 px-4 py-2.5 sm:grid-cols-[10rem_1fr]">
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
  const { userRoles } = useAccess();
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
        await unwrap(
          adminApi.updateUser({
            userId: user.id,
            data: {
              name: String(form.get("name")),
              email: String(form.get("email")),
              emailVerified: form.get("emailVerified") === "on",
            },
          })
        );
        const role = String(form.get("role"));
        if (role !== currentRole) {
          await unwrap(
            adminApi.setRole({ userId: user.id, role: role as "user" | "admin" })
          );
        }
      })}
    >
      <Field label="Name">
        {(control) => (
          <Input {...control} name="name" defaultValue={user.name ?? ""} />
        )}
      </Field>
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
      <Field label="Role">
        {(control) => (
          <Select {...control} name="role" defaultValue={currentRole}>
            {roles.map((role) => (
              <option key={role}>{role}</option>
            ))}
          </Select>
        )}
      </Field>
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
              <li key={session.id} className="flex items-center gap-4 px-4 py-2.5">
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
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busyToken !== null}
                  onClick={() => void revoke(session.token)}
                >
                  Sign out
                </Button>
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
  summary: { data: UserSummary | null; error: string | null; reload: () => void };
}) {
  if (summary.error) {
    return <ErrorMessage onRetry={summary.reload}>{summary.error}</ErrorMessage>;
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
                <span className="text-muted-foreground">{organization.slug}</span>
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
