interface PaginationProps {
  page: number;
  pageSize: number;
  total: number;
  itemName: string;
  onPageChange: (page: number) => void;
}

export function Pagination({
  page,
  pageSize,
  total,
  itemName,
  onPageChange,
}: PaginationProps) {
  const totalPages = Math.ceil(total / pageSize);
  if (totalPages <= 1 && page === 1) return null;

  const buttonClass =
    "px-3 py-1 rounded border border-gray-300 text-sm disabled:opacity-50 disabled:cursor-not-allowed hover:bg-gray-50";
  return (
    <nav
      aria-label="Pagination"
      className="px-6 py-4 flex flex-wrap items-center justify-between gap-3"
    >
      <p className="text-sm text-gray-500">
        {total === 0 || page > totalPages
          ? `${total} ${itemName}`
          : `Showing ${(page - 1) * pageSize + 1} to ${Math.min(page * pageSize, total)} of ${total} ${itemName}`}
      </p>
      <div className="flex items-center gap-2">
        <button
          onClick={() => onPageChange(Math.min(page - 1, Math.max(totalPages, 1)))}
          disabled={page === 1}
          className={buttonClass}
        >
          Previous
        </button>
        <span className="text-sm text-gray-600">
          Page {page} of {Math.max(totalPages, 1)}
        </span>
        <button
          onClick={() => onPageChange(page + 1)}
          disabled={page >= totalPages}
          className={buttonClass}
        >
          Next
        </button>
      </div>
    </nav>
  );
}
