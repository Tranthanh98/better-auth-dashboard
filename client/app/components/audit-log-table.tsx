import { Link } from "react-router";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableMessage,
  TableRow,
} from "@/components/ui/table";
import { Status } from "@/components/user-status";
import {
  formatDetails,
  getActionLabel,
  STATUS_LABELS,
} from "../lib/audit-log";
import type { AuditLogEntry } from "../lib/dashboard-api";
import { formatDateTime } from "../lib/format";

const STATUS_TONES = {
  success: "success",
  failed: "destructive",
  started: "warning",
} as const;
const CELL_CLASS = "py-2 align-top";

function Target({ entry }: { entry: AuditLogEntry }) {
  const { targetId, targetType, targetLabel } = entry;
  const label = targetLabel || targetId;
  if (!label) return <span className="text-muted-foreground">None</span>;
  const isDeleted =
    entry.status === "success" && entry.action.endsWith(".delete");
  if (!targetId || !targetType || isDeleted) return <>{label}</>;
  return (
    <Link
      to={`/${targetType}s/${encodeURIComponent(targetId)}`}
      className="underline-offset-4 hover:underline"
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
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Time</TableHead>
          <TableHead>Admin</TableHead>
          <TableHead>Action</TableHead>
          {!hideTarget && <TableHead>Target</TableHead>}
          <TableHead>Result</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {entries.map((entry) => {
          const details = formatDetails(entry);
          return (
            <TableRow key={entry.id}>
              <TableCell className={`${CELL_CLASS} text-muted-foreground`}>
                <time dateTime={entry.createdAt}>
                  {formatDateTime(entry.createdAt)}
                </time>
              </TableCell>
              <TableCell className={CELL_CLASS}>
                {entry.actorLabel || entry.actorId}
                {entry.ipAddress && (
                  <span
                    className="text-muted-foreground block text-[13px]"
                    title={entry.userAgent ?? undefined}
                  >
                    {entry.ipAddress}
                  </span>
                )}
              </TableCell>
              <TableCell className={`${CELL_CLASS} min-w-56 whitespace-normal`}>
                <span className="font-medium">{getActionLabel(entry.action)}</span>
                {details && (
                  <span className="text-muted-foreground block text-[13px] break-words">
                    {details}
                  </span>
                )}
              </TableCell>
              {!hideTarget && (
                <TableCell className={CELL_CLASS}>
                  <Target entry={entry} />
                </TableCell>
              )}
              <TableCell className={CELL_CLASS}>
                <Status tone={STATUS_TONES[entry.status]}>
                  {STATUS_LABELS[entry.status]}
                </Status>
              </TableCell>
            </TableRow>
          );
        })}
        {entries.length === 0 && (
          <TableMessage columns={hideTarget ? 4 : 5}>No entries found</TableMessage>
        )}
      </TableBody>
    </Table>
  );
}
