import { ExternalLink } from "lucide-react";
import { Link } from "react-router";
import type { CustomPageCell, CustomPageColumn } from "../lib/dashboard-api";
import { formatDateTime, formatNumber } from "../lib/format";
import { isExternalHref } from "../lib/utils";

export function CellValue({ cell }: { cell: CustomPageCell }) {
  if (cell === null || cell === undefined) return null;
  if (typeof cell === "string") return <>{cell}</>;
  if (typeof cell === "number") return <>{formatNumber(cell)}</>;
  if (typeof cell === "boolean") return <>{cell ? "Yes" : "No"}</>;
  if (cell.type === "date") return <>{formatDateTime(cell.value)}</>;
  if (cell.type === "user") {
    return (
      <Link
        to={`/users/${encodeURIComponent(cell.userId)}`}
        className="font-medium underline-offset-4 hover:underline"
      >
        {cell.text}
      </Link>
    );
  }
  if (cell.type === "organization") {
    return (
      <Link
        to={`/organizations/${encodeURIComponent(cell.organizationId)}`}
        className="font-medium underline-offset-4 hover:underline"
      >
        {cell.text}
      </Link>
    );
  }
  const isExternal = isExternalHref(cell.href);
  return (
    <a
      href={cell.href}
      {...(isExternal && { target: "_blank", rel: "noopener noreferrer" })}
      className="inline-flex max-w-full items-center gap-1 font-medium underline-offset-4 hover:underline"
    >
      <span className="min-w-0 break-words">{cell.text}</span>
      {isExternal && (
        <ExternalLink aria-hidden className="size-3.5 shrink-0 opacity-60" />
      )}
    </a>
  );
}

export function getNumericColumns(
  columns: CustomPageColumn[],
  rows: Record<string, CustomPageCell>[]
) {
  const result = new Set<string>();
  if (rows.length === 0) return result;
  for (const column of columns) {
    let hasNumber = false;
    let allNumbers = true;
    for (const row of rows) {
      const value = Object.hasOwn(row, column.key) ? row[column.key] : null;
      if (value === null || value === undefined) continue;
      if (typeof value !== "number") {
        allNumbers = false;
        break;
      }
      hasNumber = true;
    }
    if (hasNumber && allNumbers) result.add(column.key);
  }
  return result;
}
