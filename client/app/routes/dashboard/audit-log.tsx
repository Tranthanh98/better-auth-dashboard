import { useState } from "react";
import { useSearchParams } from "react-router";
import { AuditLogTable } from "../../components/audit-log-table";
import { DataFetchError } from "../../components/data-fetch-error";
import { Pagination } from "../../components/pagination";
import { SetupNotice } from "../../components/setup-notice";
import { useAccess } from "../../contexts/auth-context";
import { ACTION_LABELS, STATUS_LABELS } from "../../lib/audit-log";
import { auditLog } from "../../lib/dashboard-api";
import { getErrorMessage, useDebounced, useQuery } from "../../lib/hooks";

const PAGE_SIZE = 20;
const INPUT_CLASS =
  "w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none";
const NO_FILTERS = { search: "", action: "", status: "", from: "", to: "" };

/** Start or end of a day in the viewer's time zone. */
function toTimestamp(date: string, time: string) {
  const value = new Date(`${date}T${time}`);
  return Number.isNaN(value.getTime()) ? undefined : value.toISOString();
}

function download(csv: string) {
  // Excel needs the byte order mark to read UTF-8.
  const blob = new Blob(["\ufeff", csv], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `audit-log-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function AuditLogPage() {
  if (!useAccess().canViewAuditLog) {
    return (
      <SetupNotice
        title="Audit log is not available"
        message="It is turned off, or your role cannot view it. To turn it on, change your Better Auth configuration and run the database migration."
        code={`adminDashboard({ auditLog: true })

npx auth@latest migrate`}
      />
    );
  }
  return <AuditLog />;
}

function AuditLog() {
  const [params, setParams] = useSearchParams();
  const targetId = params.get("targetId") ?? "";
  const [filters, setFilters] = useState(NO_FILTERS);
  const [page, setPage] = useState(1);
  const [isExporting, setIsExporting] = useState(false);
  const [exportMessage, setExportMessage] = useState<string | null>(null);

  const setFilter = (name: keyof typeof NO_FILTERS, value: string) => {
    setFilters({ ...filters, [name]: value });
    setPage(1);
  };
  const query = {
    targetId,
    search: useDebounced(filters.search.trim()),
    action: filters.action,
    status: filters.status,
    from: toTimestamp(filters.from, "00:00:00"),
    to: toTimestamp(filters.to, "23:59:59.999"),
  };
  const pageQuery = {
    ...query,
    limit: PAGE_SIZE,
    offset: (page - 1) * PAGE_SIZE,
  };
  const { data, error, reload } = useQuery(JSON.stringify(pageQuery), () =>
    auditLog.list(pageQuery)
  );

  const handleExport = async () => {
    setIsExporting(true);
    setExportMessage(null);
    try {
      const result = await auditLog.export(query);
      download(result.csv);
      if (result.isTruncated) {
        setExportMessage(
          `Only the newest ${result.rows.toLocaleString()} entries were exported. Use the dates to export the rest.`
        );
      }
      await reload();
    } catch (err) {
      setExportMessage(getErrorMessage(err));
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Audit Log</h1>
          <p className="text-gray-500 mt-1">
            {data
              ? `${data.total} ${data.total === 1 ? "entry" : "entries"} found`
              : "What admins did"}
          </p>
        </div>
        <button
          onClick={handleExport}
          disabled={isExporting || !data?.total}
          className="px-4 py-2 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 disabled:opacity-50"
        >
          {isExporting ? "Exporting..." : "Export CSV"}
        </button>
      </div>

      {exportMessage && (
        <p
          role="alert"
          className="p-4 bg-yellow-50 border border-yellow-200 rounded-lg text-yellow-800"
        >
          {exportMessage}
        </p>
      )}

      <div className="bg-white rounded-xl shadow-sm p-4 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4 text-sm text-gray-700">
        <label>
          Admin or target
          <input
            type="search"
            placeholder="Email or name"
            value={filters.search}
            onChange={(e) => setFilter("search", e.target.value)}
            className={INPUT_CLASS}
          />
        </label>
        <label>
          Action
          <select
            value={filters.action}
            onChange={(e) => setFilter("action", e.target.value)}
            className={INPUT_CLASS}
          >
            <option value="">All actions</option>
            {Object.entries(ACTION_LABELS).map(([action, label]) => (
              <option key={action} value={action}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Result
          <select
            value={filters.status}
            onChange={(e) => setFilter("status", e.target.value)}
            className={INPUT_CLASS}
          >
            <option value="">All results</option>
            {Object.entries(STATUS_LABELS).map(([status, label]) => (
              <option key={status} value={status}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          From
          <input
            type="date"
            value={filters.from}
            onChange={(e) => setFilter("from", e.target.value)}
            className={INPUT_CLASS}
          />
        </label>
        <label>
          To
          <input
            type="date"
            value={filters.to}
            onChange={(e) => setFilter("to", e.target.value)}
            className={INPUT_CLASS}
          />
        </label>
        {targetId && (
          <p className="sm:col-span-2 xl:col-span-5">
            Showing one user or organization only.{" "}
            <button
              onClick={() => {
                setParams({});
                setPage(1);
              }}
              className="font-medium text-blue-600 hover:text-blue-800"
            >
              Show all
            </button>
          </p>
        )}
      </div>

      {error ? (
        <DataFetchError title="Audit Log" error={error} onRetry={reload} />
      ) : (
        <div className="bg-white rounded-xl shadow-sm">
          {data ? (
            <AuditLogTable entries={data.entries} />
          ) : (
            <p className="p-6 text-gray-500">Loading...</p>
          )}
          <Pagination
            page={page}
            pageSize={PAGE_SIZE}
            total={data?.total ?? 0}
            itemName="entries"
            onPageChange={setPage}
          />
        </div>
      )}
    </div>
  );
}
