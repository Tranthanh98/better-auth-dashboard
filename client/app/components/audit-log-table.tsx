import { Link } from "react-router";
import {
  formatDetails,
  getActionLabel,
  STATUS_LABELS,
} from "../lib/audit-log";
import type { AuditLogEntry } from "../lib/dashboard-api";

const CELL_CLASS = "px-4 py-3 text-sm align-top";
const HEADER_CLASS =
  "px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider";
const STATUS_CLASSES: Record<AuditLogEntry["status"], string> = {
  success: "bg-green-100 text-green-800",
  failed: "bg-red-100 text-red-800",
  started: "bg-yellow-100 text-yellow-800",
};

function Target({ entry }: { entry: AuditLogEntry }) {
  const { targetId, targetType, targetLabel } = entry;
  const label = targetLabel || targetId;
  if (!label) return <span className="text-gray-400">–</span>;
  const isDeleted =
    entry.status === "success" && entry.action.endsWith(".delete");
  if (!targetId || !targetType || isDeleted) return <>{label}</>;
  return (
    <Link
      to={`/${targetType}s/${encodeURIComponent(targetId)}`}
      className="text-blue-600 hover:text-blue-800"
    >
      {label}
    </Link>
  );
}

export function AuditLogTable({
  entries,
  hideTarget = false,
}: {
  entries: AuditLogEntry[];
  hideTarget?: boolean;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full">
        <thead className="bg-gray-50 border-b border-gray-200">
          <tr>
            <th className={HEADER_CLASS}>Time</th>
            <th className={HEADER_CLASS}>Admin</th>
            <th className={HEADER_CLASS}>Action</th>
            {!hideTarget && <th className={HEADER_CLASS}>Target</th>}
            <th className={HEADER_CLASS}>Result</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-200">
          {entries.map((entry) => (
            <tr key={entry.id}>
              <td className={`${CELL_CLASS} whitespace-nowrap text-gray-500`}>
                <time dateTime={entry.createdAt}>
                  {new Date(entry.createdAt).toLocaleString()}
                </time>
              </td>
              <td className={CELL_CLASS}>
                <p className="text-gray-900 break-all">
                  {entry.actorLabel || entry.actorId}
                </p>
                {entry.ipAddress && (
                  <p
                    className="text-xs text-gray-500"
                    title={entry.userAgent ?? undefined}
                  >
                    {entry.ipAddress}
                  </p>
                )}
              </td>
              <td className={CELL_CLASS}>
                <p className="text-gray-900">{getActionLabel(entry.action)}</p>
                <p className="text-xs text-gray-500 break-words">
                  {formatDetails(entry)}
                </p>
              </td>
              {!hideTarget && (
                <td className={`${CELL_CLASS} break-all`}>
                  <Target entry={entry} />
                </td>
              )}
              <td className={`${CELL_CLASS} whitespace-nowrap`}>
                <span
                  className={`px-2 py-1 rounded text-xs font-medium ${STATUS_CLASSES[entry.status]}`}
                >
                  {STATUS_LABELS[entry.status]}
                </span>
              </td>
            </tr>
          ))}
          {entries.length === 0 && (
            <tr>
              <td
                colSpan={hideTarget ? 4 : 5}
                className="px-4 py-12 text-center text-gray-500"
              >
                No entries found
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
