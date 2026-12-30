import { Link } from "react-router";
import { useAccess } from "../contexts/auth-context";
import { auditLog } from "../lib/dashboard-api";
import { useQuery } from "../lib/hooks";
import { AuditLogTable } from "./audit-log-table";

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
  const { data, error } = useQuery(`${targetId}:${version}`, () =>
    auditLog.list({ targetId, limit: 5, offset: 0 })
  );

  return (
    <section
      aria-labelledby="audit-history"
      className="bg-white rounded-xl shadow-sm p-6"
    >
      <div className="flex items-center justify-between mb-4">
        <h2 id="audit-history" className="text-lg font-semibold text-gray-900">
          Admin History
        </h2>
        {data && data.total > data.entries.length && (
          <Link
            to={`/audit-log?targetId=${encodeURIComponent(targetId)}`}
            className="text-sm font-medium text-blue-600 hover:text-blue-800"
          >
            View all {data.total}
          </Link>
        )}
      </div>
      {error ? (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      ) : data ? (
        <AuditLogTable entries={data.entries} hideTarget />
      ) : (
        <p className="text-gray-500">Loading...</p>
      )}
    </section>
  );
}
