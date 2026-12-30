import { Link } from "react-router";
import { ErrorMessage, Loading } from "@/components/page";
import { Panel } from "@/components/ui/card";
import { useAccess } from "../contexts/auth-context";
import { auditLog } from "../lib/dashboard-api";
import { useQuery } from "../lib/hooks";
import { AuditLogTable } from "./audit-log-table";

const LIMIT = 10;

interface AuditHistoryProps {
  targetId: string;
  /** Change it to reload after an action. */
  version: number;
}

/** What admins did to a user or organization. */
export function AuditHistory(props: AuditHistoryProps) {
  return useAccess().canViewAuditLog ? <History {...props} /> : null;
}

function History({ targetId, version }: AuditHistoryProps) {
  const { data, error, reload } = useQuery(`${targetId}:${version}`, () =>
    auditLog.list({ targetId, limit: LIMIT, offset: 0 })
  );
  if (error) return <ErrorMessage onRetry={reload}>{error}</ErrorMessage>;
  return (
    <Panel
      title="Admin history"
      aside={
        data &&
        data.total > data.entries.length && (
          <Link
            to={`/audit-log?targetId=${encodeURIComponent(targetId)}`}
            className="hover:text-foreground"
          >
            View all {data.total}
          </Link>
        )
      }
    >
      {data ? <AuditLogTable entries={data.entries} hideTarget /> : <Loading />}
    </Panel>
  );
}
