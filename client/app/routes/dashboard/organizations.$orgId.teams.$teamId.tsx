import { useEffect, useId, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Avatar } from "@/components/avatar";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { CustomFieldsPanel } from "@/components/custom-fields";
import { ErrorMessage, Loading, PageHeader } from "@/components/page";
import { Pagination } from "@/components/pagination";
import {
  RequireOrganizations,
  type OrganizationAccess,
} from "@/components/require-organizations";
import { Button } from "@/components/ui/button";
import { Card, Panel } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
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
import { organizations } from "../../lib/dashboard-api";
import { formatDate, formatNumber } from "../../lib/format";
import { useQuery } from "../../lib/hooks";

const PAGE_SIZE = 20;

export default function TeamDetailPage() {
  const { orgId, teamId } = useParams();
  return (
    <RequireOrganizations>
      {(access) =>
        access.hasTeams ? (
          <TeamDetail
            key={`${orgId}:${teamId}`}
            orgId={orgId!}
            teamId={teamId!}
            access={access}
          />
        ) : (
          <p className="text-muted-foreground">This page does not exist.</p>
        )
      }
    </RequireOrganizations>
  );
}

function TeamDetail({
  orgId,
  teamId,
  access,
}: {
  orgId: string;
  teamId: string;
  access: OrganizationAccess;
}) {
  const navigate = useNavigate();
  const { canListUsers, customFields } = useAccess();
  const [membersPage, setMembersPage] = useState(1);
  const [dialog, setDialog] = useState<
    | { type: "add" }
    | { type: "rename" }
    | { type: "delete" }
    | { type: "remove"; userId: string; name: string }
    | null
  >(null);

  const organization = useQuery(orgId, () => organizations.get(orgId));
  const teamQuery = useQuery(`${orgId}:${teamId}`, () =>
    organizations.getTeam(orgId, teamId)
  );
  const members = useQuery(`${orgId}:${teamId}:${membersPage}`, () =>
    organizations.teamMembers(orgId, teamId, {
      limit: PAGE_SIZE,
      offset: (membersPage - 1) * PAGE_SIZE,
    })
  );

  // Removing the last member on the last page would leave an empty page.
  const lastPage = members.data
    ? Math.max(Math.ceil(members.data.total / PAGE_SIZE), 1)
    : null;
  useEffect(() => {
    if (lastPage && membersPage > lastPage) setMembersPage(lastPage);
  }, [lastPage, membersPage]);

  const refresh = () => Promise.all([teamQuery.reload(), members.reload()]);
  const confirm =
    (action: (form: FormData) => Promise<unknown>) =>
    async (form: FormData) => {
      await action(form);
      setDialog(null);
      await refresh();
    };

  const orgPath = `/organizations/${encodeURIComponent(orgId)}`;
  const orgName = organization.data?.name ?? "Organization";
  const team = teamQuery.data;

  if (!team) {
    return teamQuery.error ? (
      <div className="grid gap-4">
        <PageHeader title="Team" back={{ to: orgPath, label: orgName }} />
        <ErrorMessage onRetry={teamQuery.reload}>
          {teamQuery.error}
        </ErrorMessage>
      </div>
    ) : (
      <Loading />
    );
  }

  return (
    <div className="grid gap-4">
      <PageHeader
        title={team.name}
        back={{ to: orgPath, label: orgName }}
        actions={
          access.canManage && (
            <>
              <Button
                variant="outline"
                onClick={() => setDialog({ type: "rename" })}
              >
                Rename
              </Button>
              <Button onClick={() => setDialog({ type: "add" })}>
                Add member
              </Button>
            </>
          )
        }
      />

      <Card>
        <dl className="bg-border grid gap-px sm:grid-cols-2 lg:grid-cols-4">
          {(
            [
              [
                "Team ID",
                <span className="font-mono text-[13px] break-all">
                  {team.id}
                </span>,
              ],
              ["Members", formatNumber(team.memberCount)],
              ["Created", formatDate(team.createdAt)],
              ["Updated", team.updatedAt ? formatDate(team.updatedAt) : "—"],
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
        fields={customFields.team}
        values={team.customFields ?? {}}
        canEdit={access.canManage}
        onSave={async (fields) => {
          await organizations.updateTeam(orgId, teamId, {
            customFields: fields,
          });
          await refresh();
        }}
      />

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
              <TableHead>Added</TableHead>
              {access.canManage && (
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
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {member.createdAt ? formatDate(member.createdAt) : "—"}
                  </TableCell>
                  {access.canManage && (
                    <TableCell className="text-right">
                      <Button
                        variant="destructive"
                        size="sm"
                        onClick={() =>
                          setDialog({
                            type: "remove",
                            userId: member.userId,
                            name,
                          })
                        }
                      >
                        Remove
                      </Button>
                    </TableCell>
                  )}
                </TableRow>
              );
            })}
            {members.data?.members.length === 0 && (
              <TableMessage columns={access.canManage ? 3 : 2}>
                No members
              </TableMessage>
            )}
            {!members.data && !members.error && (
              <TableMessage columns={access.canManage ? 3 : 2}>
                Loading…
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

      {access.canManage && (
        <Panel title="Danger zone">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <p className="text-muted-foreground">
              Deletes the team and removes its members from it. They stay in{" "}
              {orgName}.
            </p>
            <Button
              variant="destructive"
              size="sm"
              onClick={() => setDialog({ type: "delete" })}
            >
              Delete team
            </Button>
          </div>
        </Panel>
      )}

      {dialog?.type === "rename" && (
        <ConfirmDialog
          title="Rename team"
          confirmLabel="Save"
          isDestructive={false}
          onClose={() => setDialog(null)}
          onConfirm={confirm((form) =>
            organizations.updateTeam(orgId, teamId, {
              name: String(form.get("name")).trim(),
            })
          )}
        >
          <Field label="Name" required>
            {(control) => (
              <Input
                {...control}
                name="name"
                defaultValue={team.name}
                required
              />
            )}
          </Field>
        </ConfirmDialog>
      )}

      {dialog?.type === "delete" && (
        <ConfirmDialog
          title={`Delete ${team.name}?`}
          description={`All members are removed from this team. They stay in ${orgName}. This cannot be undone.`}
          confirmLabel="Delete team"
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            await organizations.deleteTeam(orgId, teamId);
            navigate(orgPath);
          }}
        />
      )}

      {dialog?.type === "add" && (
        <AddTeamMemberDialog
          orgId={orgId}
          canListUsers={canListUsers}
          onClose={() => setDialog(null)}
          onAdd={confirm((form) =>
            organizations.addTeamMember(
              orgId,
              teamId,
              String(form.get("email")).trim()
            )
          )}
        />
      )}

      {dialog?.type === "remove" && (
        <ConfirmDialog
          title={`Remove ${dialog.name}?`}
          description={`They are removed from ${team.name}, but stay in ${orgName}.`}
          confirmLabel="Remove member"
          onClose={() => setDialog(null)}
          onConfirm={confirm(() =>
            organizations.removeTeamMember(orgId, teamId, dialog.userId)
          )}
        />
      )}
    </div>
  );
}

function AddTeamMemberDialog({
  orgId,
  canListUsers,
  onAdd,
  onClose,
}: {
  orgId: string;
  canListUsers: boolean;
  onAdd: (form: FormData) => Promise<unknown>;
  onClose: () => void;
}) {
  const listId = useId();
  const orgMembers = useQuery(canListUsers ? orgId : "disabled", () =>
    canListUsers
      ? organizations.members(orgId, { limit: 100, offset: 0 })
      : Promise.resolve(null)
  );
  const suggestions =
    orgMembers.data?.members.filter((member) => member.user?.email) ?? [];

  return (
    <ConfirmDialog
      title="Add member"
      confirmLabel="Add member"
      isDestructive={false}
      onClose={onClose}
      onConfirm={onAdd}
    >
      <Field
        label="Email address"
        hint="Must already be a member of this organization."
      >
        {(control) => (
          <>
            <Input
              {...control}
              name="email"
              type="email"
              list={canListUsers ? listId : undefined}
              autoComplete="off"
              required
            />
            {canListUsers && suggestions.length > 0 && (
              <datalist id={listId}>
                {suggestions.map((member) => (
                  <option
                    key={member.id}
                    value={member.user!.email}
                    label={member.user!.name || undefined}
                  />
                ))}
              </datalist>
            )}
          </>
        )}
      </Field>
    </ConfirmDialog>
  );
}
