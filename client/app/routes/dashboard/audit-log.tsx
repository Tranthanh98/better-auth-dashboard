import { useState } from "react";
import { useSearchParams } from "react-router";
import { AuditLogTable } from "@/components/audit-log-table";
import { ErrorMessage, Loading, PageHeader } from "@/components/page";
import { Pagination } from "@/components/pagination";
import { Segmented } from "@/components/segmented";
import { SetupNotice } from "@/components/setup-notice";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { useAccess } from "../../contexts/auth-context";
import {
  CATEGORIES,
  getCategoryActions,
  STATUS_LABELS,
} from "../../lib/audit-log";
import { auditLog, type AuditCategory } from "../../lib/dashboard-api";
import { getErrorMessage, useDebounced, useQuery } from "../../lib/hooks";

const PAGE_SIZE = 20;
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
  const { hasAccountEvents } = useAccess();
  const [params, setParams] = useSearchParams();
  const targetId = params.get("targetId") ?? "";
  const [category, setCategory] = useState<AuditCategory>(
    hasAccountEvents && params.get("category") === "account"
      ? "account"
      : "admin"
  );
  // The home page links to a filtered list.
  const [filters, setFilters] = useState({
    ...NO_FILTERS,
    status: params.get("status") ?? "",
    from: params.get("from") ?? "",
  });
  const [page, setPage] = useState(1);
  const [isExporting, setIsExporting] = useState(false);
  const [exportMessage, setExportMessage] = useState<string | null>(null);

  const setFilter = (name: keyof typeof NO_FILTERS, value: string) => {
    setFilters({ ...filters, [name]: value });
    setPage(1);
  };
  const query = {
    category,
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
    <div className="grid gap-4">
      <PageHeader
        title="Audit log"
        actions={
          <Button
            variant="outline"
            onClick={handleExport}
            disabled={isExporting || !data?.total}
          >
            {isExporting ? "Exporting…" : "Export CSV"}
          </Button>
        }
      />
      {exportMessage && <ErrorMessage>{exportMessage}</ErrorMessage>}
      {hasAccountEvents && (
        <div className="flex">
          <Segmented
            label="Entries"
            options={CATEGORIES}
            value={category}
            onChange={(value) => {
              setCategory(value);
              setFilter("action", "");
            }}
          />
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[2fr_1fr_1fr_1fr_1fr]">
        <Field label={category === "admin" ? "Admin or target" : "User"}>
          {(control) => (
            <Input
              {...control}
              type="search"
              placeholder={category === "admin" ? "Email or name" : "Email"}
              value={filters.search}
              onChange={(event) => setFilter("search", event.target.value)}
            />
          )}
        </Field>
        <Field label="Action">
          {(control) => (
            <Select
              {...control}
              value={filters.action}
              onChange={(event) => setFilter("action", event.target.value)}
            >
              <option value="">All actions</option>
              {getCategoryActions(category).map(([action, label]) => (
                <option key={action} value={action}>
                  {label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Result">
          {(control) => (
            <Select
              {...control}
              value={filters.status}
              onChange={(event) => setFilter("status", event.target.value)}
            >
              <option value="">All results</option>
              {Object.entries(STATUS_LABELS).map(([status, label]) => (
                <option key={status} value={status}>
                  {label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="From">
          {(control) => (
            <Input
              {...control}
              type="date"
              value={filters.from}
              onChange={(event) => setFilter("from", event.target.value)}
            />
          )}
        </Field>
        <Field label="To">
          {(control) => (
            <Input
              {...control}
              type="date"
              value={filters.to}
              onChange={(event) => setFilter("to", event.target.value)}
            />
          )}
        </Field>
      </div>
      {targetId && (
        <p>
          Showing one user or organization only.{" "}
          <Button
            variant="link"
            size="inline"
            onClick={() => {
              setParams({});
              setPage(1);
            }}
          >
            Show all
          </Button>
        </p>
      )}
      {error && <ErrorMessage onRetry={reload}>{error}</ErrorMessage>}
      <Card>
        {data ? (
          <AuditLogTable entries={data.entries} category={category} />
        ) : (
          !error && <Loading />
        )}
        <Pagination
          page={page}
          pageSize={PAGE_SIZE}
          total={data?.total ?? 0}
          itemName="entry"
          itemsName="entries"
          onPageChange={setPage}
        />
      </Card>
    </div>
  );
}
