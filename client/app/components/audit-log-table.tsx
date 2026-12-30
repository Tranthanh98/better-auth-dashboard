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
import { formatDetails, getActionLabel, STATUS_LABELS } from "../lib/audit-log";
import type { AuditCategory, AuditLogEntry } from "../lib/dashboard-api";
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
  if (!label) {
    return (
      <span className="text-muted-foreground">
        {entry.category === "account" ? "Unknown accounts" : "None"}
      </span>
    );
  }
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
  category = "admin",
  hideTarget = false,
}: {
  entries: AuditLogEntry[];
  category?: AuditCategory;
  hideTarget?: boolean;
}) {
  // Users cause account events themselves, so one column names them.
  const isAccount = category === "account";
  const showTarget = !hideTarget && !isAccount;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Time</TableHead>
          <TableHead>
            {isAccount ? (hideTarget ? "IP address" : "User") : "Admin"}
          </TableHead>
          <TableHead>Action</TableHead>
          {showTarget && <TableHead>Target</TableHead>}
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
                {!isAccount && (entry.actorLabel || entry.actorId)}
                {isAccount && !hideTarget && <Target entry={entry} />}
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
                <span className="font-medium">
                  {getActionLabel(entry.action)}
                </span>
                {details && (
                  <span className="text-muted-foreground block text-[13px] break-words">
                    {details}
                  </span>
                )}
                {entry.attempts > 1 && (
                  <span className="text-muted-foreground block text-[13px]">
                    {entry.attempts.toLocaleString()} attempts, latest{" "}
                    <time dateTime={entry.lastAt}>
                      {formatDateTime(entry.lastAt)}
                    </time>
                  </span>
                )}
              </TableCell>
              {showTarget && (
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
          <TableMessage columns={showTarget ? 5 : 4}>
            No entries found
          </TableMessage>
        )}
      </TableBody>
    </Table>
  );
}
