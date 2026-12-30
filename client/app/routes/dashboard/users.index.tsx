import { Link, useSearchParams } from "react-router";
import { Avatar } from "@/components/avatar";
import { ErrorMessage, PageHeader } from "@/components/page";
import { Pagination } from "@/components/pagination";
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
import { UserStatus } from "@/components/user-status";
import { useAccess } from "../../contexts/auth-context";
import {
  can,
  fetchUsers,
  type UserStatus as StatusFilter,
} from "../../lib/dashboard-api";
import { formatDate, formatRelative } from "../../lib/format";
import { useDebounced, useListState, useQuery } from "../../lib/hooks";

const PAGE_SIZE = 20;
const FILTERS: { value: "all" | StatusFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "active", label: "Active" },
  { value: "unverified", label: "Unverified" },
  { value: "banned", label: "Banned" },
  { value: "admins", label: "Admins" },
];
/** Only offered when the home page links to them. */
const LINKED_FILTERS: typeof FILTERS = [
  { value: "admins-without-two-factor", label: "Admins without two-factor" },
  { value: "bans-ending", label: "Bans ending in 7 days" },
];

export default function UsersListPage() {
  const access = useAccess();
  const columns = access.analytics ? 5 : 4;
  const list = useListState<"email" | "name" | "createdAt">("createdAt");
  const search = useDebounced(list.search.trim());
  const [params, setParams] = useSearchParams();
  const status = params.get("status") ?? "all";
  const linkedFilter = LINKED_FILTERS.find((filter) => filter.value === status);
  const filters = access.hasPlugin
    ? [...FILTERS, ...(linkedFilter ? [linkedFilter] : [])]
    : FILTERS.filter(({ value }) => value !== "active" && value !== "admins");
  const activeFilter =
    filters.find((filter) => filter.value === status)?.value ?? "all";

  const query = {
    search,
    status: activeFilter === "all" ? undefined : activeFilter,
    sortBy: list.sortBy,
    sortDirection: list.sortDirection,
    limit: PAGE_SIZE,
    offset: (list.page - 1) * PAGE_SIZE,
  };
  const { data, error, reload } = useQuery(JSON.stringify(query), () =>
    fetchUsers(access, query)
  );

  return (
    <div className="grid gap-4">
      <PageHeader
        title="Users"
        actions={
          can(access, "user", "create") && (
            <Button asChild>
              <Link to="/users/new">Create user</Link>
            </Button>
          )
        }
      />
      <div className="flex flex-wrap gap-3">
        <Input
          type="search"
          aria-label="Search users"
          placeholder={
            access.hasPlugin ? "Search by name or email" : "Search by email"
          }
          value={list.search}
          onChange={(event) => list.setSearch(event.target.value)}
          className="min-w-52 flex-1"
        />
        <Segmented
          label="Filter users"
          options={filters}
          value={activeFilter}
          onChange={(value) => {
            setParams(value === "all" ? {} : { status: value }, { replace: true });
            list.setPage(1);
          }}
        />
      </div>
      {error && <ErrorMessage onRetry={reload}>{error}</ErrorMessage>}
      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <SortHeader field="email" list={list}>
                User
              </SortHeader>
              <TableHead>Status</TableHead>
              <TableHead>Role</TableHead>
              {access.analytics && <TableHead>Last seen</TableHead>}
              <SortHeader field="createdAt" list={list}>
                Joined
              </SortHeader>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data?.users.map((user) => (
              <TableRow key={user.id} className="hover:bg-muted">
                <TableCell className="max-w-96">
                  {/* Covers the row, so all of it can be clicked. */}
                  <Link
                    to={`/users/${encodeURIComponent(user.id)}`}
                    className="flex items-center gap-3 after:absolute after:inset-0"
                  >
                    <Avatar name={user.name || user.email} image={user.image} />
                    <span className="truncate">
                      {user.name && (
                        <span className="mr-2 font-medium">{user.name}</span>
                      )}
                      <span className="text-muted-foreground">{user.email}</span>
                    </span>
                  </Link>
                </TableCell>
                <TableCell>
                  <UserStatus user={user} />
                </TableCell>
                <TableCell>{user.role || "user"}</TableCell>
                {access.analytics && (
                  <TableCell className="text-muted-foreground">
                    {user.lastSeenAt
                      ? formatRelative(user.lastSeenAt)
                      : "Not recorded"}
                  </TableCell>
                )}
                <TableCell className="text-muted-foreground">
                  {formatDate(user.createdAt)}
                </TableCell>
              </TableRow>
            ))}
            {data?.users.length === 0 && (
              <TableMessage columns={columns}>No users found</TableMessage>
            )}
            {!data && !error && <TableMessage columns={columns}>Loading…</TableMessage>}
          </TableBody>
        </Table>
        <Pagination
          page={list.page}
          pageSize={PAGE_SIZE}
          total={data?.total ?? 0}
          itemName="user"
          onPageChange={list.setPage}
        />
      </Card>
    </div>
  );
}
