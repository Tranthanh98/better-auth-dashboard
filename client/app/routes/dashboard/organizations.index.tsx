import type { ReactNode } from "react";
import { Link } from "react-router";
import { DataFetchError } from "../../components/data-fetch-error";
import { Pagination } from "../../components/pagination";
import {
  RequireOrganizations,
  type OrganizationAccess,
} from "../../components/require-organizations";
import { organizations } from "../../lib/dashboard-api";
import { useDebounced, useListState, useQuery } from "../../lib/hooks";

const PAGE_SIZE = 20;
const HEADER_CLASS =
  "px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider";

type SortField = "name" | "slug" | "createdAt";

export default function OrganizationsListPage() {
  return (
    <RequireOrganizations>
      {(access) => <OrganizationsList access={access} />}
    </RequireOrganizations>
  );
}

function OrganizationsList({ access }: { access: OrganizationAccess }) {
  const list = useListState<SortField>("createdAt");
  const search = useDebounced(list.search.trim());
  const query = {
    search,
    sortBy: list.sortBy,
    sortDirection: list.sortDirection,
    limit: PAGE_SIZE,
    offset: (list.page - 1) * PAGE_SIZE,
  };
  const { data, error, reload } = useQuery(JSON.stringify(query), () =>
    organizations.list(query)
  );

  const SortHeader = ({
    field,
    children,
  }: {
    field: SortField;
    children: ReactNode;
  }) => {
    const isActive = list.sortBy === field;
    const isAscending = list.sortDirection === "asc";
    return (
      <th
        className={HEADER_CLASS}
        aria-sort={
          isActive ? (isAscending ? "ascending" : "descending") : undefined
        }
      >
        <button
          onClick={() => list.toggleSort(field)}
          className="uppercase tracking-wider hover:text-gray-700"
        >
          {children}
          {isActive && (isAscending ? " ↑" : " ↓")}
        </button>
      </th>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Organizations</h1>
          <p className="text-gray-500 mt-1">
            {data
              ? `${data.total} ${data.total === 1 ? "organization" : "organizations"} found`
              : "Manage organizations"}
          </p>
        </div>
        {access.canManage && (
          <Link
            to="/organizations/new"
            className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors text-center"
          >
            Add Organization
          </Link>
        )}
      </div>

      <div className="bg-white rounded-xl shadow-sm p-4">
        <input
          type="search"
          aria-label="Search organizations"
          placeholder="Search by name or slug..."
          value={list.search}
          onChange={(e) => list.setSearch(e.target.value)}
          className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none"
        />
      </div>

      {error ? (
        <DataFetchError error={error} onRetry={reload} />
      ) : (
        <>
          <div className="bg-white rounded-xl shadow-sm overflow-x-auto">
            <table className="w-full">
              <thead className="bg-gray-50 border-b border-gray-200">
                <tr>
                  <SortHeader field="name">Name</SortHeader>
                  <SortHeader field="slug">Slug</SortHeader>
                  <th className={HEADER_CLASS}>Members</th>
                  <SortHeader field="createdAt">Created</SortHeader>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {data?.organizations.map((org) => (
                  <tr key={org.id} className="hover:bg-gray-50">
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-3">
                        {org.logo ? (
                          <img
                            src={org.logo}
                            alt=""
                            className="w-10 h-10 rounded-lg object-cover"
                          />
                        ) : (
                          <div className="w-10 h-10 bg-blue-100 rounded-lg flex items-center justify-center text-blue-600 font-semibold text-sm">
                            {org.name.substring(0, 2).toUpperCase()}
                          </div>
                        )}
                        <Link
                          to={`/organizations/${org.id}`}
                          className="font-medium text-gray-900 hover:text-blue-600"
                        >
                          {org.name}
                        </Link>
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <span className="text-sm text-gray-600 font-mono bg-gray-100 px-2 py-1 rounded">
                        {org.slug}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-sm text-gray-600">
                      {org.memberCount}
                    </td>
                    <td className="px-6 py-4 text-sm text-gray-600">
                      {new Date(org.createdAt).toLocaleDateString()}
                    </td>
                  </tr>
                ))}
                {data?.organizations.length === 0 && (
                  <tr>
                    <td
                      colSpan={4}
                      className="px-6 py-12 text-center text-gray-500"
                    >
                      No organizations found
                    </td>
                  </tr>
                )}
                {!data && (
                  <tr>
                    <td
                      colSpan={4}
                      className="px-6 py-12 text-center text-gray-500"
                    >
                      Loading...
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <Pagination
            page={list.page}
            pageSize={PAGE_SIZE}
            total={data?.total ?? 0}
            itemName="organizations"
            onPageChange={list.setPage}
          />
        </>
      )}
    </div>
  );
}
