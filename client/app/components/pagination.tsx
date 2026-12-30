import { Button } from "@/components/ui/button";
import { formatNumber, plural } from "@/lib/format";

interface PaginationProps {
  page: number;
  pageSize: number;
  total: number;
  /** Singular, such as "user". */
  itemName: string;
  itemsName?: string;
  onPageChange: (page: number) => void;
}

/** The footer of a list: how many there are, and buttons if they do not fit. */
export function Pagination({
  page,
  pageSize,
  total,
  itemName,
  itemsName,
  onPageChange,
}: PaginationProps) {
  const totalPages = Math.max(Math.ceil(total / pageSize), 1);
  const isOnePage = totalPages === 1 && page === 1;
  const first = (page - 1) * pageSize + 1;

  return (
    <nav
      aria-label="Pagination"
      className="text-muted-foreground flex min-h-12 flex-wrap items-center justify-between gap-3 border-t px-4 py-1.5"
    >
      <p>
        {isOnePage || page > totalPages
          ? plural(total, itemName, itemsName)
          : `${formatNumber(first)} to ${formatNumber(Math.min(page * pageSize, total))} of ${plural(total, itemName, itemsName)}`}
      </p>
      {!isOnePage && (
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => onPageChange(Math.min(page - 1, totalPages))}
            disabled={page === 1}
          >
            Previous
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => onPageChange(page + 1)}
            disabled={page >= totalPages}
          >
            Next
          </Button>
        </div>
      )}
    </nav>
  );
}
