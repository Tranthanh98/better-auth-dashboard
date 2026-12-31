import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { Avatar } from "@/components/avatar";
import { BulkUserDialog } from "@/components/bulk-user-dialog";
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
import { useAccess, useAuth } from "../../contexts/auth-context";
import {
  MAX_BULK_SELECTION,
  type BulkAction,
  type BulkResult,
  type SelectedUser,
} from "../../lib/bulk-users";
import {
  can,
  exportUsers,
  fetchUsers,
  type ListedUser,
  type UserStatus as StatusFilter,
} from "../../lib/dashboard-api";
import { downloadCsv } from "../../lib/download";
import { formatDate, formatRelative } from "../../lib/format";
import {
  getErrorMessage,
  useDebounced,
  useListState,
  useQuery,
} from "../../lib/hooks";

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

function toSelectedUser(user: ListedUser): SelectedUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    banned: user.banned,
  };
}

export default function UsersListPage() {
  const access = useAccess();
  const { refresh } = useAuth();
  const canBan = can(access, "user", "ban");
  const canRevoke = can(access, "session", "revoke");
  const canDelete = can(access, "user", "delete");
  const canBulkAct = access.hasPlugin && (canBan || canRevoke || canDelete);
  const columns = 4 + (access.analytics ? 1 : 0) + (canBulkAct ? 1 : 0);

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

  const [selected, setSelected] = useState<Map<string, SelectedUser>>(
    () => new Map()
  );
  const [bulkAction, setBulkAction] = useState<BulkAction | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const selectAllRef = useRef<HTMLInputElement>(null);
  const filterKeyRef = useRef(`${search}|${activeFilter}`);

  // Clear selection when the search or filter changes, including via browser navigation.
  useEffect(() => {
    const key = `${search}|${activeFilter}`;
    if (filterKeyRef.current !== key) {
      filterKeyRef.current = key;
      setSelected(new Map());
    }
  }, [search, activeFilter]);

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

  const visibleUsers = data?.users ?? [];
  // Deleting everyone on the last page would leave an empty page.
  const lastPage = data ? Math.max(Math.ceil(data.total / PAGE_SIZE), 1) : null;
  const { page, setPage } = list;
  useEffect(() => {
    if (lastPage && page > lastPage) setPage(lastPage);
  }, [lastPage, page, setPage]);

  const selectableOnPage = visibleUsers.filter(
    (user) => user.id !== access.user.id
  );
  const selectedOnPage = selectableOnPage.filter((user) =>
    selected.has(user.id)
  );
  const allPageSelected =
    selectableOnPage.length > 0 &&
    selectedOnPage.length === selectableOnPage.length;
  const somePageSelected = selectedOnPage.length > 0 && !allPageSelected;
  const isFull = selected.size >= MAX_BULK_SELECTION;
  const isSelectAllDisabled =
    selectableOnPage.length === 0 ||
    (!allPageSelected && !somePageSelected && isFull);

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = somePageSelected;
    }
  }, [somePageSelected]);

  const toggleUser = (user: ListedUser) => {
    if (user.id === access.user.id) return;
    setSelected((current) => {
      const next = new Map(current);
      if (next.has(user.id)) {
        next.delete(user.id);
      } else if (next.size < MAX_BULK_SELECTION) {
        next.set(user.id, toSelectedUser(user));
      }
      return next;
    });
  };

  const togglePage = () => {
    setSelected((current) => {
      const next = new Map(current);
      if (allPageSelected || current.size >= MAX_BULK_SELECTION) {
        for (const user of selectableOnPage) next.delete(user.id);
      } else {
        for (const user of selectableOnPage) {
          if (next.size >= MAX_BULK_SELECTION) break;
          if (!next.has(user.id)) next.set(user.id, toSelectedUser(user));
        }
      }
      return next;
    });
  };

  const handleBulkFinish = (result: BulkResult) => {
    setSelected(new Map(result.remaining.map((user) => [user.id, user])));
    if (result.authExpired) void refresh();
    void reload();
  };

  const handleExport = async () => {
    setIsExporting(true);
    setExportError(null);
    setExportNotice(null);
    try {
      const result = await exportUsers({
        search: list.search.trim(),
        status: activeFilter === "all" ? undefined : activeFilter,
        sortBy: list.sortBy,
        sortDirection: list.sortDirection,
      });
      downloadCsv(result.csv, "users");
      if (result.isTruncated) {
        setExportNotice(
          `Only the first ${result.rows.toLocaleString()} users were exported. Narrow the search or filter to export the rest.`
        );
      }
    } catch (err) {
      setExportError(getErrorMessage(err));
    } finally {
      setIsExporting(false);
    }
  };

  const visibleById = new Map(visibleUsers.map((user) => [user.id, user]));
  const selectedTargets = [...selected.values()].map((user) => {
    const fresh = visibleById.get(user.id);
    return fresh ? toSelectedUser(fresh) : user;
  });

  return (
    <div className="grid gap-4">
      <PageHeader
        title="Users"
        actions={
          <>
            {access.hasPlugin && (
              <Button
                variant="outline"
                onClick={handleExport}
                disabled={isExporting || !data?.total}
              >
                {isExporting ? "Exporting…" : "Export CSV"}
              </Button>
            )}
            {can(access, "user", "create") && (
              <Button asChild>
                <Link to="/users/new">Create user</Link>
              </Button>
            )}
          </>
        }
      />
      {/* min-w-0 lets the filters scroll instead of widening the page. */}
      <div className="flex min-w-0 flex-wrap gap-3">
        <Input
          type="search"
          aria-label="Search users"
          placeholder={
            access.hasPlugin ? "Search by name or email" : "Search by email"
          }
          value={list.search}
          onChange={(event) => {
            if (event.target.value !== list.search) setSelected(new Map());
            list.setSearch(event.target.value);
          }}
          className="min-w-52 flex-1"
        />
        <Segmented
          label="Filter users"
          options={filters}
          value={activeFilter}
          onChange={(value) => {
            if (value !== activeFilter) setSelected(new Map());
            setParams(value === "all" ? {} : { status: value }, {
              replace: true,
            });
            list.setPage(1);
          }}
        />
      </div>
      {exportError && <ErrorMessage>{exportError}</ErrorMessage>}
      {exportNotice && (
        <p role="status" className="bg-muted rounded-md border px-4 py-2.5">
          {exportNotice}
        </p>
      )}
      {error && <ErrorMessage onRetry={reload}>{error}</ErrorMessage>}
      {canBulkAct && selected.size > 0 && (
        <div
          role="region"
          aria-label="Selected users"
          className="bg-muted flex flex-wrap items-center justify-between gap-2 rounded-md border px-4 py-2.5"
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-medium">{selected.size} selected</span>
            {isFull && (
              <span className="text-muted-foreground text-[13px]">
                At most {MAX_BULK_SELECTION} users can be selected
              </span>
            )}
            <Button
              variant="link"
              size="inline"
              onClick={() => setSelected(new Map())}
            >
              Clear
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canBan && (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setBulkAction("ban")}
                >
                  Ban
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setBulkAction("unban")}
                >
                  Unban
                </Button>
              </>
            )}
            {canRevoke && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setBulkAction("revoke")}
              >
                Sign out everywhere
              </Button>
            )}
            {canDelete && (
              <Button
                variant="destructive"
                size="sm"
                onClick={() => setBulkAction("delete")}
              >
                Delete
              </Button>
            )}
          </div>
        </div>
      )}
      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              {canBulkAct && (
                <TableHead className="w-11 p-0">
                  <label
                    title={
                      !allPageSelected && !somePageSelected && isFull
                        ? `At most ${MAX_BULK_SELECTION} users can be selected`
                        : undefined
                    }
                    className="flex h-10 w-11 cursor-pointer items-center justify-center has-[:disabled]:cursor-not-allowed"
                  >
                    <input
                      ref={selectAllRef}
                      type="checkbox"
                      aria-label="Select all on this page"
                      checked={allPageSelected}
                      disabled={isSelectAllDisabled}
                      title={
                        !allPageSelected && !somePageSelected && isFull
                          ? `At most ${MAX_BULK_SELECTION} users can be selected`
                          : undefined
                      }
                      onChange={togglePage}
                      className="accent-brand size-4"
                    />
                  </label>
                </TableHead>
              )}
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
            {visibleUsers.map((user) => {
              const isSelf = user.id === access.user.id;
              const isSelected = selected.has(user.id);
              const isDisabled = isSelf || (!isSelected && isFull);
              const disabledReason = isSelf
                ? "You cannot select your own account"
                : !isSelected && isFull
                  ? `At most ${MAX_BULK_SELECTION} users can be selected`
                  : undefined;
              return (
                <TableRow
                  key={user.id}
                  className={
                    isSelected
                      ? "bg-accent/50 hover:bg-muted"
                      : "hover:bg-muted"
                  }
                >
                  {canBulkAct && (
                    <TableCell className="relative z-10 w-11 p-0">
                      <label
                        title={disabledReason}
                        className="flex h-11 w-11 cursor-pointer items-center justify-center has-[:disabled]:cursor-not-allowed"
                      >
                        <input
                          type="checkbox"
                          aria-label={`Select ${user.email}`}
                          checked={isSelected}
                          disabled={isDisabled}
                          title={disabledReason}
                          onChange={() => toggleUser(user)}
                          className="accent-brand size-4"
                        />
                      </label>
                    </TableCell>
                  )}
                  <TableCell className="max-w-96">
                    {/* Covers the row, so all of it can be clicked. */}
                    <Link
                      to={`/users/${encodeURIComponent(user.id)}`}
                      className="flex items-center gap-3 after:absolute after:inset-0"
                    >
                      <Avatar
                        name={user.name || user.email}
                        image={user.image}
                      />
                      <span className="truncate">
                        {user.name && (
                          <span className="mr-2 font-medium">{user.name}</span>
                        )}
                        <span className="text-muted-foreground">
                          {user.email}
                        </span>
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
              );
            })}
            {data?.users.length === 0 && (
              <TableMessage columns={columns}>No users found</TableMessage>
            )}
            {!data && !error && (
              <TableMessage columns={columns}>Loading…</TableMessage>
            )}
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
      {bulkAction && (
        <BulkUserDialog
          action={bulkAction}
          targets={selectedTargets}
          onFinish={handleBulkFinish}
          onClose={() => setBulkAction(null)}
        />
      )}
    </div>
  );
}
