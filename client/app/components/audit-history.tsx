import { useState } from "react";
import { Link } from "react-router";
import { ErrorMessage, Loading } from "@/components/page";
import { Panel } from "@/components/ui/card";
import { useAccess } from "../contexts/auth-context";
import { CATEGORIES } from "../lib/audit-log";
import { auditLog, type AuditCategory } from "../lib/dashboard-api";
import { useQuery } from "../lib/hooks";
import { AuditLogTable } from "./audit-log-table";
import { Segmented } from "./segmented";

const LIMIT = 10;

interface AuditHistoryProps {
  targetId: string;
  /** Change it to reload after an action. */
  version: number;
  /** Also offers what the user did with their own account. */
  isUser?: boolean;
}

/** What happened to a user or organization. */
export function AuditHistory(props: AuditHistoryProps) {
  return useAccess().canViewAuditLog ? <History {...props} /> : null;
}

function History({ targetId, version, isUser = false }: AuditHistoryProps) {
  const { hasAccountEvents } = useAccess();
  const [category, setCategory] = useState<AuditCategory>("admin");
  const { data, error, reload } = useQuery(
    `${targetId}:${version}:${category}`,
    () => auditLog.list({ category, targetId, limit: LIMIT, offset: 0 })
  );
  const panel = error ? (
    <ErrorMessage onRetry={reload}>{error}</ErrorMessage>
  ) : (
    <Panel
      title={category === "admin" ? "Admin history" : "Account events"}
      aside={
        data &&
        data.total > data.entries.length && (
          <Link
            to={`/audit-log?category=${category}&targetId=${encodeURIComponent(targetId)}`}
            className="hover:text-foreground"
          >
            View all {data.total}
          </Link>
        )
      }
    >
      {data ? (
        <AuditLogTable entries={data.entries} category={category} hideTarget />
      ) : (
        <Loading />
      )}
    </Panel>
  );
  if (!isUser || !hasAccountEvents) return panel;
  return (
    <div className="grid gap-4">
      <div className="flex">
        <Segmented
          label="Entries"
          options={CATEGORIES}
          value={category}
          onChange={setCategory}
        />
      </div>
      {panel}
    </div>
  );
}
