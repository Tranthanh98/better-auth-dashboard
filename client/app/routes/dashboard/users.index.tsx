import { useState } from "react";
import { DataFetchError } from "../../components/data-fetch-error";
import { Pagination } from "../../components/pagination";
import {
  UsersFilters,
  UsersHeader,
  UsersLoadingSkeleton,
  UsersTable,
} from "../../components/user";
import { useAccess } from "../../contexts/auth-context";
import { fetchUsers, type UserStatus } from "../../lib/dashboard-api";
import { useDebounced, useListState, useQuery } from "../../lib/hooks";

const PAGE_SIZE = 20;

export default function UsersListPage() {
  const access = useAccess();
  const list = useListState<"email" | "name" | "createdAt">("createdAt");
  const [status, setStatus] = useState<"all" | UserStatus>("all");
  const search = useDebounced(list.search.trim());

  const query = {
    search,
    status: status === "all" ? undefined : status,
    sortBy: list.sortBy,
    sortDirection: list.sortDirection,
    limit: PAGE_SIZE,
    offset: (list.page - 1) * PAGE_SIZE,
  };
  const { data, error, reload } = useQuery(JSON.stringify(query), () =>
    fetchUsers(access, query)
  );

  if (!data && !error) return <UsersLoadingSkeleton />;

  return (
    <div className="space-y-6">
      <UsersHeader filteredCount={data?.total ?? 0} />
      <UsersFilters
        searchQuery={list.search}
        onSearchChange={list.setSearch}
        filterStatus={status}
        onFilterStatusChange={(value) => {
          setStatus(value);
          list.setPage(1);
        }}
        isLimited={!access.hasPlugin}
      />
      {error || !data ? (
        <DataFetchError error={error ?? undefined} onRetry={reload} />
      ) : (
        <>
          <UsersTable
            users={data.users}
            sortField={list.sortBy}
            sortOrder={list.sortDirection}
            onSort={list.toggleSort}
          />
          <Pagination
            page={list.page}
            pageSize={PAGE_SIZE}
            total={data.total}
            itemName="users"
            onPageChange={list.setPage}
          />
        </>
      )}
    </div>
  );
}
