import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { AuditHistory } from "@/components/audit-history";
import { Avatar } from "@/components/avatar";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { ActionsPanel } from "@/components/custom-actions";
import {
  CustomSections,
  useCustomSections,
} from "@/components/custom-sections";
import {
  createCustomFieldsDraft,
  CustomFieldsDialog,
  CustomFieldsInputs,
  CustomFieldsList,
  CustomFieldsPanel,
  parseCustomFieldsDraft,
  summarizeCustomFields,
  type CustomFieldDraft,
} from "@/components/custom-fields";
import {
  ErrorMessage,
  Loading,
  PageHeader,
  StatusMessage,
} from "@/components/page";
import { Pagination } from "@/components/pagination";
import {
  RequireOrganizations,
  type OrganizationAccess,
} from "@/components/require-organizations";
import { Button } from "@/components/ui/button";
import { Card, Panel } from "@/components/ui/card";
import { Dialog, DialogFooter } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableMessage,
  TableRow,
} from "@/components/ui/table";
import { useAccess } from "../../contexts/auth-context";
import type { Member } from "../../lib/auth-client";
import {
  customActions,
  customSections,
  organizations,
  type CustomFieldDefinition,
} from "../../lib/dashboard-api";
import { formatDate, formatNumber } from "../../lib/format";
import { getErrorMessage, useQuery } from "../../lib/hooks";

const PAGE_SIZE = 20;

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
  const location = useLocation();
  const initialWarning =
    (location.state as { warning?: string } | null)?.warning ?? null;
  const {
    hasPlugin,
    canListUsers,
    customFields,
    actions: sessionActions,
    sections: sessionSections,
  } = useAccess();
  const shouldLoadActions = hasPlugin && sessionActions.hasOrganization;
  const shouldLoadSections = hasPlugin && sessionSections.hasOrganization;
  const memberFields = customFields.member;
  const hasMemberFields = memberFields.length > 0;
  const canEditMemberFields =
    access.canManage && memberFields.some((field) => field.isEditable);
  const hasMemberActions = access.canManage || hasMemberFields;
  const [membersPage, setMembersPage] = useState(1);
  const [teamsPage, setTeamsPage] = useState(1);
  const [invitationsPage, setInvitationsPage] = useState(1);
  const [dialog, setDialog] = useState<
    | { type: "invite" }
    | { type: "create-team" }
    | { type: "delete" }
    | { type: "remove"; memberId: string; name: string }
    | { type: "member-fields"; member: Member; name: string }
    | null
  >(null);
  const [isBusy, setIsBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(initialWarning);
  const [actionStatus, setActionStatus] = useState<string | null>(null);
  const [historyVersion, setHistoryVersion] = useState(0);

  useEffect(() => {
    if (!initialWarning) return;
    navigate(`${location.pathname}${location.search}`, {
      replace: true,
      state: null,
    });
  }, [initialWarning, location.pathname, location.search, navigate]);

  const organization = useQuery(orgId, () => organizations.get(orgId));
  const members = useQuery(`${orgId}:${membersPage}`, () =>
    organizations.members(orgId, {
      limit: PAGE_SIZE,
      offset: (membersPage - 1) * PAGE_SIZE,
    })
  );
  const teams = useQuery(
    access.hasTeams ? `${orgId}:${teamsPage}` : "disabled",
    () =>
      access.hasTeams
        ? organizations.teams(orgId, {
            limit: PAGE_SIZE,
            offset: (teamsPage - 1) * PAGE_SIZE,
          })
        : Promise.resolve(null)
  );
  const invitations = useQuery(`${orgId}:${invitationsPage}`, () =>
    organizations.pendingInvitations(orgId, {
      limit: PAGE_SIZE,
      offset: (invitationsPage - 1) * PAGE_SIZE,
    })
  );
  const orgActions = useQuery(
    shouldLoadActions ? orgId : "disabled",
    async () =>
      shouldLoadActions ? customActions.listForOrganization(orgId) : null
  );
  const orgSections = useCustomSections(
    shouldLoadSections ? orgId : null,
    (sectionId) => customSections.listForOrganization(orgId, sectionId)
  );

  const lastMembersPage = members.data
    ? Math.max(Math.ceil(members.data.total / PAGE_SIZE), 1)
    : null;
  useEffect(() => {
    if (lastMembersPage && membersPage > lastMembersPage) {
      setMembersPage(lastMembersPage);
    }
  }, [lastMembersPage, membersPage]);

  const lastTeamsPage = teams.data
    ? Math.max(Math.ceil(teams.data.total / PAGE_SIZE), 1)
    : null;
  useEffect(() => {
    if (lastTeamsPage && teamsPage > lastTeamsPage) {
      setTeamsPage(lastTeamsPage);
    }
  }, [lastTeamsPage, teamsPage]);

  const lastInvitationsPage = invitations.data
    ? Math.max(Math.ceil(invitations.data.total / PAGE_SIZE), 1)
    : null;
  useEffect(() => {
    if (lastInvitationsPage && invitationsPage > lastInvitationsPage) {
      setInvitationsPage(lastInvitationsPage);
    }
  }, [lastInvitationsPage, invitationsPage]);

  const refresh = () => {
    setHistoryVersion((version) => version + 1);
    return Promise.all([
      organization.reload(),
      members.reload(),
      access.hasTeams ? teams.reload() : Promise.resolve(),
      invitations.reload(),
      shouldLoadActions ? orgActions.reload() : Promise.resolve(),
      shouldLoadSections ? orgSections.reload() : Promise.resolve(),
    ]);
  };
  /** For dialogs: they show errors themselves. */
  const confirm =
    (action: (form: FormData) => Promise<unknown>) =>
    async (form: FormData) => {
      try {
        await action(form);
      } catch (error) {
        setHistoryVersion((version) => version + 1);
        throw error;
      }
      setDialog(null);
      setActionError(null);
      await refresh();
    };
  /** For controls without a dialog. */
  const run = async (action: () => Promise<unknown>) => {
    setIsBusy(true);
    setActionError(null);
    try {
      await action();
    } catch (error) {
      setActionError(getErrorMessage(error));
    }
    await refresh();
    setIsBusy(false);
  };

  const org = organization.data;
  if (!org) {
    return organization.error ? (
      <div className="grid gap-4">
        <PageHeader
          title="Organization"
          back={{ to: "/organizations", label: "Organizations" }}
        />
        <ErrorMessage onRetry={organization.reload}>
          {organization.error}
        </ErrorMessage>
      </div>
    ) : (
      <Loading />
    );
  }

  return (
    <div className="grid gap-4">
      <PageHeader
        title={org.name}
        back={{ to: "/organizations", label: "Organizations" }}
        detail={<span className="font-mono text-[13px]">{org.slug}</span>}
        actions={
          <>
            {access.canManage && (
              <>
                <Button variant="outline" asChild>
                  <Link to={`/organizations/${encodeURIComponent(orgId)}/edit`}>
                    Edit
                  </Link>
                </Button>
                <Button onClick={() => setDialog({ type: "invite" })}>
                  Invite member
                </Button>
              </>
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

      <Card>
        <dl className="bg-border grid gap-px sm:grid-cols-3">
          {(
            [
              [
                "Organization ID",
                <span className="font-mono text-[13px] break-all">
                  {org.id}
                </span>,
              ],
              ["Created", formatDate(org.createdAt)],
              ["Members", formatNumber(org.memberCount)],
            ] as const
          ).map(([label, value]) => (
            <div key={label} className="bg-card px-4 py-3">
              <dt className="text-muted-foreground text-[13px]">{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </Card>

      <CustomFieldsPanel
        fields={customFields.organization}
        values={org.customFields ?? {}}
        canEdit={access.canManage}
        isDisabled={isBusy}
        onSave={async (fields) => {
          try {
            await organizations.update(orgId, { customFields: fields });
          } catch (error) {
            setHistoryVersion((version) => version + 1);
            throw error;
          }
          setActionError(null);
          await refresh();
        }}
      />

      {shouldLoadActions && (
        <ActionsPanel
          actions={orgActions.data}
          isLoading={orgActions.isLoading}
          error={orgActions.error}
          isDisabled={isBusy}
          onRetry={orgActions.reload}
          onRun={(action, input, runId) =>
            customActions.runForOrganization(orgId, action.id, input, runId)
          }
          onCloseAfterFailure={refresh}
          onSuccess={async (message) => {
            setActionError(null);
            setActionStatus(message);
            await refresh();
          }}
        />
      )}

      {shouldLoadSections && (
        <CustomSections
          sections={orgSections.data}
          isLoading={orgSections.isLoading}
          error={orgSections.error}
          retryingIds={orgSections.retryingIds}
          onRetryAll={orgSections.reload}
          onRetrySection={orgSections.retrySection}
        />
      )}

      <Panel title="Members">
        {members.error && (
          <p role="alert" className="text-destructive p-4">
            {members.error}
          </p>
        )}
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>User</TableHead>
              <TableHead>Role</TableHead>
              <TableHead>Joined</TableHead>
              {hasMemberActions && (
                <TableHead>
                  <span className="sr-only">Actions</span>
                </TableHead>
              )}
            </TableRow>
          </TableHeader>
          <TableBody>
            {members.data?.members.map((member) => {
              const name =
                member.user?.name || member.user?.email || member.userId;
              const fieldSummary = hasMemberFields
                ? summarizeCustomFields(memberFields, member.customFields)
                : "";
              // Custom roles and combinations such as "admin,owner".
              const roles = access.roles.includes(member.role)
                ? access.roles
                : [member.role, ...access.roles];
              return (
                <TableRow key={member.id}>
                  <TableCell className="max-w-96">
                    {canListUsers ? (
                      <Link
                        to={`/users/${encodeURIComponent(member.userId)}`}
                        className="group flex items-center gap-3"
                      >
                        <Avatar name={name} image={member.user?.image} />
                        <span className="truncate">
                          <span className="font-medium underline-offset-4 group-hover:underline">
                            {name}
                          </span>{" "}
                          <span className="text-muted-foreground">
                            {member.user?.name && member.user.email}
                          </span>
                        </span>
                      </Link>
                    ) : (
                      <span className="font-mono text-[13px] break-all">
                        {name}
                      </span>
                    )}
                    {fieldSummary && (
                      <p className="text-muted-foreground mt-1 truncate text-[13px]">
                        {fieldSummary}
                      </p>
                    )}
                  </TableCell>
                  <TableCell>
                    {access.canManage ? (
                      <Select
                        aria-label={`Role of ${name}`}
                        value={member.role}
                        disabled={isBusy}
                        onChange={(event) => {
                          const role = event.target.value;
                          void run(() =>
                            organizations.updateMemberRole(
                              orgId,
                              member.id,
                              role
                            )
                          );
                        }}
                        className="h-8 w-auto"
                      >
                        {roles.map((role) => (
                          <option key={role}>{role}</option>
                        ))}
                      </Select>
                    ) : (
                      member.role
                    )}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {formatDate(member.createdAt)}
                  </TableCell>
                  {hasMemberActions && (
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-2">
                        {hasMemberFields && (
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={isBusy}
                            onClick={() =>
                              setDialog({
                                type: "member-fields",
                                member,
                                name,
                              })
                            }
                          >
                            {canEditMemberFields
                              ? "Edit fields"
                              : "View fields"}
                          </Button>
                        )}
                        {access.canManage && (
                          <Button
                            variant="destructive"
                            size="sm"
                            onClick={() =>
                              setDialog({
                                type: "remove",
                                memberId: member.id,
                                name,
                              })
                            }
                            disabled={isBusy}
                          >
                            Remove
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  )}
                </TableRow>
              );
            })}
            {members.data?.members.length === 0 && (
              <TableMessage columns={hasMemberActions ? 4 : 3}>
                No members
              </TableMessage>
            )}
          </TableBody>
        </Table>
        <Pagination
          page={membersPage}
          pageSize={PAGE_SIZE}
          total={members.data?.total ?? 0}
          itemName="member"
          onPageChange={setMembersPage}
        />
      </Panel>

      {access.hasTeams && (
        <Panel
          title="Teams"
          aside={
            access.canManage ? (
              <Button
                variant="outline"
                size="sm"
                className="text-foreground"
                disabled={isBusy}
                onClick={() => setDialog({ type: "create-team" })}
              >
                Create team
              </Button>
            ) : undefined
          }
        >
          {teams.error && (
            <p role="alert" className="text-destructive p-4">
              {teams.error}
            </p>
          )}
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Members</TableHead>
                <TableHead>Created</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {teams.data?.teams.map((team) => (
                <TableRow key={team.id} className="hover:bg-muted">
                  <TableCell className="max-w-96">
                    {/* Covers the row, so all of it can be clicked. */}
                    <Link
                      to={`/organizations/${encodeURIComponent(orgId)}/teams/${encodeURIComponent(team.id)}`}
                      className="block truncate font-medium after:absolute after:inset-0"
                    >
                      {team.name}
                    </Link>
                  </TableCell>
                  <TableCell>{formatNumber(team.memberCount)}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {formatDate(team.createdAt)}
                  </TableCell>
                </TableRow>
              ))}
              {teams.data?.teams.length === 0 && (
                <TableMessage columns={3}>No teams</TableMessage>
              )}
              {!teams.data && !teams.error && (
                <TableMessage columns={3}>Loading…</TableMessage>
              )}
            </TableBody>
          </Table>
          <Pagination
            page={teamsPage}
            pageSize={PAGE_SIZE}
            total={teams.data?.total ?? 0}
            itemName="team"
            onPageChange={setTeamsPage}
          />
        </Panel>
      )}

      <Panel title="Pending invitations">
        {invitations.error && (
          <p role="alert" className="text-destructive p-4">
            {invitations.error}
          </p>
        )}
        {invitations.data?.total === 0 && (
          <p className="text-muted-foreground p-6 text-center">
            No pending invitations
          </p>
        )}
        <ul className="divide-y">
          {invitations.data?.invitations.map((invitation, index) => (
            <li
              key={invitation.id ?? index}
              className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5"
            >
              <div>
                <p className="break-all">
                  {invitation.email ?? "Email hidden"}
                </p>
                <p className="text-muted-foreground text-[13px]">
                  {invitation.role} ·{" "}
                  {new Date(invitation.expiresAt) < new Date()
                    ? "expired"
                    : "expires"}{" "}
                  {formatDate(invitation.expiresAt)}
                </p>
              </div>
              {access.canManage && invitation.id && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    void run(() =>
                      organizations.cancelInvitation(orgId, invitation.id!)
                    )
                  }
                  disabled={isBusy}
                >
                  Cancel invitation
                </Button>
              )}
            </li>
          ))}
        </ul>
        {(invitations.data?.total ?? 0) > PAGE_SIZE && (
          <Pagination
            page={invitationsPage}
            pageSize={PAGE_SIZE}
            total={invitations.data?.total ?? 0}
            itemName="invitation"
            onPageChange={setInvitationsPage}
          />
        )}
      </Panel>

      <AuditHistory targetId={org.id} version={historyVersion} />

      {access.canDelete && (
        <Panel title="Danger zone">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <p className="text-muted-foreground">
              Deletes the organization with its members and invitations. Their
              user accounts stay.
            </p>
            <Button
              variant="destructive"
              size="sm"
              onClick={() => setDialog({ type: "delete" })}
            >
              Delete organization
            </Button>
          </div>
        </Panel>
      )}

      {dialog?.type === "delete" && (
        <ConfirmDialog
          title={`Delete ${org.name}?`}
          description="All its members and invitations are removed. This cannot be undone."
          confirmLabel="Delete organization"
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            await organizations.delete(orgId);
            navigate("/organizations");
          }}
        />
      )}
      {dialog?.type === "remove" && (
        <ConfirmDialog
          title={`Remove ${dialog.name}?`}
          description={
            access.hasTeams
              ? `They lose access to ${org.name} and are removed from its teams. Their user account stays.`
              : `They lose access to ${org.name}. Their user account stays.`
          }
          confirmLabel="Remove member"
          onClose={() => setDialog(null)}
          onConfirm={confirm(() =>
            organizations.removeMember(orgId, dialog.memberId)
          )}
        />
      )}
      {dialog?.type === "create-team" && (
        <CreateTeamDialog
          fields={customFields.team}
          onClose={() => setDialog(null)}
          onCreate={async (name, fields) => {
            try {
              await organizations.createTeam(orgId, {
                name,
                ...(fields && { customFields: fields }),
              });
            } catch (error) {
              setHistoryVersion((version) => version + 1);
              throw error;
            }
            setDialog(null);
            setActionError(null);
            await refresh();
          }}
        />
      )}
      {dialog?.type === "member-fields" &&
        (canEditMemberFields ? (
          <CustomFieldsDialog
            title={`Fields for ${dialog.name}`}
            fields={memberFields}
            values={dialog.member.customFields ?? {}}
            showReadOnly
            onClose={() => setDialog(null)}
            onSave={async (fields) => {
              try {
                await organizations.updateMemberFields(
                  orgId,
                  dialog.member.id,
                  fields
                );
              } catch (error) {
                setHistoryVersion((version) => version + 1);
                throw error;
              }
              setDialog(null);
              setActionError(null);
              await refresh();
            }}
          />
        ) : (
          <Dialog
            title={`Fields for ${dialog.name}`}
            onClose={() => setDialog(null)}
          >
            <div className="rounded-md border">
              <CustomFieldsList
                fields={memberFields}
                values={dialog.member.customFields ?? {}}
              />
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setDialog(null)}>
                Close
              </Button>
            </DialogFooter>
          </Dialog>
        ))}
      {dialog?.type === "invite" && (
        <ConfirmDialog
          title="Invite member"
          confirmLabel="Send invitation"
          isDestructive={false}
          onClose={() => setDialog(null)}
          onConfirm={confirm((form) =>
            organizations.invite(
              orgId,
              String(form.get("email")),
              String(form.get("role"))
            )
          )}
        >
          <Field label="Email address">
            {(control) => (
              <Input {...control} name="email" type="email" required />
            )}
          </Field>
          <Field label="Role">
            {(control) => (
              <Select
                {...control}
                name="role"
                defaultValue={
                  access.roles.includes("member") ? "member" : access.roles[0]
                }
              >
                {access.roles.map((role) => (
                  <option key={role}>{role}</option>
                ))}
              </Select>
            )}
          </Field>
        </ConfirmDialog>
      )}
    </div>
  );
}

function CreateTeamDialog({
  fields,
  onCreate,
  onClose,
}: {
  fields: CustomFieldDefinition[];
  onCreate: (
    name: string,
    customFields?: Record<string, unknown>
  ) => Promise<void>;
  onClose: () => void;
}) {
  const editableFields = fields.filter((field) => field.isEditable);
  const [name, setName] = useState("");
  const [initialDraft] = useState<CustomFieldDraft>(() =>
    createCustomFieldsDraft(editableFields, {}, "create")
  );
  const [customDraft, setCustomDraft] =
    useState<CustomFieldDraft>(initialDraft);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Name is required");
      return;
    }
    let customFields: Record<string, unknown> | undefined;
    if (editableFields.length > 0) {
      const parsed = parseCustomFieldsDraft(
        editableFields,
        customDraft,
        initialDraft,
        {},
        "create"
      );
      if (Object.keys(parsed.errors).length > 0) {
        setFieldErrors(parsed.errors);
        setError(Object.values(parsed.errors)[0]);
        return;
      }
      if (Object.keys(parsed.values).length > 0) {
        customFields = parsed.values;
      }
    }
    setIsBusy(true);
    setError(null);
    setFieldErrors({});
    try {
      await onCreate(trimmed, customFields);
    } catch (err) {
      setError(getErrorMessage(err));
      setIsBusy(false);
    }
  };

  return (
    <Dialog title="Create team" onClose={() => !isBusy && onClose()}>
      <form onSubmit={handleSubmit} className="grid gap-4">
        <Field label="Name" required>
          {(control) => (
            <Input
              {...control}
              value={name}
              onChange={(event) => setName(event.target.value)}
              required
            />
          )}
        </Field>
        {editableFields.length > 0 && (
          <CustomFieldsInputs
            fields={editableFields}
            draft={customDraft}
            errors={fieldErrors}
            mode="create"
            onChange={(fieldName, value) => {
              setCustomDraft((current) => ({ ...current, [fieldName]: value }));
              if (fieldErrors[fieldName]) {
                setFieldErrors((current) => {
                  const next = { ...current };
                  delete next[fieldName];
                  return next;
                });
              }
            }}
          />
        )}
        {error && <ErrorMessage>{error}</ErrorMessage>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={isBusy}>
            Cancel
          </Button>
          <Button type="submit" disabled={isBusy}>
            Create team
          </Button>
        </DialogFooter>
      </form>
    </Dialog>
  );
}
