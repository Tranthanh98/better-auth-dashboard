import { ArrowDown, ArrowUp } from "lucide-react";
import type { ReactNode } from "react";
import { TableHead } from "@/components/ui/table";
import type { SortDirection } from "@/lib/dashboard-api";

export function SortHeader<Field extends string>({
  field,
  list,
  children,
}: {
  field: Field;
  list: {
    sortBy: Field;
    sortDirection: SortDirection;
    toggleSort: (field: Field) => void;
  };
  children: ReactNode;
}) {
  const isActive = list.sortBy === field;
  const isAscending = list.sortDirection === "asc";
  const Arrow = isAscending ? ArrowUp : ArrowDown;
  return (
    <TableHead
      aria-sort={
        isActive ? (isAscending ? "ascending" : "descending") : undefined
      }
    >
      <button
        type="button"
        onClick={() => list.toggleSort(field)}
        className="hover:text-foreground inline-flex items-center gap-1"
      >
        {children}
        {isActive && <Arrow aria-hidden className="size-3.5" />}
      </button>
    </TableHead>
  );
}
