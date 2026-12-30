import { Link, useSearchParams } from "react-router";
import { Avatar } from "@/components/avatar";
import { ErrorMessage, PageHeader } from "@/components/page";
import { Pagination } from "@/components/pagination";
import {
  RequireOrganizations,
  type OrganizationAccess,
} from "@/components/require-organizations";
import { Segmented } from "@/components/segmented";
import { SortHeader } from "@/components/sort-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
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
import { organizations } from "../../lib/dashboard-api";
import { formatDate, formatNumber } from "../../lib/format";
import { useDebounced, useListState, useQuery } from "../../lib/hooks";

const PAGE_SIZE = 20;

export default function OrganizationsListPage() {
  return (
    <RequireOrganizations>
      {(access) => <OrganizationsList access={access} />}
    </RequireOrganizations>
  );
}

function OrganizationsList({ access }: { access: OrganizationAccess }) {
  const list = useListState<"name" | "slug" | "createdAt">("createdAt");
  const search = useDebounced(list.search.trim());
  const [params, setParams] = useSearchParams();
  const isExpiring = params.get("invitations") === "expiring";
  const query = {
    search,
    invitations: isExpiring ? ("expiring" as const) : undefined,
    sortBy: list.sortBy,
    sortDirection: list.sortDirection,
    limit: PAGE_SIZE,
    offset: (list.page - 1) * PAGE_SIZE,
  };
  const { data, error, reload } = useQuery(JSON.stringify(query), () =>
    organizations.list(query)
  );

  return (
    <div className="grid gap-4">
      <PageHeader
        title="Organizations"
        actions={
          access.canManage && (
            <Button asChild>
              <Link to="/organizations/new">Create organization</Link>
            </Button>
          )
        }
      />
      <div className="flex flex-wrap gap-3">
        <Input
          type="search"
          aria-label="Search organizations"
          placeholder="Search by name or slug"
          value={list.search}
          onChange={(event) => list.setSearch(event.target.value)}
          className="min-w-52 flex-1"
        />
        {isExpiring && (
          <Segmented
            label="Filter organizations"
            options={[
              { value: "all", label: "All" },
              { value: "expiring", label: "Invitations expiring in 24 hours" },
            ]}
            value="expiring"
            onChange={(value) => {
              if (value === "all") setParams({}, { replace: true });
              list.setPage(1);
            }}
          />
        )}
      </div>
      {error && <ErrorMessage onRetry={reload}>{error}</ErrorMessage>}
      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <SortHeader field="name" list={list}>
                Name
              </SortHeader>
              <SortHeader field="slug" list={list}>
                Slug
              </SortHeader>
              <TableHead>Members</TableHead>
              <SortHeader field="createdAt" list={list}>
                Created
              </SortHeader>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data?.organizations.map((organization) => (
              <TableRow key={organization.id} className="hover:bg-muted">
                <TableCell className="max-w-96">
                  {/* Covers the row, so all of it can be clicked. */}
                  <Link
                    to={`/organizations/${encodeURIComponent(organization.id)}`}
                    className="flex items-center gap-3 after:absolute after:inset-0"
                  >
                    <Avatar name={organization.name} image={organization.logo} />
                    <span className="truncate font-medium">{organization.name}</span>
                  </Link>
                </TableCell>
                <TableCell className="text-muted-foreground font-mono text-[13px]">
                  {organization.slug}
                </TableCell>
                <TableCell>{formatNumber(organization.memberCount)}</TableCell>
                <TableCell className="text-muted-foreground">
                  {formatDate(organization.createdAt)}
                </TableCell>
              </TableRow>
            ))}
            {data?.organizations.length === 0 && (
              <TableMessage columns={4}>No organizations found</TableMessage>
            )}
            {!data && !error && <TableMessage columns={4}>Loading…</TableMessage>}
          </TableBody>
        </Table>
        <Pagination
          page={list.page}
          pageSize={PAGE_SIZE}
          total={data?.total ?? 0}
          itemName="organization"
          onPageChange={list.setPage}
        />
      </Card>
    </div>
  );
}
