import { useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { AuditHistory } from "../../components/audit-history";
import { DataFetchError } from "../../components/data-fetch-error";
import { Pagination } from "../../components/pagination";
import {
  RequireOrganizations,
  type OrganizationAccess,
} from "../../components/require-organizations";
import { organizations } from "../../lib/dashboard-api";
import { getErrorMessage, useQuery } from "../../lib/hooks";

const PAGE_SIZE = 20;
const HEADER_CLASS =
  "px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider";
const INPUT_CLASS =
  "w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none";
const SECONDARY_BUTTON_CLASS =
  "px-4 py-2 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50";

function formatDate(date: string) {
  return new Date(date).toLocaleDateString();
}

function Modal({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="bg-white rounded-xl shadow-xl p-6 max-w-md w-full"
      >
        <h3 className="text-lg font-semibold text-gray-900 mb-4">{title}</h3>
        {children}
      </div>
    </div>
  );
}

export default function OrganizationDetailPage() {
  const { orgId } = useParams();
  return (
    <RequireOrganizations>
      {(access) => (
        <OrganizationDetail key={orgId} orgId={orgId!} access={access} />
      )}
    </RequireOrganizations>
  );
}

function OrganizationDetail({
  orgId,
  access,
}: {
  orgId: string;
  access: OrganizationAccess;
}) {
  const navigate = useNavigate();
  const [membersPage, setMembersPage] = useState(1);
  const [invitationsPage, setInvitationsPage] = useState(1);
  const [dialog, setDialog] = useState<
    | { type: "invite" }
    | { type: "delete" }
    | { type: "remove"; memberId: string; name: string }
    | null
  >(null);
  const [isBusy, setIsBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [historyVersion, setHistoryVersion] = useState(0);

  const organization = useQuery(orgId, () => organizations.get(orgId));
  const members = useQuery(`${orgId}:${membersPage}`, () =>
    organizations.members(orgId, {
      limit: PAGE_SIZE,
      offset: (membersPage - 1) * PAGE_SIZE,
    })
  );
  const invitations = useQuery(`${orgId}:${invitationsPage}`, () =>
    organizations.pendingInvitations(orgId, {
      limit: PAGE_SIZE,
      offset: (invitationsPage - 1) * PAGE_SIZE,
    })
  );

  const openDialog = (next: typeof dialog) => {
    setActionError(null);
    setDialog(next);
  };

  /** Runs a change, then refreshes the page. Errors keep the dialog open. */
  const run = async (action: () => Promise<unknown>, onDone?: () => void) => {
    setIsBusy(true);
    setActionError(null);
    try {
      await action();
      setDialog(null);
      if (onDone) return onDone();
      await Promise.all([
        organization.reload(),
        members.reload(),
        invitations.reload(),
      ]);
    } catch (error) {
      setActionError(getErrorMessage(error));
    } finally {
      setIsBusy(false);
      setHistoryVersion((version) => version + 1);
    }
  };

  const handleInvite = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void run(() =>
      organizations.invite(
        orgId,
        String(form.get("email")),
        String(form.get("role"))
      )
    );
  };

  const org = organization.data;
  if (!org) {
    return organization.error ? (
      <DataFetchError
        title="Organization"
        error={organization.error}
        onRetry={organization.reload}
      />
    ) : (
      <p className="text-gray-500">Loading...</p>
    );
  }

  const dialogError = dialog && actionError && (
    <p role="alert" className="mb-4 p-3 bg-red-50 text-red-700 text-sm rounded-lg">
      {actionError}
    </p>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link
            to="/organizations"
            className="text-sm text-gray-500 hover:text-gray-700"
          >
            ← Organizations
          </Link>
          <h1 className="text-2xl font-bold text-gray-900 mt-1">{org.name}</h1>
          <p className="text-sm text-gray-500 font-mono">{org.slug}</p>
        </div>
        <div className="flex gap-2">
          {access.canManage && (
            <Link
              to={`/organizations/${orgId}/edit`}
              className={SECONDARY_BUTTON_CLASS}
            >
              Edit
            </Link>
          )}
          {access.canDelete && (
            <button
              onClick={() => openDialog({ type: "delete" })}
              className="px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700"
            >
              Delete
            </button>
          )}
        </div>
      </div>

      {actionError && !dialog && (
        <div
          role="alert"
          className="bg-red-50 border border-red-200 rounded-lg p-4 text-red-700"
        >
          {actionError}
        </div>
      )}

      <dl className="bg-white rounded-xl shadow-sm p-6 grid grid-cols-1 md:grid-cols-3 gap-4">
        <div>
          <dt className="text-sm text-gray-500">Organization ID</dt>
          <dd className="font-mono text-sm break-all">{org.id}</dd>
        </div>
        <div>
          <dt className="text-sm text-gray-500">Created</dt>
          <dd>{formatDate(org.createdAt)}</dd>
        </div>
        <div>
          <dt className="text-sm text-gray-500">Members</dt>
          <dd>{org.memberCount}</dd>
        </div>
      </dl>

      <section className="bg-white rounded-xl shadow-sm p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold text-gray-900">Members</h2>
          {access.canManage && (
            <button
              onClick={() => openDialog({ type: "invite" })}
              className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 text-sm"
            >
              Invite Member
            </button>
          )}
        </div>
        {members.error && (
          <p role="alert" className="text-red-700">
            {members.error}
          </p>
        )}
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th className={HEADER_CLASS}>User</th>
                <th className={HEADER_CLASS}>Role</th>
                <th className={HEADER_CLASS}>Joined</th>
                {access.canManage && <th className={HEADER_CLASS}>Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {members.data?.members.map((member) => {
                const name =
                  member.user?.name || member.user?.email || member.userId;
                // Custom roles and combinations such as "admin,owner".
                const roles = access.roles.includes(member.role)
                  ? access.roles
                  : [member.role, ...access.roles];
                return (
                  <tr key={member.id}>
                    <td className="px-4 py-3">
                      <Link
                        to={`/users/${member.userId}`}
                        className="font-medium text-gray-900 hover:text-blue-600"
                      >
                        {name}
                      </Link>
                      <p className="text-sm text-gray-500">
                        {member.user?.email}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-sm">
                      {access.canManage ? (
                        <select
                          aria-label={`Role of ${name}`}
                          value={member.role}
                          disabled={isBusy}
                          onChange={(e) => {
                            const role = e.target.value;
                            void run(() =>
                              organizations.updateMemberRole(
                                orgId,
                                member.id,
                                role
                              )
                            );
                          }}
                          className="px-2 py-1 border border-gray-300 rounded-lg disabled:opacity-50"
                        >
                          {roles.map((role) => (
                            <option key={role}>{role}</option>
                          ))}
                        </select>
                      ) : (
                        member.role
                      )}
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-500">
                      {formatDate(member.createdAt)}
                    </td>
                    {access.canManage && (
                      <td className="px-4 py-3">
                        <button
                          onClick={() =>
                            openDialog({
                              type: "remove",
                              memberId: member.id,
                              name,
                            })
                          }
                          disabled={isBusy}
                          className="text-red-600 hover:text-red-800 text-sm font-medium disabled:opacity-50"
                        >
                          Remove
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <Pagination
          page={membersPage}
          pageSize={PAGE_SIZE}
          total={members.data?.total ?? 0}
          itemName="members"
          onPageChange={setMembersPage}
        />
      </section>

      <section className="bg-white rounded-xl shadow-sm p-6">
        <h2 className="text-lg font-semibold text-gray-900 mb-4">
          Pending Invitations
        </h2>
        {invitations.error && (
          <p role="alert" className="text-red-700">
            {invitations.error}
          </p>
        )}
        {invitations.data?.total === 0 && (
          <p className="text-gray-500 text-center py-4">
            No pending invitations
          </p>
        )}
        <ul className="divide-y divide-gray-200">
          {invitations.data?.invitations.map((invitation, index) => (
            <li
              key={invitation.id ?? index}
              className="py-3 flex flex-wrap items-center justify-between gap-2"
            >
              <div>
                <p className="text-gray-900">{invitation.email}</p>
                <p className="text-sm text-gray-500">
                  {invitation.role} ·{" "}
                  {new Date(invitation.expiresAt) < new Date()
                    ? "expired"
                    : "expires"}{" "}
                  {formatDate(invitation.expiresAt)}
                </p>
              </div>
              {access.canManage && invitation.id && (
                <button
                  onClick={() => {
                    const { id } = invitation;
                    void run(() => organizations.cancelInvitation(orgId, id!));
                  }}
                  disabled={isBusy}
                  className="text-red-600 hover:text-red-800 text-sm font-medium disabled:opacity-50"
                >
                  Cancel invitation
                </button>
              )}
            </li>
          ))}
        </ul>
        <Pagination
          page={invitationsPage}
          pageSize={PAGE_SIZE}
          total={invitations.data?.total ?? 0}
          itemName="invitations"
          onPageChange={setInvitationsPage}
        />
      </section>

      <AuditHistory targetId={org.id} version={historyVersion} />

      {(dialog?.type === "delete" || dialog?.type === "remove") && (
        <Modal
          title={
            dialog.type === "delete" ? "Delete organization" : "Remove member"
          }
        >
          {dialogError}
          <p className="text-gray-600 mb-6">
            {dialog.type === "delete"
              ? `Delete "${org.name}" with all its members and invitations? This cannot be undone.`
              : `Remove ${dialog.name} from "${org.name}"?`}
          </p>
          <div className="flex justify-end gap-3">
            <button
              onClick={() => openDialog(null)}
              className={SECONDARY_BUTTON_CLASS}
            >
              Cancel
            </button>
            <button
              onClick={() =>
                dialog.type === "delete"
                  ? run(
                      () => organizations.delete(orgId),
                      () => navigate("/organizations")
                    )
                  : run(() =>
                      organizations.removeMember(orgId, dialog.memberId)
                    )
              }
              disabled={isBusy}
              className="px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 disabled:opacity-50"
            >
              {dialog.type === "delete" ? "Delete" : "Remove"}
            </button>
          </div>
        </Modal>
      )}

      {dialog?.type === "invite" && (
        <Modal title="Invite member">
          {dialogError}
          <form onSubmit={handleInvite} className="space-y-4">
            <label className="block text-sm font-medium text-gray-700">
              Email address
              <input
                name="email"
                type="email"
                required
                autoFocus
                className={`${INPUT_CLASS} mt-1`}
              />
            </label>
            <label className="block text-sm font-medium text-gray-700">
              Role
              <select
                name="role"
                defaultValue={
                  access.roles.includes("member") ? "member" : access.roles[0]
                }
                className={`${INPUT_CLASS} mt-1`}
              >
                {access.roles.map((role) => (
                  <option key={role}>{role}</option>
                ))}
              </select>
            </label>
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => openDialog(null)}
                className={SECONDARY_BUTTON_CLASS}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isBusy}
                className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50"
              >
                Send invitation
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
